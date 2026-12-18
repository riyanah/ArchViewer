import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FilePlus2, LockKeyhole, X } from 'lucide-react'
import { Vector3 } from 'three'
import type { Arch, Part } from '../types'
import type { Result } from './decode'
import { makeRow, release, type Row } from './load'
import { autoSegment } from './autoSegment'
import { orientToFrame, registerBite } from './register'
import { assignmentError, GINGIVA, Labels, inspect, makeParts, SCAN, teeth } from './surface'
import Preview from './Preview'
import './dialog.css'

function rebind(row: Row) {
  const values = row.labels?.values.slice()
  row.surface = inspect(row.geometry)
  row.geometry.computeBoundingBox()
  row.dimensions = row.geometry.boundingBox!.getSize(new Vector3()).toArray().map(n => n.toFixed(2)).join(' × ') + ' mm'
  if (values && values.length === row.surface.neighbors.length / 3) {
    row.labels = new Labels(row.surface)
    row.labels.applyAll(values)
  } else {
    row.labels = undefined
  }
}

interface Props {
  onClose: () => void
  onLoad: (parts: Part[], registered: boolean) => void
}

function info({surface, dimensions, removed, filled, warnings}: Row) {
  return [
    `${(surface.normals.length/3).toLocaleString()} faces`, dimensions,
    surface.boundary ? `${surface.boundary.toLocaleString()} open edges` : 'Closed edges',
    surface.nonManifold && `${surface.nonManifold} non-manifold edges`,
    surface.degenerate && `${surface.degenerate} zero-area faces`,
    removed && `${removed} zero-area faces removed`,
    filled && `${filled} hole triangles filled`,
    ...warnings,
  ].filter(Boolean).join(' · ')
}

