import {useEffect, useRef, useState} from 'react'
import {ArrowLeft, ArrowRight, Camera, Check, ImagePlus, ShieldCheck, Sparkles, X} from 'lucide-react'
import type {Case} from '../case'
import {photoCaseFromSet, type PhotoCaseResult} from './photoCase'
import {
  demoPhotoPaths,
  guideCopy,
  guideOrder,
  photoViews,
  planningSteps,
  type PhotoSet,
  type PhotoViewId,
} from './views'
import './photoFlow.css'

type Phase = 'landing' | 'guide' | 'review' | 'planning'

export type PhotoComplete = {photos: PhotoSet; data: Case; estimate: PhotoCaseResult['estimate']; summary: string[]}

interface Props {
  onComplete: (result: PhotoComplete) => void
}

function emptyPhotos(): Partial<PhotoSet> {
  return {}
}

function BrandMark() {
  return (
    <div className="brand-lockup">
      <svg viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden>
        <path d="M3 27C3 13 8 4 17 4S31 13 31 27"/>
        <path d="M9 27C9 17 12 10 17 10S25 17 25 27M10 22H24"/>
      </svg>
      <div>
        <strong>ArchViewer</strong>
        <span>Smart photo plan</span>
      </div>
    </div>
  )
}

export function PhotoFlow({onComplete}: Props) {
  const [phase, setPhase] = useState<Phase>('landing')
  const [photos, setPhotos] = useState<Partial<PhotoSet>>(emptyPhotos)
  const [guideIndex, setGuideIndex] = useState(0)
  const [error, setError] = useState('')
  const [step, setStep] = useState(0)
  const [progress, setProgress] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const urls = useRef<string[]>([])

  const viewId = guideOrder[guideIndex]
  const copy = guideCopy[viewId]
  const currentSrc = photos[viewId]
  const ready = photoViews.every(v => photos[v.id])
  const doneCount = guideOrder.filter(id => photos[id]).length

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

    const set = snapshot.current as PhotoSet
    photoCaseFromSet(set)
      .then(result => {
        if (cancelled) return
        finished = {photos: set, data: result.data, estimate: result.estimate, summary: result.summary}
      })
      .catch(err => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Photograph analysis failed')
        setPhase('review')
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
    setPhase('review')
  }

  function startGuide() {
    setError('')
    setGuideIndex(0)
    setPhase('guide')
  }

  function goNext() {
    if (!photos[viewId]) {
      setError('Add this photo before continuing — or skip ahead after uploading.')
      return
    }
    setError('')
    if (guideIndex < guideOrder.length - 1) setGuideIndex(guideIndex + 1)
    else setPhase('review')
  }

  function goBack() {
    setError('')
    if (guideIndex === 0) setPhase('landing')
    else setGuideIndex(guideIndex - 1)
  }

  const fileInput = (
    <input
      ref={input}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      hidden
      capture="environment"
      onChange={e => {
        assign(viewId, e.target.files?.[0] ?? null)
        e.target.value = ''
      }}
    />
  )

  if (phase === 'planning') {
    return (
      <div className="photo-flow planning">
        <div className="planning-card">
          <div className="planning-orbit" aria-hidden>
            <span/><span/><span/>
          </div>
          <p className="eyebrow">Almost there</p>
          <h1>Building your staged review</h1>
          <p className="lede">Photos stay on this device. Geometry is estimated and labeled illustrative — a research visualization, not a clinical prescription.</p>
          <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <i style={{width: `${progress}%`}}/>
          </div>
          <div className="progress-meta">
            <span>{planningSteps[step]}</span>
            <strong>{progress}%</strong>
          </div>
          <ul className="thumb-strip" aria-label="Submitted photographs">
            {guideOrder.map(id => (
              <li key={id}>
                <img src={photos[id]} alt={guideCopy[id].title}/>
                <span>{guideCopy[id].title}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    )
  }

  if (phase === 'landing') {
    return (
      <div className="photo-flow landing">
        <header className="intake-top soft">
          <BrandMark/>
          <span className="local-pill"><ShieldCheck/> Private · on-device</span>
        </header>
        <main className="landing-hero">
          <div className="landing-copy">
            <p className="eyebrow">Free · No account · About five minutes</p>
            <h1>See your smile plan before you commit to anything.</h1>
            <p className="lede hero-lede">
              Five phone photos. One guided scan. An instant ClinCheck-style stage scrub — so you can explore alignment, contacts, and IPR on your own terms.
            </p>
            <ul className="trust-row" aria-label="Highlights">
              <li><strong>5</strong><span>guided photos</span></li>
              <li><strong>~5 min</strong><span>start to results</span></li>
              <li><strong>100%</strong><span>local on your device</span></li>
            </ul>
            <div className="intake-actions">
              <button type="button" className="solid xl" onClick={startGuide}>
                Start free scan <ArrowRight/>
              </button>
              <button type="button" className="ghost" onClick={() => loadDemo().catch(e => setError(String(e)))}>
                <Sparkles/> Try with sample photos
              </button>
            </div>
            {error && <p className="alert" role="alert">{error}</p>}
            <p className="fine">
              Research visualization only — estimated geometry, not a metric reconstruction or clinical diagnosis.
            </p>
          </div>
          <aside className="landing-panel" aria-hidden>
            <div className="mock-card">
              <p className="mock-kicker">After your scan</p>
              <strong className="mock-score">Stage scrub</strong>
              <p className="mock-sub">Pretreatment → final · illustrative</p>
              <ul className="mock-findings">
                <li><Check/> Crowding cue mapped to moves</li>
                <li><Check/> Contact &amp; IPR annotations</li>
                <li><span className="watch">Watch</span> Honest non-clinical labels</li>
              </ul>
              <div className="mock-steps">
                {['Front', 'Upper', 'Lower', 'Left', 'Right'].map((label, i) => (
                  <span key={label} className={i === 0 ? 'on' : ''}>{i + 1}<i>{label}</i></span>
                ))}
              </div>
            </div>
          </aside>
        </main>
        <section className="landing-how">
          <h2>Five photos. One at a time. No overwhelm.</h2>
          <ol>
            <li>
              <strong>Open the scan</strong>
              <span>Works in the browser — no app install, no account wall.</span>
            </li>
            <li>
              <strong>Follow five short steps</strong>
              <span>We coach you through front, upper, lower, left, and right. Next → Next → done.</span>
            </li>
            <li>
              <strong>Get a staged review</strong>
              <span>Scrub an estimated plan like ClinCheck. Explore freely — nothing is sent to a server.</span>
            </li>
          </ol>
        </section>
      </div>
    )
  }

  if (phase === 'review') {
    return (
      <div className="photo-flow review">
        <header className="intake-top soft">
          <BrandMark/>
          <span className="step-chip">{doneCount} / 5 ready</span>
        </header>
        <main className="review-main">
          <p className="eyebrow">Quick check</p>
          <h1>Looking good — ready to build your plan?</h1>
          <p className="lede">Tap a photo to replace it, then continue. You can still go back and retake any step.</p>
          <ul className="review-grid">
            {guideOrder.map((id, i) => (
              <li key={id}>
                <button
                  type="button"
                  className={photos[id] ? 'filled' : 'missing'}
                  onClick={() => { setGuideIndex(i); setPhase('guide') }}
                >
                  {photos[id] ? <img src={photos[id]} alt={guideCopy[id].title}/> : <ImagePlus/>}
                  <span>{guideCopy[id].title}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="intake-actions">
            <button type="button" className="ghost" onClick={() => { setGuideIndex(Math.max(0, guideOrder.length - 1)); setPhase('guide') }}>
              <ArrowLeft/> Back
            </button>
            <button type="button" className="solid xl" disabled={!ready} onClick={() => setPhase('planning')}>
              Build my plan <ArrowRight/>
            </button>
          </div>
          {error && <p className="alert" role="alert">{error}</p>}
          <p className="fine">Illustrative geometry from photos · research use only</p>
        </main>
      </div>
    )
  }

  // Guided one-photo-at-a-time flow
  return (
    <div className="photo-flow guide">
      <header className="intake-top soft">
        <BrandMark/>
        <span className="step-chip">Photo {guideIndex + 1} of {guideOrder.length}</span>
      </header>
      <main className="guide-main">
        <nav className="guide-dots" aria-label="Photo progress">
          {guideOrder.map((id, i) => (
            <button
              key={id}
              type="button"
              className={i === guideIndex ? 'current' : photos[id] ? 'done' : ''}
              aria-current={i === guideIndex ? 'step' : undefined}
              aria-label={`${guideCopy[id].title}${photos[id] ? ' ready' : ''}`}
              onClick={() => setGuideIndex(i)}
            />
          ))}
        </nav>
        <p className="eyebrow">Step {guideIndex + 1} · {copy.title}</p>
        <h1>{copy.coach}</h1>
        <p className="lede">{copy.tip}</p>

        <div className={`guide-stage ${currentSrc ? 'has-photo' : ''}`}>
          {currentSrc ? (
            <div className="guide-preview">
              <img src={currentSrc} alt={`${copy.title} photograph`}/>
              <button type="button" className="overlay-close" aria-label={`Remove ${copy.title}`} onClick={() => clear(viewId)}>
                <X/>
              </button>
            </div>
          ) : (
            <button type="button" className="guide-drop" onClick={() => input.current?.click()}>
              <Camera/>
              <strong>Take or upload this photo</strong>
              <span>JPEG, PNG, or WebP · under 12 MB</span>
            </button>
          )}
        </div>

        <div className="guide-actions">
          <button type="button" className="ghost" onClick={goBack}>
            <ArrowLeft/> Back
          </button>
          {currentSrc ? (
            <button type="button" className="ghost" onClick={() => input.current?.click()}>
              <ImagePlus/> Retake
            </button>
          ) : (
            <button type="button" className="ghost" onClick={() => input.current?.click()}>
              <ImagePlus/> Upload instead
            </button>
          )}
          <button type="button" className="solid xl" disabled={!currentSrc} onClick={goNext}>
            {guideIndex === guideOrder.length - 1 ? 'Review photos' : 'Next'} <ArrowRight/>
          </button>
        </div>
        {error && <p className="alert" role="alert">{error}</p>}
        <p className="fine"><ShieldCheck/> Stays on this device · you can retake any step</p>
      </main>
      {fileInput}
    </div>
  )
}
