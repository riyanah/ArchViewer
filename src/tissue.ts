import { Box3, BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import type { Part } from './types'

const contact = 0.3 // mm
const reach = 5.5
const identity = new Matrix4()

function ramp(x: number) {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

// Pack three 17-bit grid coordinates into one exact JS number.
function gridKey(p: Vector3, min: Vector3, step: number) {
  const x = Math.round((p.x - min.x) / step)
  const y = Math.round((p.y - min.y) / step)
  const z = Math.round((p.z - min.z) / step)
  return (x * 131072 + y) * 131072 + z
}

// Solve on shared nodes even if STL triangles or UV seams duplicate positions.
// Keep the original display indices, attributes and each corner's exact rest point.
function topology(geometry: BufferGeometry, bounds: Box3) {
  const position = geometry.getAttribute('position')
  const node = new Uint32Array(position.count)
  const points: number[] = []
  const lookup = new Map<number, number>()
  const p = new Vector3()
  const step = Math.max(0.0001, bounds.getSize(p).length() / 131071)
  for (let i = 0; i < node.length; i++) {
    p.fromBufferAttribute(position, i)
    const key = gridKey(p, bounds.min, step)
    let j = lookup.get(key)
    if (j === undefined) {
      j = lookup.size
      lookup.set(key, j)
      points.push(p.x, p.y, p.z)
    }
    node[i] = j
  }

  // Build the one-ring in compressed rows; no per-frame neighbor searches.
  const index = geometry.index
  const corners = index?.count ?? node.length
  const offsets = new Uint32Array(lookup.size + 1)
  const at = (i: number) => node[index ? index.getX(i) : i]
  for (let i = 0; i < corners; i++) offsets[at(i) + 1] += 2
  for (let i = 1; i < offsets.length; i++) offsets[i] += offsets[i - 1]
  const cursor = offsets.slice()
  const neighbors = new Uint32Array(corners * 2)
  for (let i = 0; i + 2 < corners; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2)
    neighbors[cursor[a]++] = b
    neighbors[cursor[a]++] = c
    neighbors[cursor[b]++] = c
    neighbors[cursor[b]++] = a
    neighbors[cursor[c]++] = a
    neighbors[cursor[c]++] = b
  }
  // Compact repeated edges in place. Reuse cursor as the last row in which
  // a neighbor was seen, and store xyz offsets for the hot iteration loop.
  cursor.fill(0)
  let size = 0
  for (let i = 0; i < lookup.size; i++) {
    const start = offsets[i]
    offsets[i] = size
    for (let k = start; k < offsets[i + 1]; k++) {
      const j = neighbors[k]
      if (j === i || cursor[j] === i + 1) continue
      cursor[j] = i + 1
      neighbors[size++] = j * 3
    }
  }
  offsets[lookup.size] = size
  return { node, points: new Float64Array(points), offsets, neighbors: neighbors.slice(0, size) }
}

type Binding = { id: string; nodes: Uint32Array; weights: Float32Array; last: Matrix4 }

function bind(gum: Part, teeth: Part[], points: Float64Array, bounds: Box3) {
  const count = points.length / 3
  const nearest = new Float64Array(count).fill(reach)
  const sums = new Float64Array(count)
  const bindings: Binding[] = []
  const p = new Vector3()
  const center = new Vector3()
  const search = bounds.clone().expandByScalar(reach)
  const hit = { point: new Vector3(), distance: 0, faceIndex: 0 }
  const cell = count > 20000 ? Math.max(0.45, bounds.getSize(p).length() / 131071) : 0

  for (const { arch, kind, geometry, id } of teeth) {
    if (arch !== gum.arch || kind !== 'tooth') continue
    const position = geometry.getAttribute('position')
    if (!position || (geometry.index?.count ?? position.count) < 3) continue
    // Indirect traversal leaves even non-indexed crown geometry untouched.
    const tree = geometry.boundsTree ?? new MeshBVH(geometry, { indirect: true, setBoundingBox: false })
    const box = tree.getBoundingBox(new Box3())
    if (!box.intersectsBox(search)) continue
    const nodes: number[] = []
    const weights: number[] = []
    const samples = new Map<number, Vector3 | null>()
    for (let i = 0; i < count; i++) {
      p.fromArray(points, 3 * i)
      if (box.distanceToPoint(p) >= reach) continue
      let d: number
      if (cell) {
        // Dense scans: reuse the closest surface point locally, not a
        // piecewise-constant weight. Every node still has its own distance.
        const key = gridKey(p, bounds.min, cell)
        let sample = samples.get(key)
        if (sample === undefined) {
          center.subVectors(p, bounds.min).divideScalar(cell).round().multiplyScalar(cell).add(bounds.min)
          sample = tree.closestPointToPoint(center, hit, 0, reach + cell)?.point.clone() ?? null
          samples.set(key, sample)
        }
        if (!sample) continue
        d = sample.distanceTo(p)
      } else {
        d = tree.closestPointToPoint(p, hit, 0, reach)?.distance ?? reach
      }
      if (d >= reach) continue
      // Sum in exactly the same precision as the stored contributions so
      // that an isolated contact weight normalizes to one.
      const w = Math.fround(ramp((reach - d) / (reach - contact)) / (contact * contact + d * d))
      nearest[i] = Math.min(nearest[i], d)
      sums[i] += w
      nodes.push(i)
      weights.push(w)
    }
    if (nodes.length) bindings.push({
      id, nodes: Uint32Array.from(nodes), weights: Float32Array.from(weights), last: new Matrix4(),
    })
  }

  const mix = new Float32Array(count)
  const height = bounds.max.y - bounds.min.y
  for (let i = 0; i < count; i++) {
    if (!sums[i]) continue
    const y = points[3 * i + 1]
    const fromBase = gum.arch === 'upper' ? bounds.max.y - y : y - bounds.min.y
    const baseFade = height < 3 ? 1 : ramp((fromBase - 0.3) / 1.5)
    const strength = baseFade * ramp((reach - nearest[i]) / (reach - contact))
    // Dirichlet at the collar and fixed tissue, soft targets in between.
    mix[i] = 3 * strength * (1 - strength)
    sums[i] = strength / sums[i]
  }
  for (const { nodes, weights } of bindings) {
    for (let k = 0; k < nodes.length; k++) weights[k] *= sums[nodes[k]]
  }
  return { bindings, mix }
}

// Accumulate area-weighted normals directly on packed indexed meshes. Three's
// general path handles triangle soups and unusual attribute layouts.
function updateNormals(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  if (!geometry.index || !(position instanceof BufferAttribute) || !(normal instanceof BufferAttribute) ||
      !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array) ||
      position.itemSize !== 3 || normal.itemSize !== 3) {
    geometry.computeVertexNormals()
    return
  }
  const index = geometry.index.array
  const p = position.array, n = normal.array
  n.fill(0)
  for (let k = 0; k < index.length; k += 3) {
    const a = 3 * index[k], b = 3 * index[k + 1], c = 3 * index[k + 2]
    const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2]
    const u = p[c] - p[a], v = p[c + 1] - p[a + 1], w = p[c + 2] - p[a + 2]
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u
    for (let j = k; j < k + 3; j++) {
      const i = 3 * index[j]
      n[i] += nx
      n[i + 1] += ny
      n[i + 2] += nz
    }
  }
  geometry.normalizeNormals()
  normal.needsUpdate = true
}

