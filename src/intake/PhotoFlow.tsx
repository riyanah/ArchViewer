import {useEffect, useRef, useState} from 'react'
import {Camera, Check, ImagePlus, ShieldCheck, Sparkles, X} from 'lucide-react'
import type {Case} from '../case'
import {photoCaseFromSet, type PhotoCaseResult} from './photoCase'
import {demoPhotoPaths, photoViews, planningSteps, type PhotoSet, type PhotoViewId} from './views'
import './photoFlow.css'

type Phase = 'intake' | 'planning'

export type PhotoComplete = {photos: PhotoSet; data: Case; estimate: PhotoCaseResult['estimate']; summary: string[]}

interface Props {
  onComplete: (result: PhotoComplete) => void
}

function emptyPhotos(): Partial<PhotoSet> {
  return {}
}

export function PhotoFlow({onComplete}: Props) {
  const [phase, setPhase] = useState<Phase>('intake')
  const [photos, setPhotos] = useState<Partial<PhotoSet>>(emptyPhotos)
  const [active, setActive] = useState<PhotoViewId>('center')
  const [error, setError] = useState('')
  const [step, setStep] = useState(0)
  const [progress, setProgress] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const urls = useRef<string[]>([])

  const ready = photoViews.every(v => photos[v.id])
  const count = photoViews.filter(v => photos[v.id]).length

  useEffect(() => () => {
    for (const url of urls.current) URL.revokeObjectURL(url)
  }, [])

  const complete = useRef(onComplete)
  complete.current = onComplete
  const snapshot = useRef(photos)
  snapshot.current = photos

  useEffect(() => {
    if (phase !== 'planning') return
    setStep(0)
    setProgress(0)
    setError('')
    const started = performance.now()
    const minMs = 2800
    let frame = 0
    let finished: PhotoComplete | null = null
    let cancelled = false

    const photos = snapshot.current as PhotoSet
    photoCaseFromSet(photos)
      .then(result => {
        if (cancelled) return
        finished = {photos, data: result.data, estimate: result.estimate, summary: result.summary}
      })
      .catch(err => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Photograph analysis failed')
        setPhase('intake')
      })

    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / minMs)
      setProgress(Math.round(t * 100))
      setStep(Math.min(planningSteps.length - 1, Math.floor(t * planningSteps.length)))
      if (t < 1 || !finished) {
        frame = requestAnimationFrame(tick)
        return
      }
      complete.current(finished)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [phase])

  function assign(id: PhotoViewId, file: File | null) {
    if (!file) return
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      setError('Use JPEG, PNG or WebP photographs.')
      return
    }
    if (file.size > 12_000_000) {
      setError('Each photograph must be under 12 MB.')
      return
    }
    setError('')
    const url = URL.createObjectURL(file)
    urls.current.push(url)
    setPhotos(prev => ({...prev, [id]: url}))
    const next = photoViews.find(v => !photos[v.id] && v.id !== id)
    if (next) setActive(next.id)
  }

  function clear(id: PhotoViewId) {
    setPhotos(prev => {
      const next = {...prev}
      delete next[id]
      return next
    })
  }

  async function loadDemo() {
    setError('')
    const loaded = {} as PhotoSet
    await Promise.all(photoViews.map(async v => {
      const res = await fetch(demoPhotoPaths[v.id])
      if (!res.ok) throw new Error(`Could not load demo ${v.label}`)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      urls.current.push(url)
      loaded[v.id] = url
    }))
    setPhotos(loaded)
  }

  if (phase === 'planning') {
    return (
      <div className="photo-flow planning">
        <div className="planning-card">
          <div className="planning-orbit" aria-hidden>
            <span/><span/><span/>
          </div>
          <p className="eyebrow">Treatment planning</p>
          <h1>Building your ClinCheck-style review</h1>
          <p className="lede">Photographs stay on this device. Geometry from photos is estimated and labeled as illustrative — not a metric reconstruction.</p>
          <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <i style={{width: `${progress}%`}}/>
          </div>
          <div className="progress-meta">
            <span>{planningSteps[step]}</span>
            <strong>{progress}%</strong>
          </div>
          <ul className="thumb-strip" aria-label="Submitted photographs">
            {photoViews.map(v => (
              <li key={v.id}>
                <img src={photos[v.id]} alt={v.label}/>
                <span>{v.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    )
  }

  return (
    <div className="photo-flow intake">
      <header className="intake-top">
        <div className="brand-lockup">
          <svg viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden>
            <path d="M3 27C3 13 8 4 17 4S31 13 31 27"/>
            <path d="M9 27C9 17 12 10 17 10S25 17 25 27M10 22H24"/>
          </svg>
          <div>
            <strong>ArchViewer</strong>
            <span>Photo case intake</span>
          </div>
        </div>
        <span className="local-pill"><ShieldCheck/> Local only</span>
      </header>

      <main className="intake-main">
        <section className="intake-copy">
          <p className="eyebrow">Step 1 of 2</p>
          <h1>Submit five clinical photographs</h1>
          <p className="lede">
            Left, right, center, top and bottom views are required. After submission, ArchViewer prepares a staged treatment review you can scrub like ClinCheck.
          </p>
          <ol>
            <li>Photograph or upload each required view.</li>
            <li>Review the five thumbnails for completeness.</li>
            <li>Run planning to open the 3D results workstation.</li>
          </ol>
          <p className="note">
            Photos alone cannot produce metrically accurate 3D. The generated plan uses estimated geometry and remains a research visualization, not a clinical prescription.
          </p>
          <div className="intake-actions">
            <button type="button" className="ghost" onClick={() => loadDemo().catch(e => setError(String(e)))}>
              <Sparkles/> Use sample photos
            </button>
            <button type="button" className="solid" disabled={!ready} onClick={() => setPhase('planning')}>
              Continue to planning
            </button>
          </div>
          {error && <p className="alert" role="alert">{error}</p>}
          <p className="count">{count} of 5 views ready</p>
        </section>

        <section className="intake-grid" aria-label="Photograph slots">
          {photoViews.map(v => {
            const src = photos[v.id]
            return (
              <article key={v.id} className={src ? 'slot filled' : active === v.id ? 'slot active' : 'slot'}>
                <header>
                  <strong>{v.label}</strong>
                  <span>{v.hint}</span>
                </header>
                {src ? (
                  <button type="button" className="preview" onClick={() => setActive(v.id)}>
                    <img src={src} alt={`${v.label} photograph`}/>
                  </button>
                ) : (
                  <button type="button" className="drop" onClick={() => { setActive(v.id); input.current?.click() }}>
                    <ImagePlus/>
                    <span>Add {v.label.toLowerCase()} photo</span>
                  </button>
                )}
                <footer>
                  <button type="button" onClick={() => { setActive(v.id); input.current?.click() }}>
                    <Camera/> {src ? 'Replace' : 'Upload'}
                  </button>
                  {src && (
                    <button type="button" className="clear" onClick={() => clear(v.id)} aria-label={`Remove ${v.label}`}>
                      <X/>
                    </button>
                  )}
                  {src && <span className="ok"><Check/> Ready</span>}
                </footer>
              </article>
            )
          })}
        </section>
      </main>

      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={e => {
          assign(active, e.target.files?.[0] ?? null)
          e.target.value = ''
        }}
      />
    </div>
  )
}
