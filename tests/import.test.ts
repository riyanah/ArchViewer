import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial } from 'three'
import { decode, unpack } from '../src/import/decode'
import { makeRow } from '../src/import/load'
import { GINGIVA, Labels, SCAN, inspect, makeParts, teeth, validate } from '../src/import/surface'

const ply = `ply
format ascii 1.0
element vertex 4
property float x
property float y
property float z
property uchar red
property uchar green
property uchar blue
element face 2
property list uchar int vertex_indices
end_header
7 2 -3 255 0 0
8 2 -3 0 255 0
8 3 -3 0 0 255
7 3 -3 255 255 255
3 0 1 2
3 0 2 3
`
const stl = `solid Tooth_21
facet normal 0 0 1
outer loop
vertex 7 2 -3
vertex 8 2 -3
vertex 8 3 -3
endloop
endfacet
endsolid Tooth_21
`
const obj = `mtllib folder/scan.mtl
o lower
v 7 2 -3
v 8 2 -3
v 8 3 -3
v 7 3 -3
vt 0 0
vt 1 0
vt 1 1
vt 0 1
usemtl front
f 1/1 2/2 3/3
usemtl back
f 1/1 3/3 4/4
`

test('multi-mesh batch retains original dimensions, colors, winding and exact source positions', async () => {
  const files = [new File([ply], 'lower.PLY'), new File([stl,stl.replaceAll('21','22')], 'arch.stl')]
  const {meshes, errors} = await decode({files, scale:1, repair:false})
  assert.deepEqual(errors, [])
  assert.equal(meshes.length, 3)
  const rows = await Promise.all(meshes.map(p => makeRow(structuredClone(p), files)))
  assert.equal(rows[0].arch, 'lower')
  assert.equal(rows[0].dimensions, '1.00 × 1.00 × 0.00 mm')
  assert.equal(rows[0].surface.boundary, 4)
  assert.equal(rows[0].geometry.getAttribute('color').getX(0), 1)
  assert.ok(rows[0].material instanceof MeshStandardMaterial && rows[0].material.vertexColors)
  assert.deepEqual([...rows[0].geometry.index!.array], [0,1,2,0,2,3])
  assert.deepEqual([...rows[1].geometry.getAttribute('position').array], [7,2,-3,8,2,-3,8,3,-3])
  assert.deepEqual(makeParts(rows).map(p => p.id), ['lower-scan-1','21','22'])
})

test('binary STL and explicit conversion to mm; errors do not replace failed scans', async () => {
  const data = new ArrayBuffer(134)
  new DataView(data).setUint32(80,1,true)
  new Float32Array(data,84,12).set([0,0,1,7,2,-3,8,2,-3,8,3,-3])
  const files = [new File([data],'11.STL'), new File([data.slice(0,-1)],'broken.stl'),
    new File([ply.replace('element face 2','element face 0')], 'points.ply')]
  const {meshes,errors} = await decode({files,scale:10,repair:false})
  assert.equal(errors.length,2)
  assert.equal(meshes.length,1)
  assert.equal(unpack(meshes[0]).getAttribute('position').getX(0),70)
})

test('binary PLY quads are triangulated; malformed mixed polygons fail as a whole', async () => {
  const header = `ply
format binary_little_endian 1.0
element vertex 4
property float x
property float y
property float z
element face 1
property list uchar int vertex_indices
end_header
`
  const files = [new File([header, new Float32Array([0,0,0, 1,0,0, 1,1,0, 0,1,0]),
    Uint8Array.of(4), Int32Array.of(0,1,2,3)],'quad.ply'),
    new File([ply.replace('3 0 1 2\n3 0 2 3','4 0 1 2 3\n5 0 1 2 3 0')],'bad.ply')]
  const {meshes,errors} = await decode({files,scale:1,repair:false})
  assert.equal(meshes.length,1)
  assert.equal(meshes[0].index?.length,6)
  assert.equal(meshes[0].surface.boundary,4)
  assert.match(errors[0],/triangles and quads/)
})

