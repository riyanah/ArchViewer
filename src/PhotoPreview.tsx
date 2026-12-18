import {useEffect, useMemo, useRef, useState, type CSSProperties} from 'react'
import {
  Camera, ChevronDown, Diamond, Images, Layers2, ListChecks, Maximize, Minus,
  MousePointer2, Pause, Play, Plus, RotateCcw, SlidersHorizontal, X,
} from 'lucide-react'
import {Brand} from './Brand'
import {Viewport} from './Viewport'
import {pose, toothName, type View} from './case'
import {useAnalysis} from './analysis/useAnalysis'
import {previewStages, stageGhosts} from './stages'
import type {DentalScene, RenderState} from './scene'
import type {Plan} from './types'
import type {PhotoComplete} from './intake/PhotoFlow'
import {guideCopy, guideOrder, type PhotoViewId} from './intake/views'
import {previewChange} from './intake/photoCase'
import './preview.css'

type Props = PhotoComplete & {
  plan: Plan
  initialView: View
  initialStage: number
  initialTooth?: string
  autoplay: boolean
  attachments: boolean
  ghost: boolean
  setGhost: (value: boolean) => void
  onNew: () => void
  onEditor: (stage: number, view: View, tooth?: string) => void
}
const tools = [['Photos', Images], ['Findings', ListChecks], ['IPR', Diamond]] as const
type Panel = typeof tools[number][0] | 'If you continued'
const cameras = [
  ['Front', 'Front'], ['Right', 'Right'], ['Left', 'Left'],
  ['Upper occlusal', 'Upper'], ['Lower occlusal', 'Lower'], ['Posterior', 'Back'],
] as const