export default function Dialog({onClose, onLoad}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const worker = useRef<Worker | null>(null)
  const owned = useRef(new Set<Row>())
  const [rows, setRows] = useState<Row[]>([])
  const [editing, setEditing] = useState<Row>()
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [scale, setScale] = useState(1)
  const [repair, setRepair] = useState(false)
  const [fillHoles, setFillHoles] = useState(false)
  const [registered, setRegistered] = useState(false)
  const [autoOrient, setAutoOrient] = useState(true)
  const [estimateBite, setEstimateBite] = useState(false)
  const error = assignmentError(rows)
  useEffect(() => {
    const modal = dialog.current!
    const resources = owned.current
    modal.showModal()
    return () => {
      modal.close()
      worker.current?.terminate()
      worker.current = null
      resources.forEach(release)
      resources.clear()
    }
  }, [])
  function add(files: File[]) {
    if (!files.length || busy || editing) return
    setBusy(true)
    setErrors([])
    function fail() {
      worker.current?.terminate()
      worker.current = null
      setErrors(['Could not process files. Check format and available memory.'])
      setBusy(false)
    }
    try {
      const job = new Worker(new URL('./worker.ts', import.meta.url), {type:'module'})
      worker.current = job
      job.onerror = fail
      job.onmessage = async ({data}: MessageEvent<Result>) => {
        job.terminate()
        const loaded: Row[] = []
        try {
          for (const packet of data.meshes) {
            const row = await makeRow(packet, files)
            if (worker.current !== job) { release(row); return }
            owned.current.add(row)
            loaded.push(row)
          }
          if (worker.current !== job) return
          setRows(current => current.concat(loaded))
          setErrors(data.errors)
          worker.current = null
          setBusy(false)
        } catch { fail() }
      }
      job.postMessage({files, scale, repair, fillHoles})
    } catch { fail() }
  }
  function remove(row: Row) {
    owned.current.delete(row)
    release(row)
    setRows(rows.filter(r => r !== row))
  }
  function load() {
    try {
      if (autoOrient) {
        for (const row of rows) {
          orientToFrame(row.geometry, row.arch)
          rebind(row)
        }
      }
      let biteRegistered = registered
      if (estimateBite) {
        if (!autoOrient) throw new Error('Estimate bite requires auto-orient into the ArchViewer frame.')
        const upper = rows.filter(r => r.arch === 'upper').map(r => r.geometry)
        const lower = rows.filter(r => r.arch === 'lower').map(r => r.geometry)
        registerBite(upper, lower)
        for (const row of rows) rebind(row)
        biteRegistered = true
      }
      const parts = makeParts(rows)
      onLoad(parts, biteRegistered)
      owned.current.clear()
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Unable to load scans.'])
      setRows([...rows])
    }
  }
  function auto(row: Row) {
    try {
      row.labels ??= new Labels(row.surface)
      autoSegment(row.labels, row.arch)
      setRows([...rows])
      setErrors([])
      setEditing(row)
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Auto-segmentation failed.'])
    }
  }
  return createPortal(<dialog className="si-dialog" ref={dialog} aria-labelledby="si-title"
    onKeyDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); editing ? setEditing(undefined) : onClose() }}
    onDragOver={e => e.preventDefault()} onDrop={e => {e.preventDefault(); add(Array.from(e.dataTransfer.files))}}>
    <header>
      <h2 id="si-title">{editing ? `Label surface · ${editing.name}` : 'Import scans'}</h2>
      <small><LockKeyhole size={13}/>Local only</small>
      <button aria-label={editing?'Back to scans':'Close import'} className="si-icon" onClick={() => editing ? setEditing(undefined) : onClose()}><X size={17}/></button>
    </header>
    {editing ? <Preview row={editing} done={() => setEditing(undefined)}/> : <>
      <section className="si-body">
        <div className="si-options">
          <label>Source units
            <select value={scale} onChange={e => setScale(+e.target.value)} disabled={busy}>
              <option value="1">Millimeters</option><option value="10">Centimeters</option>
              <option value="1000">Meters</option><option value="25.4">Inches</option>
            </select>
          </label>
          <label><input type="checkbox" checked={repair} disabled={busy} onChange={e=>setRepair(e.target.checked)}/>Repair zero-area faces</label>
          <label><input type="checkbox" checked={fillHoles} disabled={busy} onChange={e=>setFillHoles(e.target.checked)}/>Fill boundary holes</label>
          <small>Applies to new files · hole fill skips loops over 256 edges</small>
        </div>
        <input hidden type="file" multiple ref={input} accept=".stl,.ply,.obj,.mtl,.jpg,.jpeg,.png,.webp"
          onChange={e => {add(Array.from(e.target.files ?? [])); e.target.value = ''}}/>
        <button className={`si-drop ${rows.length ? 'si-compact' : ''}`} disabled={busy} onClick={() => input.current?.click()}>
          <FilePlus2 size={rows.length ? 18 : 28} strokeWidth={1.6}/>
          <strong>{busy ? 'Reading and validating…' : 'Choose files or drop here'}</strong>
          <small>STL, PLY or OBJ · Include MTL and texture images together</small>
        </button>
        {errors.map((msg,i) => <p role="alert" key={i}>{msg}</p>)}
        {rows.length > 0 && <>
          <p>Check dimensions and assignments. Segment whole scans to define movable teeth.</p>
          <div className="si-list">
            {rows.map((row,i) => {
              const segmented = row.labels && row.labels.counts.get(SCAN) !== row.labels.values.length
              return <div className="si-row" key={row.geometry.uuid}>
                <div><strong>{row.name}</strong><small>{info(row)}</small></div>
                <select aria-label={`Arch for ${row.name}`} value={row.arch} disabled={!!segmented} onChange={e => {
                  row.arch = e.target.value as Arch
                  if (row.label > GINGIVA) row.label = SCAN
                  row.labels = undefined
                  setRows([...rows])
                }}>
                  <option value="upper">Upper</option><option value="lower">Lower</option>
                </select>
                <select aria-label={`Assignment for ${row.name}`} disabled={!!segmented} value={row.label}
                  onChange={e => { row.label = +e.target.value; setRows([...rows]) }}>
                  <option value={SCAN}>{segmented ? 'Segmented' : 'Whole scan'}</option>
                  <option value={GINGIVA}>Gingiva</option>
                  <optgroup label="Tooth">{teeth(row.arch).map(id=><option key={id} value={id}>Tooth · FDI {id}</option>)}</optgroup>
                </select>
                {row.label === SCAN ? <>
                  <button title="Geometric crown detection in the ArchViewer frame" disabled={busy} onClick={() => auto(row)}>Auto</button>
                  <button title="Clear labels in the editor to change arch or assignment" disabled={busy} onClick={() => {
                  row.labels ??= new Labels(row.surface)
                  setEditing(row)
                }}>{segmented ? 'Edit labels' : 'Manual'}</button>
                </> : <span/>}
                <button className="si-icon" aria-label={`Remove file ${i+1}`} onClick={() => remove(row)}><X size={15}/></button>
              </div>
            })}
          </div>
        </>}
        {error && <p role="alert">{error}</p>}
        <p>Target frame: +X patient left, +Y superior, +Z anterior. Auto-orient uses PCA; bite seating is geometric, not clinical.</p>
      </section>
      <footer>
        <div className="si-foot-opts">
          <label><input type="checkbox" checked={autoOrient} onChange={e=>{setAutoOrient(e.target.checked); if(!e.target.checked) setEstimateBite(false)}}/>Auto-orient to ArchViewer frame</label>
          <label><input type="checkbox" checked={estimateBite} disabled={!autoOrient} onChange={e=>setEstimateBite(e.target.checked)}/>Estimate bite registration</label>
          <label><input type="checkbox" checked={registered} disabled={estimateBite} onChange={e=>setRegistered(e.target.checked)}/>Arches already registered in bite</label>
        </div>
        <button onClick={onClose}>Cancel</button>
        <button className="si-primary" disabled={busy || !!error || !rows.length} onClick={load}>Import scans</button>
      </footer>
    </>}
  </dialog>, document.body)
}