test('OBJ material groups, UVs, local lookup only and per-face label extraction', async () => {
  const files = [new File([obj], 'arch.obj'), new File([
    'newmtl front\nKd 1 0 0\nmap_Kd https://example.invalid/a.png\nnewmtl back\nKd 0 1 0\n'
  ],'SCAN.MTL')]
  const {meshes,errors} = await decode({files,scale:1,repair:false})
  assert.deepEqual(errors, [])
  const row = await makeRow(meshes[0],files)
  assert.match(row.warnings.join(','),/a\.png/)
  assert.ok(Array.isArray(row.material) && row.material[0] instanceof MeshStandardMaterial)
  assert.equal(row.material[0].color.getHex(), 0xff0000)
  const labels = new Labels(row.surface)
  labels.paint(0,31,{radius:0})
  labels.paint(1,GINGIVA,{radius:0})
  const parts = makeParts([{...row,labels}])
  assert.deepEqual(parts.map(p=>p.kind), ['tooth','gingiva'])
  assert.deepEqual(parts[1].geometry.groups, [{start:0,count:3,materialIndex:1}])
  assert.deepEqual([...parts[1].geometry.getAttribute('uv').array], [0,0,1,1,0,1])
  assert.deepEqual(parts.flatMap(p => [...p.geometry.getAttribute('position').array]), [...row.geometry.getAttribute('position').array])
})

test('brush and bend-limited fill respect connected edges, old labels and stroke undo', () => {
  const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([
    0,0,0, 1,0,0, 1,1,0,
    0,0,0, 1,1,0, 0,1,0,
    0,0,0, 0,1,0, 0,1,1,
    0,0,.01, 1,0,.01, 1,1,.01,
  ],3))
  const labels = new Labels(inspect(g))
  labels.paint(0,11,{angle:20})
  labels.commit()
  assert.deepEqual([...labels.values],[11,11,0,0])
  labels.paint(2,GINGIVA,{angle:90})
  labels.commit()
  assert.deepEqual([...labels.values],[11,11,1,0])
  labels.paint(0,12,{radius:5})
  labels.paint(1,0,{radius:0})
  labels.commit()
  assert.deepEqual([...labels.values],[12,0,12,0])
  labels.undo()
  assert.deepEqual([...labels.values],[11,11,1,0])
  labels.redo()
  assert.deepEqual([...labels.values],[12,0,12,0])
  labels.clear()
  assert.equal(labels.counts.get(SCAN),4)
  labels.undo()
  assert.deepEqual([...labels.values],[12,0,12,0])
})

test('index compaction preserves shared boundary coordinates and attributes, with no gap', async () => {
  const {meshes} = await decode({files:[new File([ply],'upper.ply')],scale:1,repair:false})
  const g = unpack(meshes[0])
  const labels = new Labels(meshes[0].surface)
  labels.paint(0,18,{radius:0})
  const [crown,rest] = makeParts([{geometry:g,arch:'upper',labels,label:SCAN}])
  assert.equal(crown.id,'18')
  assert.equal(rest.kind,'scan')
  assert.deepEqual([...rest.geometry.index!.array],[0,1,2])
  assert.deepEqual([...rest.geometry.getAttribute('position').array],[7,2,-3,8,3,-3,7,3,-3])
  assert.deepEqual([...rest.geometry.getAttribute('color').array],[1,0,0,0,0,1,1,1,1])
  assert.deepEqual([...g.index!.array],[0,1,2,0,2,3])
  assert.deepEqual(teeth('lower'), [48,47,46,45,44,43,42,41,31,32,33,34,35,36,37,38])
  assert.throws(()=>makeParts([{geometry:g,arch:'upper',label:31}]),/arch/)
  assert.throws(()=>makeParts([{geometry:g,arch:'upper',label:18},{geometry:g,arch:'upper',label:0,labels}]),/more than once/)
})

test('validation reports nonmanifold edges, rejects corrupt buffers and repairs only by opt-in', () => {
  const g = new BufferGeometry().setAttribute('position',new Float32BufferAttribute([
    0,0,0, 1,0,0, 0,1,0, 0,-1,0, 0,0,1,
  ],3)).setIndex([0,1,2,1,0,3,1,0,4,0,0,1])
  const before = validate(g,false)
  assert.equal(before.surface.nonManifold,1)
  assert.equal(before.surface.degenerate,1)
  assert.ok(before.surface.neighbors.every(i=>i===-1))
  assert.equal(before.geometry.index!.count,12)
  const after = validate(g,true)
  assert.equal(after.removed,1)
  assert.equal(after.geometry.index!.count,9)
  assert.equal(g.index!.count,12)
  g.index!.setX(2,10)
  assert.throws(()=>inspect(g),/invalid vertex/)
  g.getAttribute('position').setX(0,NaN)
  assert.throws(()=>inspect(g),/position/)
})
