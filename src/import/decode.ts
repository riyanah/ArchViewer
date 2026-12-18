import { BufferAttribute, BufferGeometry, Mesh, type TypedArray } from 'three'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { fillMeshHoles } from './fillHoles'
import { subset, validate, type Surface } from './surface'

interface Finish {
  name: string
  rgb?: [number, number, number]
  opacity?: number
  texture?: string
}
export interface Packet {
  name: string
  attributes: Record<string, { array: TypedArray; itemSize: number; normalized: boolean }>
  index?: TypedArray
  groups: BufferGeometry['groups']
  surface: Surface
  removed: number
  filled: number
  finishes: Finish[]
  warnings: string[]
}
export interface Batch { files: File[]; repair: boolean; fillHoles?: boolean; scale: number }
export type Result = { meshes: Packet[]; errors: string[] }

// References are lookup keys only. No loader.load(), image URL or network fallback.
export function localName(ref: string) {
  return ref.trim().replace(/^["']|["']$/g, '').split(/[\\/]/).pop()!.toLowerCase()
}
function materials(text: string) {
  const entries = new Map<string, Finish>()
  let current: Finish | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim()
    const key = line.split(/\s+/, 1)[0].toLowerCase()
    const value = line.slice(key.length).trim()
    if (key === 'newmtl') {
      current = { name: value }
      entries.set(value, current)
    } else if (current && key === 'kd') {
      const [r,g,b] = value.split(/\s+/).map(Number)
      if ([r,g,b].every(Number.isFinite)) current.rgb = [r,g,b]
    } else if (current && (key === 'd' || key === 'tr') && Number.isFinite(Number(value))) {
      current.opacity = key === 'd' ? Number(value) : 1 - Number(value)
    } else if (current && key === 'map_kd') current.texture = localName(value)
  }
  return entries
}

function readSTL(data: ArrayBuffer) {
  if (data.byteLength < 84) throw Error('Incomplete STL.')
  const expected = 84 + new DataView(data).getUint32(80, true) * 50
  let asciiFacets = 0
  if (expected !== data.byteLength) {
    const header = new TextDecoder().decode(data.slice(0, 84))
    if (!/^\s{0,3}solid/.test(header) || header.includes('\0')) throw Error('Invalid STL length.')
    const text = new TextDecoder().decode(data)
    for (const m of text.matchAll(/\bfacet\b([\s\S]*?)\bendfacet\b/g)) {
      if (m[1].match(/\bvertex\b/g)?.length !== 3) throw Error('STL facets require three vertices.')
      asciiFacets++
    }
    if (!asciiFacets || asciiFacets !== text.match(/\bfacet\b/g)?.length) throw Error('Incomplete STL facets.')
  }
  const g = new STLLoader().parse(data)
  if (asciiFacets && g.getAttribute('position').count !== 3 * asciiFacets) throw Error('Incomplete STL solids.')
  if (g.groups.length > 1) {
    return g.groups.flatMap(({start, count}, i) => {
      if (!count) return []
      const part = subset(g, Array.from({length: count / 3}, (_, f) => start / 3 + f))
      part.clearGroups()
      return [{geometry: part, suffix: g.userData.groupNames[i] || `Solid ${i+1}`}]
    })
  }
  return [{ geometry: g, suffix: '' }]
}
// Three's PLYLoader silently skips polygons with >4 corners. Count the expected
// triangles from the actual lists, including when a file mixes several arities.
function readPLY(data: ArrayBuffer) {
  const prefix = new TextDecoder().decode(data.slice(0,65536))
  const header = /^ply\r?\n[\s\S]*?^end_header[ \t]*\r?\n/m.exec(prefix)?.[0]
  if (!header || !/^element\s+face\s+[1-9]/m.test(header)) throw Error('PLY requires a mesh header and faces.')
  const little = header.includes('binary_little_endian')
  const ascii = header.includes('format ascii')
  const widths = new Map<string,number>([
    ['uchar',1],['char',1],['uint8',1],['int8',1],['ushort',2],['short',2],['uint16',2],['int16',2],
    ['uint',4],['int',4],['uint32',4],['int32',4],['float',4],['float32',4],['double',8],['float64',8],
  ])
  const body = new DataView(data,new TextEncoder().encode(header).length)
  const text = ascii ? new TextDecoder().decode(body) : ''
  const token = /\S+/g
  let offset = 0
  function read(type:string, count = 1, needValue = false) {
    const width = widths.get(type)
    if (!width || !Number.isSafeInteger(count) || count < 0) throw Error('Invalid PLY property.')
    if (ascii) {
      for (let i=0; i<count; i++) {
        const match = token.exec(text)
        if (!match) throw Error('Truncated PLY.')
        if (needValue) return Number(match[0])
      }
    } else {
      const start = offset
      offset += width * count
      if (offset > body.byteLength) throw Error('Truncated PLY.')
      if (needValue) return width === 1 ? body.getUint8(start) : width === 2 ? body.getUint16(start,little) : body.getUint32(start,little)
    }
    return 0
  }
  let triangles = 0
  for (const element of header.split(/^element\s+/m).slice(1)) {
    const [name, size] = element.split(/\s+/,2)
    const properties = Array.from(element.matchAll(/^property[ \t]+(.+)$/gm), m=>m[1].trim().split(/\s+/))
    if (!properties.length && Number(size)>0) throw Error('Missing PLY properties.')
    for (let i=0; i<Number(size); i++) {
      for (const [type, count, item, key] of properties) {
        if (type !== 'list') { read(type); continue }
        const n = read(count,1,true)
        if (name === 'face' && (key === 'vertex_indices' || key === 'vertex_index')) {
          if (n !== 3 && n !== 4) throw Error('PLY supports triangles and quads only.')
          triangles += n - 2
        }
        read(item,n)
      }
    }
  }
  const g = new PLYLoader().parse(data)
  if (!triangles || (g.index?.count ?? g.getAttribute('position').count) !== triangles*3) throw Error('Incomplete PLY.')
  return g
}

export async function decode({ files, scale, repair, fillHoles = false }: Batch): Promise<Result> {
  const meshes: Packet[] = [], errors: string[] = []
  const libraries = new Map<string, Map<string, Finish>>()
  const sources = files.filter(f => /\.(stl|obj|ply)$/i.test(f.name))
  if (!sources.length) return { meshes, errors: ['Choose STL, PLY or OBJ files together with their sidecars.'] }
  for (const file of files.filter(f => /\.mtl$/i.test(f.name))) {
    libraries.set(localName(file.name), materials(await file.text()))
  }
  for (const file of sources) {
    function add(g: BufferGeometry, suffix = '', finishes: Finish[] = [], warnings: string[] = []) {
      if (scale !== 1) g.getAttribute('position').array.forEach((value, i, a) => { a[i] = value * scale })
      let { geometry, surface, removed } = validate(g, repair)
      let filled = 0
      if (fillHoles && surface.boundary) {
        filled = fillMeshHoles(geometry).faces
        surface = (validate(geometry, false)).surface
      }
      const attributes: Packet['attributes'] = {}
      for (const [name, attr] of Object.entries(geometry.attributes))
        attributes[name] = { array: attr.array, itemSize: attr.itemSize, normalized: attr.normalized }
      meshes.push({
        name: suffix ? `${file.name} · ${suffix}` : file.name,
        attributes, groups: geometry.groups, index: geometry.index?.array, surface, removed, filled, finishes, warnings,
      })
    }
    const before = meshes.length
    try {
      if (/\.stl$/i.test(file.name)) {
        for (const {geometry, suffix} of readSTL(await file.arrayBuffer())) add(geometry, suffix)
      } else if (/\.ply$/i.test(file.name)) add(readPLY(await file.arrayBuffer()))
      else {
        const text = (await file.text()).replace(/#[^\r\n]*/g, '')
        const refs = Array.from(text.matchAll(/^\s*mtllib[ \t]+(.+)$/gm), m => localName(m[1]))
        const lib = new Map<string, Finish>()
        const warnings: string[] = []
        if (!refs.length && libraries.size === 1) refs.push([...libraries.keys()][0])
        for (const ref of refs) {
          const entries = libraries.get(ref)
          if (entries) entries.forEach((finish, name) => lib.set(name, finish))
          else warnings.push(`Missing ${ref}`)
        }
        const group = new OBJLoader().parse(text)
        for (const child of group.children) {
          if (!(child instanceof Mesh)) continue
          const notes = [...warnings]
          const finishes = [child.material].flat().map(({name}) => {
            if (name && !lib.has(name)) notes.push(`Missing material: ${name}`)
            const finish: Finish = lib.get(name) ?? { name }
            if (finish.texture && !child.geometry.hasAttribute('uv')) notes.push('Missing UV coordinates')
            return finish
          })
          add(child.geometry, child.name, finishes, notes)
        }
      }
      if (before === meshes.length) throw Error('No mesh faces found.')
    } catch (error) {
      meshes.length = before
      errors.push(`${file.name}: ${error instanceof Error ? error.message : 'Cannot read mesh.'}`)
    }
  }
  return { meshes, errors }
}

export function unpack(packet: Packet) {
  const g = new BufferGeometry()
  for (const [name, a] of Object.entries(packet.attributes))
    g.setAttribute(name, new BufferAttribute(a.array, a.itemSize, a.normalized))
  if (packet.index) g.setIndex(new BufferAttribute(packet.index, 1))
  g.groups = packet.groups
  return g
}
