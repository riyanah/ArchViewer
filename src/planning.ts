import { Box3, Matrix4, Vector3 } from 'three'
import type { Move, Part, Plan, XYZ } from './types'

export interface Frame {
  center: Vector3
  mesial: Vector3
  buccal: Vector3
  extrusion: Vector3
}

export function blankMove(): Move {
  return {
    translation: [0, 0, 0],
    rotation: [0, 0, 0],
    pivot: [0, 0, 0],
    start: 0,
    end: 1,
    locked: false,
  }
}

const permanent = /^[1-4][1-8]$/
const rad = Math.PI / 180
const side = (id: string) => (id[0] === '2' || id[0] === '3' ? 1 : -1)
// Signed arch index, increasing from patient right to left, no missing slot at zero.
const slot = (id: string) => side(id) * (Number(id[1]) - 0.5)

export function numberLabel(id: string, universal: boolean): string {
  if (!universal || !permanent.test(id)) return id
  const n = Number(id[1])
  return `#${[9 - n, 8 + n, 25 - n, 24 + n][Number(id[0]) - 1]}`
}

function rowFor(axes: Record<string, Frame>, vertical: number) {
  return Object.keys(axes)
    .filter((id) => permanent.test(id) && axes[id].extrusion.y === vertical)
    .sort((a, b) => slot(a) - slot(b))
}

export function frames(parts: Part[]): Record<string, Frame> {
  const axes: Record<string, Frame> = {}
  const point = new Vector3()
  for (const part of parts) {
    if (part.kind !== 'tooth' || !permanent.test(part.id)) continue
    const positions = part.geometry.getAttribute('position')
    if (!positions?.count) continue
    // Don't change the immutable geometry or depend on a cached bounding box.
    const bounds = new Box3()
    for (let i = 0; i < positions.count; i++) {
      bounds.expandByPoint(point.fromBufferAttribute(positions, i))
    }
    const center = bounds.getCenter(new Vector3())
    if (!center.toArray().every(Number.isFinite)) continue
    axes[part.id] = {
      center,
      mesial: new Vector3(),
      buccal: new Vector3(),
      extrusion: new Vector3(0, part.arch === 'upper' ? -1 : 1, 0),
    }
  }

  for (const vertical of [-1, 1]) {
    const row = rowFor(axes, vertical)
    row.forEach((id, i) => {
      const { center, mesial, buccal } = axes[id]
      const s = side(id)
      // Approximate tangent for isolated teeth and a sign check for crowded teeth.
      const angle = [6, 25, 52, 72, 79, 85, 90, 90][Number(id[1]) - 1] * rad
      mesial.set(-s * Math.cos(angle), 0, Math.sin(angle))
      const before = row[i - 1]
      const after = row[i + 1]
      const a = before && slot(id) - slot(before) === 1 ? axes[before].center : center
      const b = after && slot(after) - slot(id) === 1 ? axes[after].center : center
      const chord = new Vector3().subVectors(b, a).setY(0).normalize().multiplyScalar(-s)
      if (chord.dot(mesial) > 0.5) {
        mesial.lerp(chord, a === center || b === center ? 0.5 : 1).normalize()
      }
      buccal.set(s * mesial.z, 0, -s * mesial.x)
    })
  }
  return axes
}

export function progress(move: Move, t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  if (t < move.start) return 0
  if (t >= move.end) return 1
  return (t - move.start) / (move.end - move.start)
}

function localComponents(frame: Frame, delta: Vector3): XYZ {
  return [delta.dot(frame.mesial), delta.dot(frame.buccal), delta.dot(frame.extrusion)]
}

export function matrix(frame: Frame, move: Move, t: number): Matrix4 {
  const f = progress(move, t)
  if (!f) return new Matrix4()
  const { center, mesial, buccal, extrusion } = frame
  const [axial, tip, torque] = move.rotation
  const [m, b, e] = move.translation
  const pivot = center.clone().add(new Vector3(...move.pivot))
  const rotation = new Matrix4()
    .makeRotationAxis(extrusion, axial * rad * f)
    .multiply(new Matrix4().makeRotationAxis(buccal, tip * rad * f))
    .multiply(new Matrix4().makeRotationAxis(mesial, torque * rad * f))
  // x' = R(x - p) + p + d. Translation remains along the baseline axes.
  const offset = pivot
    .clone()
    .applyMatrix4(rotation)
    .negate()
    .add(pivot)
    .addScaledVector(mesial, m * f)
    .addScaledVector(buccal, b * f)
    .addScaledVector(extrusion, e * f)
  return rotation.setPosition(offset)
}

/** Recover the endpoint of a proper rigid world transform, not its timing or turn count. */
export function fromMatrix(frame: Frame, transform: Matrix4, pivot: XYZ = [0, 0, 0]): Move {
  const { center, mesial, buccal, extrusion } = frame
  const p = center.clone().add(new Vector3(...pivot))
  const delta = p.clone().applyMatrix4(transform).sub(p)

  // A dental frame may be reflected. Decompose in a right-handed basis first,
  // then restore the axial sign. atan2 retains precision near ±90° tip.
  const normal = new Vector3().crossVectors(mesial, buccal)
  const basis = new Matrix4().makeBasis(mesial, buccal, normal)
  const r = basis.clone().transpose().multiply(transform).multiply(basis).elements
  const cosTip = Math.hypot(r[0], r[1])
  const tip = Math.atan2(-r[2], cosTip)
  const axial = cosTip < 1e-12 ? Math.atan2(-r[4], r[5]) : Math.atan2(r[1], r[0])
  // Undo Z before reading X, so torque does not depend on two near-zero entries.
  const s = Math.sin(axial)
  const c = Math.cos(axial)
  const torque = Math.atan2(s * r[8] - c * r[9], c * r[5] - s * r[4])
  return {
    ...blankMove(),
    pivot: [...pivot],
    translation: localComponents(frame, delta),
    rotation: [(axial * Math.sign(normal.dot(extrusion))) / rad, tip / rad, torque / rad],
  }
}

