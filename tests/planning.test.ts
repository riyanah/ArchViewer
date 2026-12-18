import assert from 'node:assert/strict'
import test from 'node:test'
import { BoxGeometry, BufferGeometry, Matrix4, Vector3 } from 'three'
import {
  applyTool,
  blankMove,
  frames,
  fromMatrix,
  matrix,
  numberLabel,
  progress,
  tools,
} from '../src/planning'
import type { Frame } from '../src/planning'
import type { Move, Part, Plan, XYZ } from '../src/types'

function tooth(id: string, x = 0, y = 0, z = 0): Part {
  return {
    id,
    arch: Number(id[0]) < 3 ? 'upper' : 'lower',
    kind: 'tooth',
    geometry: new BoxGeometry(4, 6, 8).translate(x, y, z),
  }
}

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`)
}

function samePoint(a: Vector3, b: Vector3) {
  near(a.distanceTo(b), 0)
}

function sameMatrix(a: Matrix4, b: Matrix4) {
  a.elements.forEach((value, i) => near(value, b.elements[i]))
}

const parts = [
  tooth('12', -12, 4, 18),
  tooth('11', -4, 7, 20),
  tooth('21', 4, 4, 20),
  tooth('22', 12, 4, 18),
  tooth('23', 18, 4, 13),
  tooth('26', 23, 4, -8),
  tooth('41', -3, -5, 18),
  tooth('31', 3, -5, 18),
  tooth('37', 23, -5, -15),
]
const axes = frames(parts)

function plan(moves: Record<string, Move> = {}): Plan {
  return { stages: 12, moves, ipr: { '11:21': 0.2 }, attachments: {} }
}

function endpoint(frame: Frame, move = blankMove()) {
  return frame.center.clone().applyMatrix4(matrix(frame, move, 1))
}

test('blank moves own their arrays; permanent FDI ↔ Universal labels cover both arches', () => {
  const a = blankMove()
  a.pivot[0] = 2
  a.translation[1] = 3
  a.rotation[2] = 4
  assert.deepEqual(blankMove(), {
    translation: [0, 0, 0],
    rotation: [0, 0, 0],
    pivot: [0, 0, 0],
    locked: false,
    start: 0,
    end: 1,
  })
  const row =
    '18 17 16 15 14 13 12 11 21 22 23 24 25 26 27 28 38 37 36 35 34 33 32 31 41 42 43 44 45 46 47 48'
  row.split(' ').forEach((id, i) => {
    assert.equal(numberLabel(id, true), `#${i + 1}`)
    assert.equal(numberLabel(id, false), id)
  })
  for (const id of ['base', '12a', '49', '50', '01', '11:12']) assert.equal(numberLabel(id, true), id)
})

test('frames use immutable baseline bounds and arch neighbors, never tissue or empty scans', () => {
  const ignored: Part[] = [
    { ...tooth('24'), kind: 'gingiva' },
    { ...tooth('25'), geometry: new BufferGeometry() },
    { ...tooth('27'), kind: 'scan' },
    { ...tooth('28'), kind: 'base' },
  ]
  assert.deepEqual(frames([...parts, ...ignored].reverse()), axes)
  samePoint(axes['11'].center, new Vector3(-4, 7, 20))
  samePoint(axes['11'].mesial, new Vector3(16, 0, 2).normalize())
  assert.ok(axes['21'].mesial.x < 0 && axes['21'].buccal.z > 0)
  assert.equal(axes['11'].extrusion.y, -1)
  assert.equal(axes['41'].extrusion.y, 1)
  assert.equal(parts[0].geometry.boundingBox, null)
})

test('isolated, coincident and distant teeth retain orthonormal, outward-facing axes', () => {
  for (const q of [1, 2, 3, 4]) {
    const s = q === 1 || q === 4 ? -1 : 1
    for (let k = 1; k <= 8; k++) {
      const id = `${q}${k}`
      const { mesial, buccal, extrusion } = frames([tooth(id)])[id]
      for (const axis of [mesial, buccal, extrusion]) near(axis.length(), 1)
      near(mesial.dot(buccal), 0)
      near(mesial.dot(extrusion), 0)
      near(buccal.dot(extrusion), 0)
      if (k === 1) assert.ok(mesial.x * s < -0.9 && buccal.z > 0.9)
      if (k >= 6) assert.ok(mesial.z > 0.9 && buccal.x * s > 0.9)
    }
  }
  const sparse = frames([tooth('11'), tooth('21'), tooth('28', 20, 4, 100)])
  for (const id of ['11', '21']) assert.deepEqual(sparse[id], frames([tooth(id)])[id])
})

