import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, BufferGeometry } from 'three'
import { fillMeshHoles } from '../src/import/fillHoles'
import { inspect } from '../src/import/surface'

function openBox() {
  // Cube missing the +Z face → one square hole (4 boundary edges / 4 half-edges? actually 4 edges).
  const positions = [
    0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, // back z=0
    0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, // front ring z=1 (no face)
  ]
  const indices = [
    0, 2, 1, 0, 3, 2, // back
    0, 1, 5, 0, 5, 4, // bottom
    3, 7, 6, 3, 6, 2, // top
    0, 4, 7, 0, 7, 3, // left
    1, 2, 6, 1, 6, 5, // right
    // missing 4,5,6,7 front
  ]
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

test('fillMeshHoles closes a square boundary and reduces open edges', () => {
  const g = openBox()
  const before = inspect(g).boundary
  assert.ok(before >= 4)
  const result = fillMeshHoles(g)
  assert.equal(result.faces, 2)
  assert.equal(result.loops, 1)
  assert.equal(inspect(g).boundary, 0)
  assert.ok(result.boundaryAfter < result.boundaryBefore)
})

test('fillMeshHoles skips oversized loops', () => {
  const g = openBox()
  const result = fillMeshHoles(g, { maxEdges: 3 })
  assert.equal(result.faces, 0)
  assert.equal(result.skipped, 1)
  assert.ok(inspect(g).boundary >= 4)
})
