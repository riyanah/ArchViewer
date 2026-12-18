import { useEffect, useRef, useState } from 'react'
import {
  AmbientLight, BufferAttribute, Color, DirectionalLight, DoubleSide, Mesh, MeshStandardMaterial,
  MOUSE, OrthographicCamera, Raycaster, Scene, Vector2, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { MeshBVH } from 'three-mesh-bvh'
import { autoSegment } from './autoSegment'
import { GINGIVA, SCAN, teeth, type Labels } from './surface'
import type { Row } from './load'

function tint(id: number) {
  return id === GINGIVA ? new Color('#ee778f') : new Color().setHSL((id * 0.618) % 1, 0.78, 0.53)
}
function title(id: number) {
  return id === SCAN ? 'Unassigned' : id === GINGIVA ? 'Gingiva' : `FDI ${id}`
}
type Settings = { mode: 'Orbit' | 'Brush' | 'Fill'; radius: number; angle: number; target: number }

function mount(canvas: HTMLCanvasElement, row: Row, labels: Labels, settings: () => Settings, update: () => void) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
  const scene = new Scene()
  // Each display corner has a separate tint. Source buffers and material groups stay untouched.
  const g = row.geometry.index ? row.geometry.toNonIndexed() : row.geometry.clone()
  const tree = new MeshBVH(g, { indirect: true })
  const original = g.getAttribute('color')
  const colors = new BufferAttribute(new Float32Array(labels.values.length * 9), 3)
  g.setAttribute('color', colors)
  const palette = new Map([GINGIVA, ...teeth(row.arch)].map(id => [id, tint(id)]))
  const grey = new Color('#d7e2e5'), white = new Color('#ffffff')
  const base = row.material ? white : grey
  const materials = [row.material].flat().map(m => {
    const material = m instanceof MeshStandardMaterial ? m.clone() : new MeshStandardMaterial()
    material.vertexColors = true
    material.side = DoubleSide
    return material
  })
  scene.add(new Mesh(g, materials.length === 1 ? materials[0] : materials))
  g.computeBoundingSphere()
  const { center, radius } = g.boundingSphere!
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01 * radius, 10 * radius)
  camera.position.copy(center)
  const { min, max } = row.geometry.boundingBox!
  if (max.y - min.y < max.z - min.z) {
    camera.position.y += radius * (row.arch === 'upper' ? -3 : 3)
    camera.up.set(0, 0, row.arch === 'upper' ? 1 : -1)
  } else camera.position.z += radius * 3
  const light = new DirectionalLight(0xffffff, 2)
  light.position.set(0.4, 1, 2)
  camera.add(light, light.target)
  scene.add(camera, new AmbientLight(0xffffff, 1.5))
  const controls = new OrbitControls(camera, canvas)
  controls.target.copy(center)
  controls.mouseButtons.RIGHT = MOUSE.ROTATE
  controls.mouseButtons.MIDDLE = MOUSE.PAN
  controls.update()
  controls.saveState()
  let pending = 0
  function draw() {
    if (!pending) pending = requestAnimationFrame(() => { pending = 0; renderer.render(scene, camera) })
  }
  function colorFace(f: number) {
    const paint = palette.get(labels.values[f])
    for (let j = 3 * f; j < 3 * f + 3; j++) {
      if (!paint && original) colors.setXYZ(j, original.getX(j), original.getY(j), original.getZ(j))
      else (paint ?? base).toArray(colors.array, j * 3)
    }
  }
  function refresh() {
    for (let i = 0; i < labels.values.length; i++) colorFace(i)
    colors.needsUpdate = true
    draw()
  }
  refresh()
  controls.addEventListener('change', draw)
  const observer = new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const scale = radius * 1.06 / Math.min(w, h)
    camera.left = -(camera.right = w * scale)
    camera.bottom = -(camera.top = h * scale)
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    draw()
  })
  observer.observe(canvas)
  const ray = new Raycaster()
  let active: number | undefined
  function paint(e: PointerEvent) {
    const {mode, target, radius, angle} = settings()
    const box = canvas.getBoundingClientRect()
    const uv = new Vector2((e.clientX - box.left) / box.width * 2 - 1, 1 - (e.clientY - box.top) / box.height * 2)
    camera.updateMatrixWorld()
    ray.setFromCamera(uv, camera)
    const face = tree.raycastFirst(ray.ray, DoubleSide)?.faceIndex
    if (face == null) return
    const changed = labels.paint(face, target, mode === 'Brush' ? { radius } : { angle })
    if (!changed.length) return
    changed.forEach(colorFace)
    colors.needsUpdate = true
    draw()
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || settings().mode === 'Orbit') return
    e.stopImmediatePropagation()
    canvas.setPointerCapture(e.pointerId)
    active = e.pointerId
    paint(e)
  }
  function move(e: PointerEvent) {
    if (e.pointerId === active && settings().mode === 'Brush') paint(e)
  }
  function finish(e: PointerEvent) {
    if (e.pointerId !== active) return
    active = undefined
    labels.commit()
    update()
  }
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('lostpointercapture', finish)
  return {
    reset: () => controls.reset(), refresh,
    dispose() {
      labels.commit()
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('lostpointercapture', finish)
      observer.disconnect()
      cancelAnimationFrame(pending)
      controls.dispose()
      g.dispose()
      materials.forEach(m => m.dispose())
      renderer.dispose()
    },
  }
}