test('sequencing clamps, handles instantaneous moves and plays through locks', () => {
  const move: Move = { ...blankMove(), locked: true, start: 0.25, end: 0.75, translation: [2, -3, 4] }
  const frame = axes['21']
  for (const [t, f] of [
    [-1, 0],
    [0.25, 0],
    [0.375, 0.25],
    [0.75, 1],
    [2, 1],
  ]) {
    near(progress(move, t), f)
    const d = frame.mesial
      .clone()
      .multiplyScalar(2 * f)
      .addScaledVector(frame.buccal, -3 * f)
      .addScaledVector(frame.extrusion, 4 * f)
    sameMatrix(matrix(frame, move, t), new Matrix4().makeTranslation(d))
  }
  move.start = move.end = 0.5
  assert.equal(progress(move, 0.499), 0)
  assert.equal(progress(move, 0.5), 1)
  move.start = move.end = 0
  assert.equal(progress(move, 0), 0)
  assert.equal(progress(move, 0.001), 1)
})

test('compound move rotates right-handed about the offset pivot, then translates', () => {
  const frame = axes['41']
  const move: Move = { ...blankMove(), rotation: [76, -24, 18], pivot: [2, 8, -3], translation: [0, 0, 4] }
  const pivot = frame.center.clone().add(new Vector3(...move.pivot))
  const point = new Vector3(-3, 4, 1)
  const expected = point
    .clone()
    .sub(pivot)
    .applyAxisAngle(frame.mesial, (9 * Math.PI) / 180)
    .applyAxisAngle(frame.buccal, (-12 * Math.PI) / 180)
    .applyAxisAngle(frame.extrusion, (38 * Math.PI) / 180)
    .add(pivot)
    .addScaledVector(frame.extrusion, 2)
  const half = matrix(frame, move, 0.5)
  near(half.determinant(), 1)
  samePoint(point.applyMatrix4(half), expected)
  samePoint(pivot.clone().applyMatrix4(half), pivot.clone().addScaledVector(frame.extrusion, 2))
})

test('world transform round trips across all quadrants, including gimbal lock and pivot changes', () => {
  for (const frame of Object.values(axes)) {
    for (const tip of [-180, -93, -90, -89.99999, -1, 0, 81, 89.999999, 90, 113]) {
      const move: Move = {
        ...blankMove(),
        rotation: [123, tip, -42],
        translation: [-6, 8, -1],
        pivot: [4, 2, 7],
      }
      const world = matrix(frame, move, 1)
      for (const offset of [undefined, move.pivot]) {
        const recovered = fromMatrix(frame, world, offset)
        assert.deepEqual(recovered.pivot, offset ?? [0, 0, 0])
        assert.notEqual(recovered.pivot, move.pivot)
        sameMatrix(matrix(frame, recovered, 1), world)
      }
    }
  }
})

test('independent rigid legacy matrices convert exactly without mutation', () => {
  for (let i = 1; i < 100; i++) {
    const axis = new Vector3(Math.sin(i), Math.cos(i), Math.sin(i * 0.3)).normalize()
    const world = new Matrix4().makeRotationAxis(axis, i).setPosition(-4, i, 0.7)
    const original = world.clone()
    const frame = axes[i % 2 ? '12' : '31']
    sameMatrix(matrix(frame, fromMatrix(frame, world), 1), original)
    assert.deepEqual(world, original)
  }
})

