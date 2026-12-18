import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BufferGeometry, Float32BufferAttribute, Matrix4, PlaneGeometry, Vector3 } from 'three'
import { Tissue } from '../src/tissue'
import type { Arch, Part } from '../src/types'

function mesh(points: number[], indices?: number[]) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  if (indices) geometry.setIndex(indices)
  return geometry
}

function gum(geometry: BufferGeometry, arch: Arch = 'upper'): Part {
  return { id: 'gum', arch, kind: 'gingiva', geometry }
}

function crown(x = 0, id = '11', arch: Arch = 'upper'): Part {
  // Broad asymmetric triangle: the contact patch is nowhere near a corner
  // or the center, so vertex- or centroid-based bindings would miss it.
  const geometry = mesh([x, -12, -12, x, 50, -12, x, -12, 28])
  return { id, arch, kind: 'tooth', geometry }
}

function strip() {
  return mesh([0, 0, 0, 3, 0, 0, 3, 1, 0, 8, 0, 0], [0, 1, 2, 2, 1, 3])
}

const lift = (z: number) => new Matrix4().makeTranslation(0, 0, z)
const positions = (geometry: BufferGeometry) => geometry.getAttribute('position')

test('crown faces constrain contact, soft tissue follows continuously and distant points stay pinned', () => {
  const geometry = strip()
  const tooth = crown()
  const tissue = new Tissue(gum(geometry), [tooth])
  assert.notEqual(tissue.geometry, geometry)
  assert.notEqual(positions(tissue.geometry).array, positions(geometry).array)
  const p = positions(tissue.geometry)
  tissue.update({ '11': lift(2) })
  assert.equal(p.getZ(0), 2)
  assert.ok(p.getZ(1) > 0 && p.getZ(1) < 2)
  assert.equal(p.getZ(3), 0)
  assert.equal(tissue.geometry.boundingBox?.max.z, 2)
  assert.ok(tissue.geometry.boundingSphere?.containsPoint(new Vector3(0, 0, 2)))
  const reference = tissue.geometry.clone()
  reference.computeVertexNormals()
  assert.deepEqual(tissue.geometry.getAttribute('normal').array, reference.getAttribute('normal').array)
  const full = p.getZ(1)
  tissue.update({ '11': lift(1) })
  assert.equal(p.getZ(1), full / 2)
  assert.deepEqual(positions(geometry).array, positions(strip()).array)
  assert.equal(tooth.geometry.index, null)
  assert.equal(tooth.geometry.boundingBox, null)
  let released = false
  geometry.addEventListener('dispose', () => assert.fail('disposed caller geometry'))
  tissue.geometry.addEventListener('dispose', () => { released = true })
  tissue.dispose()
  assert.ok(released)
})

test('same-stage updates are skipped but in-place matrix changes are observed', () => {
  const tissue = new Tissue(gum(strip()), [crown()])
  const stage = { '11': lift(1) }
  const p = positions(tissue.geometry)
  tissue.update(stage)
  const version = 'version' in p ? p.version : p.data.version
  tissue.update({ '11': stage['11'].clone() })
  assert.equal('version' in p ? p.version : p.data.version, version)
  stage['11'].makeTranslation(0, 0, 2)
  tissue.update(stage)
  assert.equal(p.getZ(0), 2)
})

test('scrubbing is deterministic and both missing and identity matrices restore the reference pose', () => {
  const geometry = strip()
  geometry.computeVertexNormals()
  geometry.getAttribute('normal').setXYZ(0, 1, 0, 0)
  const tissue = new Tissue(gum(geometry), [crown()])
  const display = tissue.geometry
  const p = positions(display)
  const checkRest = () => {
    assert.deepEqual(p.array, positions(geometry).array)
    assert.deepEqual(display.getAttribute('normal').array, geometry.getAttribute('normal').array)
  }
  checkRest()
  const stage = { '11': lift(0.67) }
  tissue.update(stage)
  const expected = p.array.slice()
  for (let i = 0; i < 20; i++) {
    tissue.update({ '11': lift(-i) })
    tissue.update(stage)
    assert.deepEqual(p.array, expected)
  }
  tissue.update({})
  checkRest()
  tissue.update(stage)
  tissue.update({ '11': new Matrix4() })
  checkRest()
})

