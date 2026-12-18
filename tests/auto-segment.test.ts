import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, BufferGeometry } from 'three'
import { autoSegment } from '../src/import/autoSegment'
import { GINGIVA, Labels, SCAN, inspect, makeParts } from '../src/import/surface'

/** Build a lower-arch slab with raised rectangular crowns at known X positions. */
function archMesh(crowns: { x: number; z: number; id?: string }[]) {
  const positions: number[] = []
  const indices: number[] = []
  function quad(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    // Two triangles on a horizontal face at y = y1 (or vertical side).
    const base = positions.length / 3
    if (y0 === y1) {
      positions.push(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1)
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    } else if (z0 === z1) {
      positions.push(x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0)
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    } else {
      positions.push(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0)
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
  }
  // Soft-tissue base
  for (let x = -20; x < 20; x += 2) for (let z = -12; z < 14; z += 2) {
    quad(x, 0, z, x + 2, 0, z + 2)
  }
  for (const { x, z } of crowns) {
    const s = 1.6
    // Crown box sitting on the base
    quad(x - s, 3.5, z - s, x + s, 3.5, z + s) // occlusal
    quad(x - s, 0, z - s, x + s, 0, z + s) // unused underside skipped - walls:
    quad(x - s, 0, z - s, x + s, 3.5, z - s)
    quad(x - s, 0, z + s, x + s, 3.5, z + s)
    quad(x - s, 0, z - s, x - s, 3.5, z + s)
    quad(x + s, 0, z - s, x + s, 3.5, z + s)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

test('auto-segment labels multiple lower crowns with FDI order and gingiva', () => {
  const geometry = archMesh([
    { x: -12, z: -6 },
    { x: -6, z: 4 },
    { x: -2, z: 8 },
    { x: 2, z: 8 },
    { x: 6, z: 4 },
    { x: 12, z: -6 },
  ])
  const surface = inspect(geometry)
  const labels = new Labels(surface)
  const result = autoSegment(labels, 'lower', { tipPercentile: 0.7, creaseStop: 0.55, growAngle: 50 })
  assert.ok(result.toothCount >= 4, `expected several teeth, got ${result.toothCount}`)
  assert.ok(result.gingivaFaces > 0)
  const toothIds = [...labels.counts.keys()].filter(id => id > GINGIVA).sort((a, b) => a - b)
  assert.ok(toothIds.every(id => id >= 31 && id <= 47))
  // Right-side IDs are 4x, left-side 3x
  assert.ok(toothIds.some(id => id >= 41))
  assert.ok(toothIds.some(id => id >= 31 && id < 40))
  const parts = makeParts([{ arch: 'lower', geometry, label: SCAN, labels }])
  assert.ok(parts.some(p => p.kind === 'tooth'))
  assert.ok(parts.some(p => p.kind === 'gingiva'))
  assert.match(result.note, /Assigned/)
})

test('auto-segment is undoable and refuses tiny meshes', () => {
  const geometry = archMesh([{ x: -4, z: 2 }, { x: 4, z: 2 }])
  const labels = new Labels(inspect(geometry))
  autoSegment(labels, 'lower', { tipPercentile: 0.65, creaseStop: 0.6, growAngle: 55 })
  assert.ok(labels.canUndo)
  labels.undo()
  assert.equal(labels.counts.get(SCAN), labels.values.length)
  const tiny = new BufferGeometry()
  tiny.setAttribute('position', new BufferAttribute(new Float32Array([0,0,0, 1,0,0, 0,1,0]), 3))
  tiny.setIndex([0,1,2])
  assert.throws(() => autoSegment(new Labels(inspect(tiny)), 'upper'), /too small/)
})