test('all tools respect selection, locks, sequencing and immutable input', () => {
  const move: Move = { ...blankMove(), pivot: [0.5, 2, -1], rotation: [30, 4, 2], start: 0.2, end: 0.9 }
  const initial = plan({ '11': move, '21': { ...move, locked: true }, '23': blankMove() })
  const copy = structuredClone(initial)
  const selection = ['11', '21', '11', 'missing']
  for (const { name } of tools) {
    const result = applyTool(initial, axes, selection, name, 0.3)
    assert.notEqual(result, initial, name)
    assert.equal(result.moves['21'], initial.moves['21'])
    assert.equal(result.moves['23'], initial.moves['23'])
    assert.equal(result.moves['11'].start, move.start)
    assert.equal(result.moves['11'].end, move.end)
    assert.deepEqual(result.moves['11'].pivot, move.pivot)
    assert.equal(result.ipr, initial.ipr)
    assert.equal(result.attachments, initial.attachments)
    assert.equal(result.stages, initial.stages)
    assert.deepEqual(result, applyTool(initial, axes, ['21', '11'], name, 0.3))
  }
  assert.deepEqual(initial, copy)
  assert.deepEqual(axes, frames(parts))
  assert.equal(applyTool(initial, axes, [], 'Expansion', 1), initial)
  assert.equal(applyTool(initial, axes, ['21'], 'Expansion', 1), initial)
  assert.equal(applyTool(initial, axes, selection, 'Expansion', NaN), initial)
  assert.equal(applyTool(initial, axes, selection, 'unknown', 1), initial)
})

test('directional tools add world displacements to existing endpoints', () => {
  const selected = Object.keys(axes)
  const move: Move = { ...blankMove(), pivot: [1, -3, 2], rotation: [17, 5, -3], translation: [-4, 2, 0] }
  const initial = plan(Object.fromEntries(selected.map((id) => [id, move])))
  function check(tool: string, id: string, expected: XYZ) {
    const result = applyTool(initial, axes, selected, tool, 2)
    const delta = endpoint(axes[id], result.moves[id]).sub(endpoint(axes[id], move))
    samePoint(delta, new Vector3(...expected))
  }
  check('Expansion', '12', [-2, 0, 0])
  check('Expansion', '37', [2, 0, 0])
  check('Midline', '41', [2, 0, 0])
  check('Anterior retraction', '23', [0, 0, -2])
  check('Anterior retraction', '26', [0, 0, 0])
  check('Distalization', '37', [0, 0, -2])
  check('Overbite', '11', [0, -2, 0])
  check('Overbite', '41', [0, 2, 0])
  check('Overjet', '11', [0, 0, 2])
  check('Overjet', '41', [0, 0, -2])
  check('Overjet', '37', [0, 0, 0])
})

test('leveling and derotation use existing targets and stop at their reference', () => {
  const initial = plan({ '11': { ...blankMove(), translation: [0, 0, -3], rotation: [-4, 3, 5] } })
  const selected = ['11', '21']
  const leveled = applyTool(initial, axes, selected, 'Leveling', 20)
  for (const id of selected) near(endpoint(axes[id], leveled.moves[id]).y, 5)
  const partial = applyTool(initial, axes, selected, 'Derotation', 3)
  assert.deepEqual(partial.moves['11'].rotation, [-1, 3, 5])
  assert.deepEqual(applyTool(partial, axes, selected, 'Derotation', 3).moves['11'].rotation, [0, 3, 5])
})

test('alignment corrects outliers without bridging missing teeth or flattening quadratic curves', () => {
  const row = frames(
    ['13', '12', '11', '21', '22'].map((id, i) => tooth(id, 8 * (i - 2), 0, 20 - (i - 2) ** 2)),
  )
  const initial = plan({ '11': { ...blankMove(), translation: [0, 3, 0] } })
  const result = applyTool(initial, row, ['11'], 'Alignment', 2)
  near(result.moves['11'].translation[1], 1)
  const sparse = frames([tooth('13'), tooth('11', 4), tooth('21', 8)])
  assert.equal(applyTool(initial, sparse, ['11'], 'Alignment', 2), initial)
})

test('space closure contracts each selected arch independently; negative amounts open', () => {
  const selected = ['41', '21', '11', '31']
  for (const amount of [1, -1]) {
    const result = applyTool(plan(), axes, selected, 'Space closure', amount)
    for (const id of selected) near(result.moves[id].translation[0], amount)
  }
  const initial = plan()
  assert.equal(applyTool(initial, axes, ['11', '41'], 'Space closure', 1), initial)
})
