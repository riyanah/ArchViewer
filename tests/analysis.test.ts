import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
} from 'three'
import { Analyzer } from '../src/analysis'
import type { Part } from '../src/types'

function tooth(id: string, geometry: BufferGeometry): Part {
  return { id, arch: Number(id) < 30 ? 'upper' : 'lower', kind: 'tooth', geometry }
}

function tri(...points: number[]) {
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
}

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`)
}

test('present FDI neighbors follow patient right to left, including midlines and missing teeth', async () => {
  const parts = ['31', '12', '22', '42', '14', '11', '32', '41', '21'].map((id, i) =>
    tooth(id, new BoxGeometry().translate(i * 10, 0, 0)),
  )
  const analyzer = new Analyzer(parts, false)
  const { contacts, distances } = await analyzer.analyze({}, true)
  assert.deepEqual(
    contacts.map(c => `${c.a}:${c.b}`),
    ['14:12', '12:11', '11:21', '21:22', '42:41', '41:31', '31:32'],
  )
  assert.ok(contacts.every(c => c.kind === 'adjacent' && c.distance >= 9 && !c.intersects))
  assert.equal(distances, undefined)
  analyzer.dispose()
})

test('exact interior edge witnesses, world anchor and immutable staged queries', async () => {
  const a = tri(-2, 0, 0, 2, 0, 0, 0, 0, -2)
  const b = tri(0, -2, 1, 0, 2, 1, 0, 0, 3)
  const analyzer = new Analyzer([tooth('11', a), tooth('21', b)], true)
  const transform = new Matrix4().makeRotationY(Math.PI / 2).setPosition(5, 6, 7)
  const staged = analyzer.analyze({ 11: transform, 21: transform }, false)
  transform.identity()
  const original = analyzer.analyze({}, false)
  const [hit] = (await staged).contacts
  close(hit.distance, 1)
  hit.point.forEach((v, i) => close(v, [5.5, 6, 7][i]))
  assert.deepEqual((await original).contacts[0].point, [0, 0, 0.5])
  assert.equal(a.index, null)
  assert.equal(b.boundingBox, null)
  analyzer.dispose()
  await assert.rejects(analyzer.analyze({}, false), /disposed/)
})

test('a piercing far from every vertex and coplanar overlaps have real, non-origin anchors', async () => {
  const surface = tooth('11', tri(8, 8, 4, 12, 8, 4, 10, 12, 4))
  const piercing = tooth('12', tri(10, 9, 2, 10, 9, 6, 10, 10, 6))
  const coplanar = tooth('21', tri(8, 11, 4, 12, 11, 4, 10, 7, 4))
  const analyzer = new Analyzer([surface, piercing, coplanar], false)
  const { contacts } = await analyzer.analyze({}, false)
  assert.equal(contacts.length, 3)
  assert.ok(contacts.some(c => c.kind === 'other' && c.a === '12' && c.b === '21'))
  for (const {
    distance,
    point: [x, y, z],
    intersects,
  } of contacts) {
    assert.ok(intersects && distance === 0)
    assert.ok(x >= 8 && x <= 12 && y >= 8 && y <= 11)
    close(z, 4)
  }
  analyzer.dispose()
})

test('a shared bounding box alone is not intersection; face distance survives relative rotation', async () => {
  const box = new BoxGeometry(10, 10, 10, 3, 3, 3)
  const indices = box.index!.array.slice()
  const inside = new BoxGeometry(1, 1, 1)
  const analyzer = new Analyzer([tooth('11', box), tooth('21', inside)], true)
  const moved = new Matrix4().makeRotationZ(Math.PI / 4).setPosition(3, 0, 0)
  const [hit] = (await analyzer.analyze({ 21: moved }, true)).contacts
  assert.equal(hit.intersects, false)
  close(hit.distance, 2 - Math.SQRT1_2)
  close(hit.point[0], 5 - hit.distance / 2)
  assert.equal((await analyzer.analyze({}, false)).contacts[0].distance, 4.5)
  assert.deepEqual(box.index!.array, indices)
  assert.equal(box.boundsTree, undefined)
  analyzer.dispose()
})

test('registration gates unsplit near pairs and per-vertex signed distances, but not heat range', async () => {
  const parts: Part[] = [
    { id: 'maxilla', arch: 'upper', kind: 'scan', geometry: tri(0, 0, 1, 1, 0, 2, 0, 1, 3) },
    { id: 'mandible', arch: 'lower', kind: 'scan', geometry: tri(-5, -5, 0, 5, -5, 0, 0, 5, 0) },
    { id: 'support', arch: 'lower', kind: 'base', geometry: new BoxGeometry(3, 3, 3) },
  ]
  const unregistered = new Analyzer(parts, false)
  assert.deepEqual(await unregistered.analyze({}, true), { contacts: [] })
  unregistered.dispose()
  const analyzer = new Analyzer(parts, true)
  const initial = await analyzer.analyze({}, true)
  assert.deepEqual(initial.contacts, [
    {
      a: 'maxilla',
      b: 'mandible',
      kind: 'interarch',
      distance: 1,
      intersects: false,
      point: [0, 0, 0.5],
    },
  ])
  assert.deepEqual(initial.distances?.maxilla, new Float32Array([1, 2, 3]))
  assert.equal(initial.distances?.mandible.length, 3)
  assert.ok(!initial.distances?.support)
  const move = (z: number) => ({ mandible: new Matrix4().makeTranslation(0, 0, z) })
  const crossing = await analyzer.analyze(move(1.5), true)
  assert.ok(crossing.contacts[0].intersects)
  assert.deepEqual(crossing.distances?.maxilla, new Float32Array([-0.5, 0.5, 1.5]))
  assert.deepEqual(await analyzer.analyze(move(-2), false), { contacts: [] })
  const far = await analyzer.analyze(move(-2), true)
  assert.deepEqual(far.distances?.maxilla, new Float32Array([3, 4, 5]))
  analyzer.dispose()
})

test('heat queries choose the nearest opposing face, not just one tooth per mesh', async () => {
  const analyzer = new Analyzer(
    [
      tooth('11', tri(0, 0, 0, 10, 0, 0, 0, 1, 0)),
      tooth('41', tri(-2, -2, -1, 2, -2, -1, 0, 3, -1)),
      tooth('31', tri(8, -2, -2, 12, -2, -2, 10, 3, -2)),
    ],
    true,
  )
  const result = await analyzer.analyze({}, true)
  assert.deepEqual(result.distances?.['11'], new Float32Array([1, 2, 1]))
  assert.equal(result.contacts.filter(c => c.kind === 'interarch').length, 2)
  analyzer.dispose()
})

test('collapsed import faces are not contact targets; all original vertex slots retain heat values', async () => {
  const positions = new InterleavedBuffer(
    new Float32Array([42, 0, 0, 0, 42, -3, -3, 1, 42, 3, -3, 1, 42, 0, 4, 1]),
    4,
  )
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new InterleavedBufferAttribute(positions, 3, 1))
  mesh.setIndex([0, 0, 0, 1, 2, 3])
  const analyzer = new Analyzer(
    [tooth('11', mesh), tooth('41', tri(-10, -10, 0, 10, -10, 0, 0, 10, 0))],
    true,
  )
  const result = await analyzer.analyze({}, true)
  close(result.contacts[0].distance, 1)
  assert.deepEqual(result.distances?.['11'], new Float32Array([0, 1, 1, 1]))
  assert.deepEqual(Array.from(mesh.index!.array), [0, 0, 0, 1, 2, 3])
  analyzer.dispose()
})
