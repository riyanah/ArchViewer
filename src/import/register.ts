import { BufferGeometry, Matrix4, Vector3 } from 'three'
import type { Arch } from '../types'
import { inspect, type Surface } from './surface'

/** Symmetric 3×3 eigen-decomposition (Jacobi). Eigenvectors as columns of `vectors` (row-major 3×3), eigenvalues descending. */
function eigen3(cov: Float64Array) {
  const a = new Float64Array(cov)
  const v = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1])
  const at = (r: number, c: number) => a[r * 3 + c]
  const set = (r: number, c: number, value: number) => { a[r * 3 + c] = a[c * 3 + r] = value }

  for (let iter = 0; iter < 24; iter++) {
    let p = 0, q = 1, max = Math.abs(at(0, 1))
    for (const [i, j] of [[0, 2], [1, 2]] as const) {
      const m = Math.abs(at(i, j))
      if (m > max) { max = m; p = i; q = j }
    }
    if (max < 1e-14) break
    const app = at(p, p), aqq = at(q, q), apq = at(p, q)
    const theta = 0.5 * Math.atan2(2 * apq, aqq - app)
    const c = Math.cos(theta), s = Math.sin(theta)

    const bp = [at(p, 0), at(p, 1), at(p, 2)]
    const bq = [at(q, 0), at(q, 1), at(q, 2)]
    for (let k = 0; k < 3; k++) {
      if (k === p || k === q) continue
      set(p, k, c * bp[k] - s * bq[k])
      set(q, k, s * bp[k] + c * bq[k])
    }
    set(p, p, c * c * app - 2 * s * c * apq + s * s * aqq)
    set(q, q, s * s * app + 2 * s * c * apq + c * c * aqq)
    set(p, q, 0)

    for (let k = 0; k < 3; k++) {
      const vip = v[k * 3 + p], viq = v[k * 3 + q]
      v[k * 3 + p] = c * vip - s * viq
      v[k * 3 + q] = s * vip + c * viq
    }
  }

  const evals = [at(0, 0), at(1, 1), at(2, 2)]
  const order = [0, 1, 2].sort((i, j) => evals[j] - evals[i])
  return {
    values: order.map(i => evals[i]),
    vectors: order.map(i => new Vector3(v[i], v[3 + i], v[6 + i]).normalize()),
  }
}

function covariance(geometry: BufferGeometry) {
  const pos = geometry.getAttribute('position')
  const mean = new Vector3()
  const p = new Vector3()
  for (let i = 0; i < pos.count; i++) mean.add(p.fromBufferAttribute(pos, i))
  mean.multiplyScalar(1 / Math.max(1, pos.count))
  const c = new Float64Array(9)
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(mean)
    c[0] += p.x * p.x; c[1] += p.x * p.y; c[2] += p.x * p.z
    c[4] += p.y * p.y; c[5] += p.y * p.z; c[8] += p.z * p.z
  }
  c[3] = c[1]; c[6] = c[2]; c[7] = c[5]
  const n = Math.max(1, pos.count)
  for (let i = 0; i < 9; i++) c[i] /= n
  return { mean, cov: c }
}

export function applyRigid(geometry: BufferGeometry, matrix: Matrix4) {
  geometry.applyMatrix4(matrix)
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  const normal = geometry.getAttribute('normal')
  if (normal) geometry.computeVertexNormals()
}

function meanNormalY(surface: Surface) {
  let sum = 0, area = 0
  for (let i = 0; i < surface.normals.length; i += 3) {
    sum += surface.normals[i + 1]
    area++
  }
  return area ? sum / area : 0
}

/**
 * Rotate/translate a scan into the ArchViewer frame using PCA thickness → Y
 * and arch opening → +Z.
 */
