import { BufferAttribute, BufferGeometry, Matrix4, Triangle, Vector3 } from 'three'
import type { Arch } from '../types'
import type { Contact, Result, Snapshot, Query } from './index'
import { nearest, Surface } from './surface'

const NEAR_MM = 2
const order = {
  upper: ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28'],
  lower: ['48', '47', '46', '45', '44', '43', '42', '41', '31', '32', '33', '34', '35', '36', '37', '38'],
}

// An unrepaired scan may have collapsed faces. Exclude these from distance
// targets without compacting the position buffer used to index heat values.
function surfaceGeometry(data: Snapshot) {
  const positions = new BufferAttribute(data.positions, 3)
  const indices = data.indices ?? new Uint32Array(positions.count)
  const triangle = new Triangle()
  let count = 0
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = data.indices?.[i] ?? i
    const b = data.indices?.[i + 1] ?? i + 1
    const c = data.indices?.[i + 2] ?? i + 2
    triangle.setFromAttributeAndIndices(positions, a, b, c)
    if (!triangle.getArea()) continue
    indices[count++] = a
    indices[count++] = b
    indices[count++] = c
  }
  if (!count) return null
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setIndex(new BufferAttribute(indices.subarray(0, count), 1))
  return geometry
}

class Model extends Surface {
  readonly pose = new Matrix4()
  readonly inverse = new Matrix4()
  readonly rank: number
  readonly id: string
  readonly arch: Arch

  constructor(data: Snapshot, geometry: BufferGeometry) {
    super(geometry)
    this.id = data.id
    this.arch = data.arch
    this.rank = data.kind === 'tooth' ? order[data.arch].indexOf(data.id) : -1
  }
}

function heat(source: Model, targets: Model[]) {
  const attr = source.geometry.attributes.position
  const values = new Float32Array(attr.count)
  const point = new Vector3()
  const normal = new Vector3()
  const face = new Triangle()
  const hit = { point: new Vector3(), distance: 0, faceIndex: 0 }
  const candidates = targets.map(target => ({
    target,
    transform: new Matrix4().multiplyMatrices(target.inverse, source.pose),
  }))
  // Nearby vertices usually share their closest opposing tooth. Test it first
  // and use its distance to prune all remaining candidates, never to sample.
  let first = 0
  for (let i = 0; i < attr.count; i++) {
    let closest = Infinity
    const start = first
    for (let j = 0; j < candidates.length; j++) {
      const k = (start + j) % candidates.length
      const { target, transform } = candidates[k]
      point.fromBufferAttribute(attr, i).applyMatrix4(transform)
      if (target.root.bounds.distanceToPoint(point) >= closest) continue
      if (!target.bvh.closestPointToPoint(point, hit, 0, closest) || hit.distance >= closest) continue
      closest = hit.distance
      first = k
      target.triangle(hit.faceIndex, face).getNormal(normal)
      const behind = point.sub(hit.point).dot(normal) < 0
      values[i] = behind ? -closest : closest
    }
  }
  return values
}

interface Pair {
  a: Model
  b: Model
  kind: Contact['kind']
  limit: number
  relative?: Matrix4
  hit?: ReturnType<typeof nearest>
}

/** All mutable state belongs to this worker (or a single local test instance). */
export class Engine {
  private readonly models: Model[]
  private readonly pairs: Pair[] = []
  private readonly upper: Model[]
  private readonly lower: Model[]

  constructor(
    parts: Snapshot[],
    private readonly registered: boolean,
  ) {
    this.models = parts.flatMap(part => {
      const geometry = surfaceGeometry(part)
      return geometry ? [new Model(part, geometry)] : []
    })
    const arch = (side: Arch) => this.models.filter(m => m.arch === side).sort((a, b) => a.rank - b.rank)
    this.upper = arch('upper')
    this.lower = arch('lower')
    for (const group of [this.upper, this.lower]) {
      const teeth = group.filter(m => m.rank !== -1)
      for (let i = 0; i < teeth.length; i++) {
        for (let j = i + 1; j < teeth.length; j++) {
          // Match the case's IPR pairs: consecutive *present* teeth.
          const adjacent = j === i + 1
          this.pairs.push({
            a: teeth[i],
            b: teeth[j],
            kind: adjacent ? 'adjacent' : 'other',
            limit: adjacent ? Infinity : 0,
          })
        }
      }
    }
    if (registered) {
      for (const a of this.upper) {
        for (const b of this.lower) this.pairs.push({ a, b, kind: 'interarch', limit: NEAR_MM })
      }
    }
  }

  run(query: Query): Result {
    for (const m of this.models) {
      const elements = query.poses[m.id]
      if (Object.hasOwn(query.poses, m.id)) m.pose.fromArray(elements)
      else m.pose.identity()
      m.inverse.copy(m.pose).invert()
    }
    const contacts: Contact[] = []
    const relative = new Matrix4()
    for (const pair of this.pairs) {
      const { a, b, kind, limit } = pair
      relative.multiplyMatrices(a.inverse, b.pose)
      if (!pair.relative?.equals(relative)) {
        pair.hit = nearest(a, b, relative, limit)
        pair.relative = relative.clone()
      }
      if (!pair.hit) continue
      const { point, distance } = pair.hit
      contacts.push({
        a: a.id,
        b: b.id,
        kind,
        distance,
        intersects: distance === 0,
        point: point.clone().applyMatrix4(a.pose).toArray(),
      })
    }
    if (!query.heatmap || !this.registered || !this.upper.length || !this.lower.length) {
      return { contacts }
    }
    const distances = Object.fromEntries(
      this.models.map(m => [m.id, heat(m, m.arch === 'upper' ? this.lower : this.upper)]),
    )
    return { contacts, distances }
  }
}
