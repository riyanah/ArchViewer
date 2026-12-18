import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import type { Arch, Part } from '../types'

export const SCAN = 0
export const GINGIVA = 1
export function teeth(arch: Arch) {
  const [right, left] = arch === 'upper' ? [10,20] : [40,30]
  return Array.from({length:16}, (_,i) => i < 8 ? right + 8 - i : left + i - 7)
}

export interface Surface {
  neighbors: Int32Array
  normals: Float32Array
  centers: Float32Array
  boundary: number
  nonManifold: number
  degenerate: number
}

/** Resolve aliases for traversal only. The hash is a lookup hint; equality is always exact. */
function aliases(pos: ReturnType<BufferGeometry['getAttribute']>) {
  const ids = new Uint32Array(pos.count)
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(pos.count * 1.5)))
  const mask = slots.length - 1
  const floats = new Float32Array(3)
  const bits = new Uint32Array(floats.buffer)
  let count = 0
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    // Normalize signed zero before hashing.
    floats[0] = x || 0
    floats[1] = y || 0
    floats[2] = z || 0
    const hash = Math.imul(bits[0],73856093) ^ Math.imul(bits[1],19349663) ^ Math.imul(bits[2],83492791)
    let slot = (hash ^ (hash >>> 16)) & mask
    while (slots[slot]) {
      const j = slots[slot] - 1
      if (pos.getX(j) === x && pos.getY(j) === y && pos.getZ(j) === z) break
      slot = (slot + 1) & mask
    }
    if (slots[slot]) ids[i] = ids[slots[slot]-1]
    else {
      slots[slot] = i+1
      ids[i] = count++
    }
  }
  return {ids,count}
}

export function inspect(g: BufferGeometry): Surface {
  const pos = g.getAttribute('position')
  const size = g.index?.count ?? pos?.count
  if (!pos || !size || size % 3 || pos.itemSize !== 3) throw Error('Expected a triangle surface.')
  for (const [name, attr] of Object.entries(g.attributes)) {
    if (attr.count !== pos.count || !attr.array.every(Number.isFinite)) throw Error(`Invalid ${name} values.`)
  }
  if (g.index && !g.index.array.every(i => Number.isInteger(i) && i >= 0 && i < pos.count))
    throw Error('Face refers to an invalid vertex.')

  const {ids:vertex,count:stride} = aliases(pos)
  const neighbors = new Int32Array(size).fill(-1)
  const normals = new Float32Array(size)
  const centers = new Float32Array(size)
  const edges = new Map<number, number>()
  let boundary = 0, nonManifold = 0, degenerate = 0
  function link(u: number, v: number, edge: number) {
    const key = u < v ? u * stride + v : v * stride + u
    const other = edges.get(key)
    if (other === undefined) {
      boundary++
      edges.set(key, edge)
    } else if (other >= 0) {
      boundary--
      neighbors[edge] = Math.floor(other / 3)
      neighbors[other] = Math.floor(edge / 3)
      edges.set(key, -other - 1)
    } else if (Number.isFinite(other)) {
      // A third incident face makes the edge ambiguous. Block traversal both ways.
      nonManifold++
      const first = -other - 1
      const second = neighbors[first] * 3
      for (let j = second; j < second + 3; j++)
        if (neighbors[j] === Math.floor(first / 3)) neighbors[j] = -1
      neighbors[first] = -1
      edges.set(key, -Infinity)
    }
  }
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3()
  for (let i = 0; i < size; i += 3) {
    const x = g.index?.getX(i) ?? i
    const y = g.index?.getX(i + 1) ?? i + 1
    const z = g.index?.getX(i + 2) ?? i + 2
    a.fromBufferAttribute(pos, x)
    b.fromBufferAttribute(pos, y)
    c.fromBufferAttribute(pos, z)
    n.copy(a).add(b).add(c).divideScalar(3).toArray(centers, i)
    n.crossVectors(b.sub(a), c.sub(a))
    if (!n.lengthSq()) {
      degenerate++
      continue
    }
    n.normalize().toArray(normals, i)
    link(vertex[x], vertex[y], i)
    link(vertex[y], vertex[z], i + 1)
    link(vertex[z], vertex[x], i + 2)
  }
  if (degenerate === size / 3) throw Error('No non-degenerate triangles.')
  return { neighbors, normals, centers, boundary, nonManifold, degenerate }
}

