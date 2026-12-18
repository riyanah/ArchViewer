import { Box3, Matrix4, Plane, Triangle, Vector3 } from 'three'
import { getJSONStructure, MeshBVH, type TreeNode } from 'three-mesh-bvh'
import type { BufferGeometry } from 'three'

// Coincident to roundoff, not a clinical contact threshold.
const EPS = 1e-9

export class Surface {
  readonly bvh: MeshBVH
  readonly root: TreeNode

  constructor(readonly geometry: BufferGeometry) {
    // Private, single-group geometry. BVH construction creates/reorders its index.
    this.bvh = new MeshBVH(geometry, { maxLeafTris: 4 })
    this.root = getJSONStructure(this.bvh)
  }

  triangle(i: number, target: Triangle) {
    const index = this.geometry.index!.array
    const k = i * 3
    return target.setFromAttributeAndIndices(
      this.geometry.attributes.position,
      index[k],
      index[k + 1],
      index[k + 2],
    )
  }
}

function boxGapSq(a: Box3, b: Box3) {
  const x = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x)
  const y = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y)
  const z = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z)
  return x * x + y * y + z * z
}

class Face extends Triangle {
  readonly vertices = [this.a, this.b, this.c]
  readonly box = new Box3()
  readonly plane = new Plane()

  load(surface: Surface, i: number, transform?: Matrix4) {
    surface.triangle(i, this)
    if (transform) {
      for (const p of this.vertices) p.applyMatrix4(transform)
    }
    this.box.setFromPoints(this.vertices)
    this.getPlane(this.plane)
  }
}

// Witnesses for disjoint triangles are vertex/face or interior edge/edge.
// Include edge/face piercings for intersecting triangles. The first two cases
// also recover a real witness for coplanar overlaps (not the origin).
class Closest {
  readonly point = new Vector3()
  readonly p = new Vector3()
  readonly q = new Vector3()
  readonly u = new Vector3()
  readonly v = new Vector3()
  readonly normal = new Vector3()
  readonly delta = new Vector3()
  readonly cross = new Vector3()
  found = false

  constructor(public limitSq: number) {}

  consider(p: Vector3, q: Vector3) {
    const d = p.distanceToSquared(q)
    if (d <= this.limitSq) {
      this.found = true
      this.limitSq = d <= EPS * EPS ? 0 : d
      this.point.lerpVectors(p, q, 0.5)
    }
  }

  verticesAndPiercings(a: Face, b: Face) {
    for (let i = 0; i < 3 && this.limitSq; i++) {
      const start = a.vertices[i]
      const end = a.vertices[(i + 1) % 3]
      this.consider(start, b.closestPointToPoint(start, this.p))
      const s = b.plane.distanceToPoint(start)
      const t = b.plane.distanceToPoint(end)
      if (s * t < 0) {
        this.p.lerpVectors(start, end, s / (s - t))
        if (b.containsPoint(this.p)) this.consider(this.p, this.p)
      }
    }
  }

  compare(a: Face, b: Face) {
    if (boxGapSq(a.box, b.box) > this.limitSq) return
    this.verticesAndPiercings(a, b)
    this.verticesAndPiercings(b, a)
    const { u, v, normal, delta, cross, p, q } = this
    for (let i = 0; i < 3 && this.limitSq; i++) {
      const start = a.vertices[i]
      u.subVectors(a.vertices[(i + 1) % 3], start)
      for (let j = 0; j < 3; j++) {
        const other = b.vertices[j]
        v.subVectors(b.vertices[(j + 1) % 3], other)
        const denom = normal.crossVectors(u, v).lengthSq()
        if (!denom) continue // parallel: an endpoint suffices
        delta.subVectors(other, start)
        const s = cross.crossVectors(delta, v).dot(normal)
        if (s <= 0 || s >= denom) continue
        const t = cross.crossVectors(delta, u).dot(normal)
        if (t <= 0 || t >= denom) continue
        this.consider(
          p.copy(start).addScaledVector(u, s / denom),
          q.copy(other).addScaledVector(v, t / denom),
        )
      }
    }
  }
}

/** Dual-tree branch and bound. Work in A's frame; never transform a cached tree. */
export function nearest(a: Surface, b: Surface, bToA: Matrix4, limit: number) {
  const best = new Closest((limit + EPS) ** 2)
  const box = new Box3()
  const faceA = new Face()
  const faceB = new Face()

  function gap(x: TreeNode, y: TreeNode) {
    return boxGapSq(x.bounds, box.copy(y.bounds).applyMatrix4(bToA))
  }

  function visit(x: TreeNode, y: TreeNode, lower: number) {
    if (!best.limitSq || lower > best.limitSq) return
    if (!x.left && !y.left) {
      for (let j = y.offset; j < y.offset + y.count && best.limitSq; j++) {
        faceB.load(b, j, bToA)
        if (boxGapSq(x.bounds, faceB.box) > best.limitSq) continue
        for (let i = x.offset; i < x.offset + x.count && best.limitSq; i++) {
          faceA.load(a, i)
          best.compare(faceA, faceB)
        }
      }
      return
    }

    // Split the larger box, visiting the nearer child first to tighten the bound.
    const splitX =
      x.left &&
      (!y.left ||
        x.bounds.max.distanceToSquared(x.bounds.min) >= y.bounds.max.distanceToSquared(y.bounds.min))
    const x1 = splitX ? x.left! : x
    const x2 = splitX ? x.right! : x
    const y1 = splitX ? y : y.left!
    const y2 = splitX ? y : y.right!
    const d1 = gap(x1, y1)
    const d2 = gap(x2, y2)
    if (d1 <= d2) {
      visit(x1, y1, d1)
      visit(x2, y2, d2)
    } else {
      visit(x2, y2, d2)
      visit(x1, y1, d1)
    }
  }

  visit(a.root, b.root, gap(a.root, b.root))
  if (!best.found) return null
  return { point: best.point, distance: Math.sqrt(best.limitSq) }
}