export default function Preview({row, done}: {row: Row; done: () => void}) {
  const labels = row.labels!
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef<ReturnType<typeof mount> | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [, update] = useState(0)
  const [settings, change] = useState<Settings>({mode:'Orbit', radius:1, angle:12, target:teeth(row.arch)[7]})
  const current = useRef(settings)
  useEffect(() => { current.current = settings }, [settings])
  useEffect(() => {
    try {
      view.current = mount(canvas.current!, row, labels, () => current.current, () => update(n => n+1))
      return () => view.current?.dispose()
    } catch {
      setError('3D preview unavailable. Check WebGL support or available memory.')
    }
  }, [row, labels])
  function edit(action:'undo'|'redo'|'clear') {
    labels[action]()
    view.current?.refresh()
    update(n => n+1)
    if (action === 'clear') setNote('')
  }
  function runAuto() {
    setBusy(true)
    setError('')
    requestAnimationFrame(() => {
      try {
        const result = autoSegment(labels, row.arch)
        setNote(result.note)
        view.current?.refresh()
        update(n => n + 1)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Auto-segmentation failed.')
      } finally {
        setBusy(false)
      }
    })
  }
  const {mode, target, angle, radius} = settings
  return <>
    <div className="si-editor">
      <div className="si-viewport">
        <canvas ref={canvas} aria-label="Scan preview" style={{cursor:mode === 'Orbit' ? 'grab' : 'crosshair'}}/>
        {error && <p role="alert">{error}</p>}
        <button onClick={() => view.current?.reset()}>Fit view</button>
      </div>
      <aside>
        <div className="si-tools">{(['Orbit','Brush','Fill'] as const).map(m =>
          <button key={m} aria-pressed={m===mode} onClick={() => change({...settings,mode:m})}>{m}</button>
        )}</div>
        <label>Paint as
          <select value={target} onChange={e => change({...settings,target:+e.target.value,mode:mode==='Orbit'?'Brush':mode})}>
            <option value={SCAN}>Erase to scan</option><option value={GINGIVA}>Gingiva</option>
            {teeth(row.arch).map(id => <option key={id} value={id}>Tooth · FDI {id}</option>)}
          </select>
        </label>
        {mode==='Brush' && <label>Brush radius · {radius ? `${radius} mm` : 'Single face'}
          <input type="range" min="0" max="8" step=".1" value={radius} onChange={e => change({...settings,radius:+e.target.value})}/>
        </label>}
        {mode==='Fill' && <label>Maximum bend · {angle}°
          <input type="range" min="0" max="90" value={angle} onChange={e => change({...settings,angle:+e.target.value})}/>
        </label>}
        <p>{mode==='Fill' ? 'Click to grow over adjoining faces of the same label. Smaller angles stop sooner.' :
          mode==='Brush' ? 'Drag to paint or correct labels. Set radius to zero for single faces.' : 'Drag to inspect. Choose Brush or Fill to label faces.'}</p>
        <div className="si-tools">
          <button disabled={!labels.canUndo} onClick={() => edit('undo')}>Undo</button>
          <button disabled={!labels.canRedo} onClick={() => edit('redo')}>Redo</button>
          <button disabled={labels.counts.get(SCAN) === labels.values.length} onClick={() => edit('clear')}>Clear</button>
        </div>
        <button className="si-auto" disabled={busy} onClick={runAuto}>{busy ? 'Auto-segmenting…' : 'Auto-segment crowns'}</button>
        <p>Estimates crowns from tip seeds and gingival creases in the ArchViewer frame. Correct contacts manually afterward.</p>
        {note && <p className="si-note">{note}</p>}
        <strong>Faces by label</strong>
        <div className="si-counts">
          {Array.from(labels.counts, ([id,count]) => <button key={id} aria-pressed={id===target}
            onClick={() => change({...settings,target:id,mode:mode==='Orbit'?'Brush':mode})}>
            <span style={{background:id ? `#${tint(id).getHexString()}` : '#bcc7cd'}}/>{title(id)}<small>{count.toLocaleString()}</small>
          </button>)}
        </div>
        <p>Unassigned faces stay in the scan.</p>
      </aside>
    </div>
    <footer><small>Right drag to rotate · Middle drag to pan · Scroll to zoom</small>
      <button className="si-primary" onClick={done}>Done labeling</button>
    </footer>
  </>
}