/** Extract in source order; compact indices so unrelated vertices cannot affect pivots or bounds. */
export function subset(g: BufferGeometry, faces: number[]) {
  const out = new BufferGeometry()
  const source: number[] = []
  const ids = new Map<number, number>()
  const indices: number[] = []
  let group = 0
  for (const face of faces) {
    const start = 3 * face
    while (group < g.groups.length && start >= g.groups[group].start + g.groups[group].count) group++
    const active = g.groups[group]
    if (active) {
      const last = out.groups.at(-1)
      if (last && last.materialIndex === active.materialIndex) last.count += 3
      else out.addGroup(g.index ? indices.length : source.length, 3, active.materialIndex)
    }
    for (let k = start; k < start + 3; k++) {
      if (!g.index) source.push(k)
      else {
        const orig = g.index.getX(k)
        let id = ids.get(orig)
        if (id === undefined) {
          ids.set(orig, (id = source.length))
          source.push(orig)
        }
        indices.push(id)
      }
    }
  }
  if (g.index) out.setIndex(indices)
  for (const [name, attr] of Object.entries(g.attributes)) {
    if (!(attr instanceof BufferAttribute)) throw Error('Interleaved scan attributes not supported.')
    const copy = attr.array.slice(0, source.length * attr.itemSize)
    for (let j = 0; j < source.length; j++)
      for (let k = 0; k < attr.itemSize; k++)
        copy[j * attr.itemSize + k] = attr.array[source[j] * attr.itemSize + k]
    out.setAttribute(name, new BufferAttribute(copy, attr.itemSize, attr.normalized))
  }
  return out
}

export function validate(g: BufferGeometry, repair: boolean) {
  let surface = inspect(g)
  const removed = repair ? surface.degenerate : 0
  if (removed) {
    const keep: number[] = []
    const n = surface.normals
    for (let i = 0; i < n.length; i += 3)
      if (n[i] || n[i + 1] || n[i + 2]) keep.push(i / 3)
    g = subset(g, keep)
    surface = inspect(g)
  }
  const normal = g.getAttribute('normal')
  if (!normal || !normal.array.some(Boolean)) g.computeVertexNormals()
  return { geometry: g, surface, removed }
}

export type Tool = { radius: number } | { angle: number }

/** A brush overwrites labels; a seeded fill grows only within the seed's current label. */
export class Labels {
  readonly values: Uint8Array
  readonly counts = new Map<number, number>()
  // Dense snapshots keep even a full-arch flood to one byte per source face.
  private stroke?: Uint8Array
  private past: Uint8Array[] = []
  private future: Uint8Array[] = []
  private visited: Uint8Array
  private queue: Int32Array