export function orientToFrame(geometry: BufferGeometry, arch: Arch): { matrix: Matrix4; note: string } {
  if ((geometry.getAttribute('position')?.count ?? 0) < 4) {
    throw new Error('Mesh is too small to orient.')
  }
  const { mean, cov } = covariance(geometry)
  const { vectors } = eigen3(cov)
  const thickness = vectors[2].clone()
  const along = vectors[0].clone()
  along.sub(thickness.clone().multiplyScalar(along.dot(thickness))).normalize()
  if (along.lengthSq() < 1e-8) along.copy(vectors[1])
  const across = new Vector3().crossVectors(thickness, along).normalize()
  along.crossVectors(across, thickness).normalize()

  // Map scanner basis → world: across→X, thickness→Y, along→Z.
  const basis = new Matrix4().makeBasis(across, thickness, along)
  const matrix = new Matrix4()
    .makeTranslation(-mean.x, -mean.y, -mean.z)
    .premultiply(basis.clone().invert())

  const probe = geometry.clone()
  applyRigid(probe, matrix)
  let surface = inspect(probe)
  const want = arch === 'upper' ? -1 : 1
  if (Math.sign(meanNormalY(surface) || want) !== want) {
    const flip = new Matrix4().makeRotationX(Math.PI)
    matrix.premultiply(flip)
    applyRigid(probe, flip)
    surface = inspect(probe)
  }

  const pos = probe.getAttribute('position')
  let cx = 0, cz = 0
  for (let i = 0; i < pos.count; i++) {
    cx += pos.getX(i)
    cz += pos.getZ(i)
  }
  cx /= pos.count
  cz /= pos.count
  let moment = 0
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - cx
    const z = pos.getZ(i) - cz
    moment += z / (1 + x * x)
  }
  if (moment < 0) matrix.premultiply(new Matrix4().makeRotationY(Math.PI))

  applyRigid(geometry, matrix)
  geometry.computeBoundingBox()
  const center = geometry.boundingBox!.getCenter(new Vector3())
  const recenter = new Matrix4().makeTranslation(-center.x, -center.y, -center.z)
  matrix.premultiply(recenter)
  applyRigid(geometry, recenter)
  probe.dispose()

  return {
    matrix,
    note: `Oriented ${arch} arch into ArchViewer frame (PCA thickness → Y, opening → +Z).`,
  }
}

export interface BiteResult {
  gap: number
  note: string
}

function unionBox(geoms: BufferGeometry[]) {
  const min = new Vector3(Infinity, Infinity, Infinity)
  const max = new Vector3(-Infinity, -Infinity, -Infinity)
  const c = new Vector3()
  const p = new Vector3()
  let n = 0
  for (const g of geoms) {
    g.computeBoundingBox()
    min.min(g.boundingBox!.min)
    max.max(g.boundingBox!.max)
    const pos = g.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      c.add(p.fromBufferAttribute(pos, i))
      n++
    }
  }
  if (!n) throw new Error('Empty geometry for bite registration.')
  return { min, max, center: c.multiplyScalar(1 / n) }
}

/**
 * Stack already-oriented upper and lower arches into an approximate bite.
 * Rigid geometric seating only — not a clinical bite registration.
 */
export function registerBite(upper: BufferGeometry[], lower: BufferGeometry[]): BiteResult {
  if (!upper.length || !lower.length) throw new Error('Need upper and lower geometry to estimate a bite.')

  const U = unionBox(upper)
  const L = unionBox(lower)
  const shiftLower = new Matrix4().makeTranslation(U.center.x - L.center.x, 0, U.center.z - L.center.z)
  for (const g of lower) applyRigid(g, shiftLower)

  const L2 = unionBox(lower)
  const targetGap = 0.15
  const seat = new Matrix4().makeTranslation(0, (U.min.y - targetGap) - L2.max.y, 0)
  for (const g of lower) applyRigid(g, seat)

  const U2 = unionBox(upper)
  const L3 = unionBox(lower)
  const mid = new Vector3(
    (U2.center.x + L3.center.x) / 2,
    (U2.min.y + L3.max.y) / 2,
    (U2.center.z + L3.center.z) / 2,
  )
  const centerAll = new Matrix4().makeTranslation(-mid.x, -mid.y, -mid.z)
  for (const g of [...upper, ...lower]) applyRigid(g, centerAll)

  const seated = unionBox(lower)
  const up = unionBox(upper)
  const gap = up.min.y - seated.max.y
  return {
    gap,
    note: `Estimated bite registration · vertical gap ${gap.toFixed(2)} mm (geometric seating, not clinical).`,
  }
}