export function PhotoPreview({data, photos, estimate, plan, initialStage, initialView, initialTooth,
  autoplay, attachments, ghost, setGhost, onNew, onEditor}: Props) {
  const last = plan.stages
  const [stage, setStage] = useState(initialTooth ? 0 : initialStage)
  const [run, setRun] = useState<{from: number} | null>(autoplay || initialTooth ? {from: stage} : null)
  const [preset, setPreset] = useState<{view: View}>({view: initialView})
  const [isolated, setIsolated] = useState(initialTooth)
  const [panel, setPanel] = useState<Panel>()
  const [photo, setPhoto] = useState<PhotoViewId>()
  const [error, setError] = useState('')
  const [pair, setPair] = useState('')
  const scene = useRef<DentalScene | null>(null)
  const start = useMemo(() => pose(data, plan, 0), [data, plan])
  const transforms = useMemo(() => pose(data, plan, stage, isolated), [data, plan, stage, isolated])
  const result = useAnalysis(data, transforms, false, !!run || !!isolated, setError)
  const change = plan.moves === data.plan.moves ? previewChange(estimate) : 'Showing your edited movements.'
  const playing = !!run
  const finished = stage === last
  const pins = panel === 'IPR' && !!result && !playing
  const state: RenderState = {
    plan, transforms, isolated, comparison: ghost ? stageGhosts(start, transforms, isolated) : undefined,
    visibility: {upper: preset.view !== 'Lower occlusal', lower: preset.view !== 'Upper occlusal'},
    mode: 'Fast preview', projection: false, gums: true, gap: 0, tool: 'Select', selected: [],
    result, pins, contacts: false, overlay: 'None', attachments, landmarks: [],
  }

  useEffect(() => {
    if (!run) return
    const {from} = run
    let frame: number
    const begin = performance.now()
    function tick() {
      const next = from + last * (performance.now() - begin) / (isolated ? 3200 : 5000)
      setStage(Math.min(last, next))
      if (next < last) frame = requestAnimationFrame(tick)
      else setRun(null)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [run, isolated, last])

  function jump(value: number) {
    setRun(null)
    setPair('')
    setStage(Math.max(0, Math.min(last, value)))
  }
  function play() {
    if (playing) return setRun(null)
    const from = finished ? 0 : stage
    setStage(from)
    setRun({from})
    setPanel(undefined)
  }
  function focus(id?: string) {
    setIsolated(id)
    if (id) {
      setPanel(undefined)
      setStage(0)
      setRun({from: 0})
    } else setRun(null)
  }
  function open(name: Panel) {
    setPhoto(undefined)
    setPair('')
    setPanel(panel === name ? undefined : name)
    if (name === 'IPR' || name === 'Photos') {
      setRun(null)
      if (name === 'IPR') setIsolated(undefined)
    }
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (panel === 'Photos' && photo) setPhoto(undefined)
        else if (panel) setPanel(undefined)
        else if (isolated) focus()
      }
      if (event.target instanceof HTMLInputElement) return
      if (event.key === 'ArrowLeft') jump(Math.ceil(stage) - 1)
      if (event.key === 'ArrowRight') jump(Math.floor(stage) + 1)
      if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault()
        play()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return <main className="workstation preview">
    <header className="topbar">
      <Brand/>
      <span className="divider"/>
      <strong>Aligner preview</strong>
      <span className="spacer"/>
      {tools.map(([name, Icon]) =>
        <button key={name} aria-label={name} aria-pressed={panel === name} onClick={() => open(name)}>
          <Icon/>{name}
        </button>)}
      <span className="divider"/>
      <button className="quick-switch" onClick={() => onEditor(stage, preset.view, isolated)}><SlidersHorizontal/>Full workstation</button>
      <button title="New photo case" aria-label="New photo case" onClick={onNew}><Camera/><span>New case</span></button>
    </header>
    <section className="viewport" aria-label="Tooth movement preview">
      <nav className="rail presets" aria-label="Camera views">
        {cameras.map(([view, label]) =>
          <button key={view} aria-pressed={preset.view === view} title={view} aria-label={view}
            onClick={() => {if (isolated) focus(); setPreset({view})}}>{label}</button>)}
      </nav>
      <Viewport preview data={data} preset={preset} state={state} scene={scene}
        universal={false} onPick={mark => focus(mark.id)} onEmpty={() => {if (isolated) focus()}}
        onPair={setPair}/>
      <div className="rail navigation">
        <button aria-label="Zoom in" onClick={() => scene.current?.zoom(1.2)}><Plus/></button>
        <button aria-label="Zoom out" onClick={() => scene.current?.zoom(1 / 1.2)}><Minus/></button>
        <button aria-label="Fit view" onClick={() => setPreset({...preset})}><Maximize/></button>
      </div>
      <div className="tooth-hint">
        {isolated ? <>
          <strong>{Number(isolated[0]) <= 2 ? 'Upper' : 'Lower'} {toothName(isolated).toLowerCase()}</strong>
          <button onClick={() => focus()}>Full arch <X/></button>
        </> : <><MousePointer2/>Select a tooth to replay its movement</>}
      </div>
      {panel && panel !== 'If you continued' && <aside className="preview-panel" aria-label={panel}>
        <header><strong>{panel}</strong><button aria-label="Close panel" onClick={() => setPanel(undefined)}><X/></button></header>
        {panel === 'Photos' && <>
          <div className="photo-case-strip">
            {guideOrder.map(id => <button key={id} title={guideCopy[id].title} aria-pressed={photo === id}
              onClick={() => setPhoto(id === photo ? undefined : id)}>
              <img src={photos[id]} alt={guideCopy[id].title}/>
            </button>)}
          </div>
          {photo && <img className="reference-photo" src={photos[photo]} alt={guideCopy[photo].title}/>}
        </>}
        {panel === 'Findings' && <>
          <p>The preview adjusts a reference model using photo contrast and shape. Lighting and framing can affect it.</p>
          <ul>{estimate.findings.map(text => <li key={text}>{text}</li>)}</ul>
        </>}
        {panel === 'IPR' && <>
          <p>IPR means creating space between teeth by removing a little enamel. Photos can’t tell you whether it’s needed.</p>
          <p role="status">{error || (!result ? 'Checking model contacts…' :
            pair ? 'Illustrative site between teeth ' + pair.replace(':', ' and ') + '.' :
            Object.keys(plan.ipr).length ? 'Diamonds show example sites on the model.' : 'No example sites in this preview.')}</p>
        </>}
      </aside>}
    </section>
    <section className="preview-dock" aria-label="Playback">
      <div className="preview-width">
        <div className="stage-summary">
          <strong>Stage {finished ? last : Math.floor(stage)} <span>/ {last}</span></strong>
          <span className="change">{change}</span>
          <button aria-pressed={ghost} onClick={() => setGhost(!ghost)}><Layers2/>Start outline</button>
        </div>
        <div className="row playback">
          <button className="primary" onClick={play}>
            {playing ? <><Pause/>Pause</> : finished ? <><RotateCcw/>Replay</> : <><Play/>Play</>}
          </button>
          <div className="track" style={{'--progress': stage / last * 100 + '%'} as CSSProperties}>
            <input aria-label="Treatment stage" type="range" min={0} max={last} step="any"
              value={stage} onChange={e => jump(+e.target.value)}
              aria-valuetext={finished ? 'Estimated finish' : 'Stage ' + Math.floor(stage)}
              onKeyDown={e => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault()
                  jump(e.key === 'ArrowRight' ? Math.floor(stage) + 1 : Math.ceil(stage) - 1)
                }
              }}/>
            <div>{previewStages(last).map(n =>
              <button key={n} data-stage={n} style={{left: n / last * 100 + '%'}} className={stage >= n ? 'past' : ''}
                onClick={() => jump(n)}>{n === 0 ? 'Start' : n === last ? 'Estimated finish' : 'Stage ' + n}</button>
            )}</div>
          </div>
        </div>
      </div>
    </section>
    <footer className="preview-footer">
      <div className="preview-width">
        <div className="row">
          <span>Estimated from photos · Non-metric · Not a clinical prescription</span>
          <button aria-expanded={panel === 'If you continued'} onClick={() => open('If you continued')}>
            If you continued <ChevronDown/>
          </button>
        </div>
        {panel === 'If you continued' && <Decision change={change}/>}
      </div>
    </footer>
  </main>
}

export function Decision({change}: {change: string}) {
  return <div className="decision">
          <ul>
            <li><strong>What might change</strong>{change}</li>
            <li><strong>What a scan would confirm</strong>The shape and spacing of your teeth and how the arches fit together.</li>
            <li><strong>What photos can’t tell you</strong>Whether aligners are right for you, how long it would take, or the actual result.</li>
          </ul>
          <strong>This is enough to decide whether to book a scan.</strong>
        </div>
}