/** Reference-space gingiva preview; inputs and their materials remain caller-owned. */
export class Tissue {
  readonly geometry: BufferGeometry
  private readonly rest: BufferGeometry
  private readonly graph: ReturnType<typeof topology>
  private readonly constraints: ReturnType<typeof bind>
  private readonly target: Float32Array
  private readonly a: Float32Array
  private readonly b: Float32Array

  constructor(gum: Part, teeth: Part[]) {
    this.rest = gum.geometry
    this.geometry = this.rest.clone()
    if (!this.geometry.hasAttribute('normal')) this.geometry.computeVertexNormals()
    this.geometry.computeBoundingBox()
    const bounds = this.geometry.boundingBox!
    this.graph = topology(this.rest, bounds)
    this.constraints = bind(gum, teeth, this.graph.points, bounds)
    this.target = new Float32Array(this.graph.points.length)
    this.a = new Float32Array(this.target.length)
    this.b = new Float32Array(this.target.length)
  }

  update(matrices: Record<string, Matrix4>): void {
    const { node, points } = this.graph
    const { target, geometry, rest } = this
    let changed = false
    for (const { id, last } of this.constraints.bindings) {
      const matrix = matrices[id] ?? identity
      if (!last.equals(matrix)) {
        changed = true
        last.copy(matrix)
      }
    }
    if (!changed) return

    target.fill(0)
    let moving = false
    for (const { last, nodes, weights } of this.constraints.bindings) {
      if (last.equals(identity)) continue
      moving = true
      const m = last.elements
      for (let k = 0; k < nodes.length; k++) {
        const i = nodes[k] * 3
        const x = points[i], y = points[i + 1], z = points[i + 2]
        const w = weights[k]
        target[i] += w * ((m[0] - 1) * x + m[4] * y + m[8] * z + m[12])
        target[i + 1] += w * (m[1] * x + (m[5] - 1) * y + m[9] * z + m[13])
        target[i + 2] += w * (m[2] * x + m[6] * y + (m[10] - 1) * z + m[14])
      }
    }
    const src = rest.getAttribute('position')
    const dst = geometry.getAttribute('position')
    if (moving) {
      const delta = this.solve()
      for (let i = 0; i < node.length; i++) {
        const j = 3 * node[i]
        dst.setXYZ(i, src.getX(i) + delta[j], src.getY(i) + delta[j + 1], src.getZ(i) + delta[j + 2])
      }
      updateNormals(geometry)
    } else {
      // Copy rather than add zero: also restores signed zero and authored normals.
      dst.array.set(src.array)
      if (rest.hasAttribute('normal')) {
        const normals = geometry.getAttribute('normal')
        normals.array.set(rest.getAttribute('normal').array)
        normals.needsUpdate = true
      } else geometry.computeVertexNormals()
    }
    dst.needsUpdate = true
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  }

  // Screened graph Laplacian on displacements, not absolute positions.
  // Always restart at the current targets: identical stages are history-free.
  private solve() {
    const { offsets, neighbors } = this.graph
    const { mix } = this.constraints
    const { target, a, b } = this
    // Both scratch buffers keep an exact copy of pinned targets throughout.
    a.set(target)
    b.set(target)
    let prev = target
    for (let pass = 0; pass < 8; pass++) {
      const next = pass % 2 ? b : a
      for (let i = 0; i < mix.length; i++) {
        const t = mix[i]
        if (!t) continue
        const start = offsets[i], end = offsets[i + 1]
        if (end === start) continue
        let x = 0, y = 0, z = 0
        for (let k = start; k < end; k++) {
          const n = neighbors[k]
          x += prev[n]
          y += prev[n + 1]
          z += prev[n + 2]
        }
        const j = 3 * i
        const s = t / (end - start)
        next[j] = (1 - t) * target[j] + s * x
        next[j + 1] = (1 - t) * target[j + 1] + s * y
        next[j + 2] = (1 - t) * target[j + 2] + s * z
      }
      prev = next
    }
    return prev
  }

  dispose(): void {
    this.geometry.dispose()
  }
}