  constructor(readonly surface: Surface) {
    const count = surface.neighbors.length / 3
    this.values = new Uint8Array(count)
    this.counts.set(SCAN, count)
    this.visited = new Uint8Array(count)
    this.queue = new Int32Array(count)
  }
  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }
  private set(i: number, label: number) {
    const old = this.values[i]
    if (label === old) return
    const remaining = this.counts.get(old)! - 1
    if (remaining) this.counts.set(old, remaining)
    else this.counts.delete(old)
    this.counts.set(label, (this.counts.get(label) ?? 0) + 1)
    this.values[i] = label
  }
  paint(seed: number, label: number, tool: Tool) {
    const { visited, queue, values } = this
    if (!Number.isInteger(seed) || seed < 0 || seed >= values.length) return []
    const { centers: c, normals: n, neighbors } = this.surface
    const from = values[seed], origin = seed * 3
    const limit = 'angle' in tool ? Math.cos(tool.angle * Math.PI / 180) : 0
    const changed: number[] = []
    visited[seed] = 1
    queue[0] = seed
    let end = 1
    for (let k = 0; k < end; k++) {
      const face = queue[k]
      if (values[face] !== label) {
        this.stroke ??= values.slice()
        this.set(face, label)
        changed.push(face)
      }
      const i = face * 3
      for (let j = i; j < i + 3; j++) {
        const next = neighbors[j]
        if (next < 0 || visited[next]) continue
        const p = next * 3
        if ('angle' in tool) {
          if (values[next] !== from || n[i]*n[p] + n[i+1]*n[p+1] + n[i+2]*n[p+2] < limit - 1e-6) continue
        } else if (!tool.radius || (c[p]-c[origin])**2 + (c[p+1]-c[origin+1])**2 + (c[p+2]-c[origin+2])**2 > tool.radius**2) continue
        visited[next] = 1
        queue[end++] = next
      }
    }
    for (let k = 0; k < end; k++) visited[queue[k]] = 0
    return changed
  }
  commit() {
    if (!this.stroke) return
    this.past.push(this.stroke)
    if (this.past.length > 32 || this.past.length * this.values.length > 64 * 1024 * 1024) this.past.shift()
    this.stroke = undefined
    this.future = []
  }
  private replay(stack: Uint8Array[], inverse: Uint8Array[]) {
    const change = stack.pop()
    if (!change) return
    for (let i = 0; i < change.length; i++) {
      const label = change[i]
      change[i] = this.values[i]
      this.set(i,label)
    }
    inverse.push(change)
  }
  undo() { this.replay(this.past, this.future) }
  redo() { this.replay(this.future, this.past) }
  clear() {
    if (this.counts.get(SCAN) === this.values.length) return
    this.stroke ??= this.values.slice()
    this.values.fill(SCAN)
    this.counts.clear()
    this.counts.set(SCAN,this.values.length)
    this.commit()
  }
  /** Replace every face label in one undoable stroke. Length must match the surface. */
  applyAll(next: Uint8Array) {
    if (next.length !== this.values.length) throw Error('Label buffer does not match this mesh.')
    let changed = false
    for (let i = 0; i < next.length; i++) if (next[i] !== this.values[i]) { changed = true; break }
    if (!changed) return
    this.stroke ??= this.values.slice()
    this.counts.clear()
    for (let i = 0; i < next.length; i++) {
      this.values[i] = next[i]
      this.counts.set(next[i], (this.counts.get(next[i]) ?? 0) + 1)
    }
    this.commit()
  }
}

export interface Assignment {
  arch: Arch
  geometry: BufferGeometry
  material?: Part['material']
  label: number
  labels?: Labels
}
export function assignmentError(rows: Assignment[]) {
  const used = new Set<number>()
  for (const { arch, label, labels } of rows) {
    for (const id of label === SCAN && labels ? labels.counts.keys() : [label]) {
      if (id === SCAN || id === GINGIVA) continue
      if (!teeth(arch).includes(id)) return `FDI ${id} is not in the ${arch} arch.`
      if (used.has(id)) return `FDI ${id} is assigned more than once.`
      used.add(id)
    }
  }
}
export function makeParts(rows: Assignment[]): Part[] {
  const error = assignmentError(rows)
  if (error) throw Error(error)
  return rows.flatMap(({ arch, label, geometry, material, labels }, index) => {
    const groups = new Map<number, number[]>()
    if (labels && label === SCAN) {
      if (labels.values.length * 3 !== (geometry.index?.count ?? geometry.getAttribute('position').count))
        throw Error('Labels do not match this mesh.')
      if (labels.counts.size === 1) groups.set(labels.values[0], [])
      else labels.values.forEach((value, i) => {
        if (!groups.has(value)) groups.set(value, [])
        groups.get(value)!.push(i)
      })
    } else groups.set(label, [])
    return Array.from(groups, ([value, faces]): Part => {
      const kind = value === SCAN ? 'scan' : value === GINGIVA ? 'gingiva' : 'tooth'
      return {
        id: kind === 'tooth' ? String(value) : `${arch}-${kind}-${index + 1}`,
        kind, arch, material,
        geometry: groups.size === 1 ? geometry : subset(geometry, faces),
      }
    })
  })
}