test('shared displacement crosses triangle-soup seams and matches indexed topology', () => {
  const indexed = strip()
  const soup = indexed.toNonIndexed()
  const a = new Tissue(gum(indexed), [crown()])
  const b = new Tissue(gum(soup), [crown()])
  for (const t of [a, b]) t.update({ '11': lift(1) })
  assert.equal(b.geometry.index, null)
  assert.deepEqual(positions(b.geometry).array, positions(a.geometry.toNonIndexed()).array)
  // Cutting away the pinned triangle changes the soft node despite identical
  // tooth distance. This distinguishes a graph solve from distance-only skinning.
  const cut = new Tissue(gum(mesh([0, 0, 0, 3, 0, 0, 3, 1, 0])), [crown()])
  cut.update({ '11': lift(1) })
  assert.ok(positions(cut.geometry).getZ(1) > positions(a.geometry).getZ(1))
})

test('contact uses the world transform, including rotation about an offset pivot', () => {
  const rest = mesh([0, 1, 0, 0, 2, 0, 0, 1, 1])
  const tissue = new Tissue(gum(rest), [crown()])
  const stage = new Matrix4().makeTranslation(0, 3, 0)
    .multiply(new Matrix4().makeRotationX(Math.PI / 2))
    .multiply(new Matrix4().makeTranslation(0, -3, 0))
  tissue.update({ '11': stage })
  for (let i = 0; i < 3; i++) {
    const expected = new Vector3().fromBufferAttribute(positions(rest), i).applyMatrix4(stage)
    const actual = new Vector3().fromBufferAttribute(positions(tissue.geometry), i)
    assert.ok(expected.distanceTo(actual) < 1e-6)
  }
})

test('stationary neighboring teeth retain their share and opposite arches have no influence', () => {
  const tissue = new Tissue(gum(strip()), [crown(-0.2), crown(0.2, '21'), crown(0, '31', 'lower')])
  tissue.update({ '11': lift(2), '31': lift(7) })
  assert.equal(positions(tissue.geometry).getZ(0), 1)
  tissue.update({ '11': lift(2), '21': lift(-2) })
  assert.equal(positions(tissue.geometry).getZ(0), 0)
})

test('base is pinned at the arch-specific extremum even beside a crown', () => {
  for (const arch of ['upper', 'lower'] as const) {
    const sign = arch === 'upper' ? 1 : -1
    const rest = mesh([0, 0, 0, 0, sign * 4, 0, 0, sign * 4, 1])
    const tissue = new Tissue(gum(rest, arch), [crown(0, '11', arch)])
    tissue.update({ '11': lift(1) })
    assert.deepEqual(Array.from(positions(tissue.geometry).array), [0, 0, 1, 0, sign * 4, 0, 0, sign * 4, 1])
  }
})

test('dense scan bindings work with indexed crowns without mutating their indices', () => {
  const rest = new PlaneGeometry(14, 2, 200, 100)
  const tooth = crown()
  tooth.geometry.setIndex([0, 1, 2])
  const tissue = new Tissue(gum(rest), [tooth])
  tissue.update({ '11': lift(1) })
  const p = positions(tissue.geometry)
  assert.equal(p.getZ(0), 0)
  assert.ok(p.getZ(100) > 0.95)
  assert.ok(p.array.every(Number.isFinite))
  assert.deepEqual(Array.from(tooth.geometry.index!.array), [0, 1, 2])
  tissue.update({})
  assert.deepEqual(p.array, positions(rest).array)
})
