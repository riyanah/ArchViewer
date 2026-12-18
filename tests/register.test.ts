import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import { orientToFrame, registerBite } from '../src/import/register'
import { inspect } from '../src/import/surface'

function shell(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  // Open arch-like shell (occlusal + walls, no base) so mean normals favor +Y.
  const positions = [
    x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1,
    x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1,
  ]
  const indices = [
    4, 6, 5, 4, 7, 6, // occlusal (+Y)
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
    3, 7, 4, 3, 4, 0,
  ]
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

test('orientToFrame maps thin axis to Y and opens the arch toward +Z', () => {
  // Deliberately tilted: thickness along world X, long U opening toward -Y.
  const g = shell(-20, 0, -8, 20, 1.2, 8)
  g.applyMatrix4(new Matrix4().makeRotationZ(Math.PI / 2))
  g.applyMatrix4(new Matrix4().makeTranslation(40, -12, 7))
  orientToFrame(g, 'lower')
  g.computeBoundingBox()
  const size = g.boundingBox!.getSize(new Vector3())
  assert.ok(size.y < size.x && size.y < size.z, `Y should be thinnest, got ${size.toArray()}`)
  const surface = inspect(g)
  let ny = 0
  for (let i = 0; i < surface.normals.length; i += 3) ny += surface.normals[i + 1]
  ny /= surface.normals.length / 3
  assert.ok(ny > 0, 'lower arch mean normal should point +Y')
  // Opening toward +Z: more mass with z > 0 relative to centroid after orient, or extent forward.
  const pos = g.getAttribute('position')
  let moment = 0, cx = 0, cz = 0
  for (let i = 0; i < pos.count; i++) { cx += pos.getX(i); cz += pos.getZ(i) }
  cx /= pos.count; cz /= pos.count
  for (let i = 0; i < pos.count; i++) moment += (pos.getZ(i) - cz) / (1 + (pos.getX(i) - cx) ** 2)
  assert.ok(moment >= 0, 'arch opening should face +Z')
})

test('registerBite seats lower beneath upper with a small gap and matching midlines', () => {
  const upper = shell(-15, 2, -10, 15, 4, 12)
  const lower = shell(-12, -20, -8, 18, -18, 14)
  // Offset intentionally
  lower.applyMatrix4(new Matrix4().makeTranslation(5, 0, -3))
  const result = registerBite([upper], [lower])
  assert.ok(result.gap > 0 && result.gap < 1, `gap ${result.gap}`)
  upper.computeBoundingBox(); lower.computeBoundingBox()
  const uc = upper.boundingBox!.getCenter(new Vector3())
  const lc = lower.boundingBox!.getCenter(new Vector3())
  assert.ok(Math.abs(uc.x - lc.x) < 0.5)
  assert.ok(Math.abs(uc.z - lc.z) < 0.5)
  assert.ok(upper.boundingBox!.min.y > lower.boundingBox!.max.y)
  assert.match(result.note, /bite registration/i)
})

test('registerBite requires both arches', () => {
  assert.throws(() => registerBite([shell(0, 0, 0, 1, 1, 1)], []), /upper and lower/)
})