export const tools = [
  { name: 'Expansion', unit: 'mm', hint: 'Shift each side outward along X; negative narrows.' },
  {
    name: 'Alignment',
    unit: 'mm',
    hint: 'Smooth the arch curve toward neighboring centers, up to this distance.',
  },
  {
    name: 'Leveling',
    unit: 'mm',
    hint: 'Move toward the mean center height of the arch, up to this distance.',
  },
  {
    name: 'Space closure',
    unit: 'mm',
    hint: 'Slide selected teeth toward the middle of their group; amount per outer end.',
  },
  { name: 'Distalization', unit: 'mm', hint: 'Move opposite the local mesial axis.' },
  { name: 'Anterior retraction', unit: 'mm', hint: 'Shift incisors and canines posteriorly.' },
  { name: 'Derotation', unit: '°', hint: 'Reduce planned axial rotation toward zero, up to this angle.' },
  { name: 'Midline', unit: 'mm', hint: 'Shift toward patient left; negative shifts right.' },
  { name: 'Overbite', unit: 'mm', hint: 'Extrude selected incisors and canines; negative intrudes.' },
  {
    name: 'Overjet',
    unit: 'mm',
    hint: 'Shift upper front teeth anteriorly and lower front teeth posteriorly.',
  },
]

// Positive amounts approach the target without overshooting. Negative reverses the shift.
function approach(error: number, amount: number) {
  return Math.sign(error) * Math.sign(amount) * Math.min(Math.abs(error), Math.abs(amount))
}

export function applyTool(
  plan: Plan,
  axes: Record<string, Frame>,
  selected: string[],
  tool: string,
  amount: number,
): Plan {
  if (!amount || !Number.isFinite(amount) || !tools.some((t) => t.name === tool)) return plan
  const selection = new Set(selected)
  const moves = { ...plan.moves }
  let changed = false
  for (const vertical of [-1, 1]) {
    const row = rowFor(axes, vertical)
    const group = row.filter((id) => selection.has(id))
    if (!group.length) continue
    // All edits in a pass use the same pre-edit target positions, including locked anchors.
    const centers = row.map((id) =>
      axes[id].center.clone().applyMatrix4(matrix(axes[id], plan.moves[id] ?? blankMove(), 1)),
    )
    const meanY = centers.reduce((sum, p) => sum + p.y, 0) / centers.length
    for (const [rank, id] of group.entries()) {
      const move = plan.moves[id] ?? blankMove()
      if (move.locked) continue
      const frame = axes[id]
      const i = row.indexOf(id)
      const anterior = Number(id[1]) <= 3
      const delta = new Vector3()
      switch (tool) {
        case 'Expansion':
          delta.x = side(id) * amount
          break
        case 'Alignment': {
          if (!row[i - 1] || !row[i + 1] || slot(row[i + 1]) - slot(row[i - 1]) !== 2) continue
          const target = centers[i - 1].clone().lerp(centers[i + 1], 0.5)
          // Four-point interpolation preserves a smoothly curved arch where possible.
          if (row[i - 2] && row[i + 2] && slot(row[i + 2]) - slot(row[i - 2]) === 4) {
            target
              .multiplyScalar(4 / 3)
              .addScaledVector(centers[i - 2], -1 / 6)
              .addScaledVector(centers[i + 2], -1 / 6)
          }
          delta.copy(frame.buccal).multiplyScalar(approach(target.sub(centers[i]).dot(frame.buccal), amount))
          break
        }
        case 'Leveling':
          delta.y = approach(meanY - centers[i].y, amount)
          break
        case 'Space closure':
          if (group.length < 2) continue
          delta.copy(frame.mesial).multiplyScalar(-side(id) * (1 - (2 * rank) / (group.length - 1)) * amount)
          break
        case 'Distalization':
          delta.copy(frame.mesial).multiplyScalar(-amount)
          break
        case 'Anterior retraction':
          if (anterior) delta.z = -amount
          break
        case 'Derotation': {
          const [axial, tip, torque] = move.rotation
          if (!axial) continue
          moves[id] = { ...move, rotation: [axial + approach(-axial, amount), tip, torque] }
          changed = true
          continue
        }
        case 'Midline':
          delta.x = amount
          break
        case 'Overbite':
          if (anterior) delta.y = vertical * amount
          break
        case 'Overjet':
          if (anterior) delta.z = -vertical * amount
          break
      }
      if (!delta.lengthSq()) continue
      const [m, b, e] = localComponents(frame, delta)
      const [x, y, z] = move.translation
      moves[id] = { ...move, translation: [x + m, y + b, z + e] }
      changed = true
    }
  }
  return changed ? { ...plan, moves } : plan
}
