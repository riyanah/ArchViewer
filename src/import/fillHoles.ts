import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2, Vector3 } from 'three'
import { inspect } from './surface'

function vertexIds(pos: BufferAttribute) {
  const ids = new Uint32Array(pos.count)
  const slots = new Uint32Array(2 ** Math.ceil(Math.log2(Math.max(8, pos.count * 1.5))))
  const mask = slots.length - 1
  const floats = new Float32Array(3)
  const bits = new Uint32Array(floats.buffer)
  let unique = 0
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    floats[0] = x || 0
    floats[1] = y || 0
    floats[2] = z || 0
    const hash = Math.imul(bits[0], 73856093) ^ Math.imul(bits[1], 19349663) ^ Math.imul(bits[2], 83492791)
    let slot = (hash ^ (hash >>> 16)) & mask
    while (slots[slot]) {
      const j = slots[slot] - 1
      if (pos.getX(j) === x && pos.getY(j) === y && pos.getZ(j) === z) break
      slot = (slot + 1) & mask
    }
    if (slots[slot]) ids[i] = ids[slots[slot] - 1]
    else {
      slots[slot] = i + 1
      ids[i] = unique++
    }
  }
  const first = new Int32Array(unique).fill(-1)
  for (let i = 0; i < ids.length; i++) if (first[ids[i]] < 0) first[ids[i]] = i
  return { ids, first }
}

function ensureIndexed(geometry: BufferGeometry) {
  if (geometry.index) return
  const count = geometry.getAttribute('position').count
  geometry.setIndex(Array.from({ length: count }, (_, i) => i))
}

function boundaryLoops(geometry: BufferGeometry) {
  ensureIndexed(geometry)
  const surface = inspect(geometry)
  const pos = geometry.getAttribute('position') as BufferAttribute
  const { ids, first } = vertexIds(pos)
  const edges: { start: number; end: number }[] = []
  const index = geometry.index!
  for (let i = 0; i < index.count; i += 3) {
    for (let e = 0; e < 3; e++) {
      if (surface.neighbors[i + e] >= 0) continue
      const a = index.getX(i + e)
      const b = index.getX(i + (e + 1) % 3)
      edges.push({ start: ids[a], end: ids[b] })
    }
  }

  const byStart = new Map<number, { start: number; end: number }[]>()
  for (const edge of edges) {
    const list = byStart.get(edge.start) ?? []
    list.push(edge)
    byStart.set(edge.start, list)
  }

  const loops: number[][] = []
  const used = new Set<string>()
  for (const edge of edges) {
    const key = `${edge.start}>${edge.end}`
    if (used.has(key)) continue
    const loop = [edge.start]
    used.add(key)
    let current = edge.end
    let guard = edges.length + 2
    while (current !== edge.start && guard-- > 0) {
      loop.push(current)
      const next = (byStart.get(current) ?? []).find(e => !used.has(`${e.start}>${e.end}`))
      if (!next) break
      used.add(`${next.start}>${next.end}`)
      current = next.end
    }
    if (current === edge.start && loop.length >= 3) loops.push(loop)
  }
  return { loops, first }
}

/**
 * Fill open boundary loops with triangles in a best-fit plane.
 * Reuses existing vertices (no new attribute samples). Skips very large loops
 * so intentional arch borders are not sealed. Returns how many triangles and
 * loops were filled.
 */
export function fillMeshHoles(geometry: BufferGeometry, options: { maxEdges?: number } = {}) {
  const maxEdges = options.maxEdges ?? 256
  const before = inspect(geometry).boundary
  const { loops, first } = boundaryLoops(geometry)
  if (!loops.length) return { faces: 0, loops: 0, skipped: 0, boundaryBefore: before, boundaryAfter: before }

  const pos = geometry.getAttribute('position') as BufferAttribute
  const indices = Array.from(geometry.index!.array as ArrayLike<number>)
  let faces = 0, filledLoops = 0, skipped = 0

  for (const loop of loops) {
    if (loop.length < 3 || loop.length > maxEdges) {
      skipped++
      continue
    }
    const points = loop.map(id => new Vector3().fromBufferAttribute(pos, first[id]))
    const normal = new Vector3()
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length]
      normal.x += (a.y - b.y) * (a.z + b.z)
      normal.y += (a.z - b.z) * (a.x + b.x)
      normal.z += (a.x - b.x) * (a.y + b.y)
    }
    if (normal.lengthSq() < 1e-12) {
      skipped++
      continue
    }
    normal.normalize()
    const tangent = Math.abs(normal.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)
    const xAxis = new Vector3().crossVectors(tangent, normal).normalize()
    const yAxis = new Vector3().crossVectors(normal, xAxis).normalize()
    const origin = points[0]
    const flat = points.map(p => {
      const d = p.clone().sub(origin)
      return new Vector2(d.dot(xAxis), d.dot(yAxis))
    })

    let tris: number[][]
    try {
      tris = ShapeUtils.triangulateShape(flat, [])
    } catch {
      skipped++
      continue
    }
    if (!tris.length) {
      skipped++
      continue
    }

    const area = flat.reduce((sum, p, i) => {
      const q = flat[(i + 1) % flat.length]
      return sum + (p.x * q.y - q.x * p.y)
    }, 0)
    for (const tri of tris) {
      const a = first[loop[tri[0]]]
      const b = first[loop[tri[1]]]
      const c = first[loop[tri[2]]]
      if (area >= 0) indices.push(a, b, c)
      else indices.push(a, c, b)
      faces++
    }
    filledLoops++
  }

  if (faces) {
    geometry.setIndex(indices)
    if (geometry.getAttribute('normal')) geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  }
  const boundaryAfter = inspect(geometry).boundary
  return { faces, loops: filledLoops, skipped, boundaryBefore: before, boundaryAfter }
}
