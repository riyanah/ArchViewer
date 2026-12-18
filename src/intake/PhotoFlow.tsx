import {useEffect, useRef, useState} from 'react'
import {ArrowLeft, ArrowRight, Camera, Check, ImagePlus, ShieldCheck, Sparkles, X} from 'lucide-react'
import type {Case} from '../case'
import {readPhoto, type ViewSignals} from './estimate'
import {photoCaseFromSet, type PhotoCaseResult} from './photoCase'
import {
  demoPhotoPaths,
  guideCopy,
  guideOrder,
  photoViews,
  type PhotoSet,
  type PhotoViewId,
} from './views'
import {warmSurfaces} from '../enamel.js'
import './photoFlow.css'

type Phase = 'landing' | 'guide' | 'review'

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
        <span>Photo → aligner preview</span>
      </div>
    </div>
  )
}

export function PhotoFlow({onComplete}: Props) {
  const [phase, setPhase] = useState<Phase>('landing')
  const [photos, setPhotos] = useState<Partial<PhotoSet>>(emptyPhotos)
  const [guideIndex, setGuideIndex] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const cues = useRef(new Map<string, ViewSignals>())

  const viewId = guideOrder[guideIndex]
  const copy = guideCopy[viewId]
  const currentSrc = photos[viewId]
  const ready = photoViews.every(v => photos[v.id])
  const doneCount = guideOrder.filter(id => photos[id]).length

  useEffect(() => () => {
    for (const url of cues.current.keys()) URL.revokeObjectURL(url)
  }, [])

  async function openPreview(set: PhotoSet) {
    setBusy(true)
    void warmSurfaces()
    setError('')
    try {
      const result = await photoCaseFromSet(set, cues.current)
      // The case owns these URLs until the user starts over.
      for (const url of Object.values(set)) cues.current.delete(url)
      onComplete({photos: set, ...result})
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the photos')
      setBusy(false)
      setPhase('review')
    }
  }

  async function assign(id: PhotoViewId, file: File | null) {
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
    // Decode as we go so the fifth upload only has one photo left to read.
    setBusy(true)
    let view: ViewSignals
    try {
      view = await readPhoto(file, id)
    } catch {
      setError('Could not read this photo. Try another JPEG, PNG or WebP.')
      setBusy(false)
      return
    }
    release(id)
    const url = URL.createObjectURL(file)
    cues.current.set(url, view)
    const updated = {...photos, [id]: url}
    setPhotos(updated)
    if (photoViews.every(v => updated[v.id])) void openPreview(updated as PhotoSet)
    else setBusy(false)
  }

  function release(id: PhotoViewId) {
    const url = photos[id]
    if (url && cues.current.delete(url)) URL.revokeObjectURL(url)
  }

  function clear(id: PhotoViewId) {
    release(id)
    setPhotos(prev => {
      const next = {...prev}
      delete next[id]
      return next
    })
  }

  function startGuide() {
    setError('')
    setGuideIndex(0)
    void warmSurfaces()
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

  if (phase === 'landing') {
    return (
      <div className="photo-flow landing" inert={busy} aria-busy={busy}>
        <header className="intake-top soft">
          <BrandMark/>
          <span className="local-pill"><ShieldCheck/> Runs locally</span>
        </header>
        <main className="landing-hero">
          <div className="landing-copy">
            <p className="eyebrow">Photo case · no office scan required</p>
            <h1>Upload photos. Simulate clear-aligner tooth movement.</h1>
            <p className="lede hero-lede">
              Five phone photos — <strong>from photos only</strong> — become a staged clear-aligner preview. Scrub from start to estimated finish before you ever get office scans.
            </p>
            <ul className="pitch-list">
              <li><Check/> From photos only — no scanner appointment first</li>
              <li><Check/> See how individual teeth could move in 3D</li>
              <li><Check/> Useful early — scans can come later if you move forward</li>
            </ul>
            <div className="intake-actions">
              <button type="button" className="solid xl" onClick={startGuide}>
                Upload photos <ArrowRight/>
              </button>
              <button type="button" className="ghost" disabled={busy} onClick={() => {setPhotos(demoPhotoPaths); void openPreview(demoPhotoPaths)}}>
                <Sparkles/> Try sample photos
              </button>
            </div>
            {error && <p className="alert" role="alert">{error}</p>}
            <p className="fine">
              Illustrative research preview — not a clinical prescription or metric reconstruction.
            </p>
          </div>
          <aside className="landing-panel" aria-hidden>
            <div className="mock-card product">
              <strong className="stage-line">Clear-aligner style stages</strong>
              <strong className="photos-only">From photos only!</strong>
              <p className="mock-sub">No office scan yet — the preview is built from the five photos.</p>
              <img className="process-gif" src="/photos-to-plan.gif" alt="Five photos, then the staged clear-aligner simulation" width={480} height={300}/>
            </div>
          </aside>
        </main>
        <section className="why-photos">
          <h2>Why photos, before you pay for a scan</h2>
          <p>
            An office scan is the right step once you are ready to start treatment. It is a poor first step when you are still unsure. You book time, sit for the scanner, and pay before you have seen whether aligner-style movement even looks right on your arch.
          </p>
          <ul>
            <li>
              <strong>See it on your teeth first.</strong>
              <span>The preview is built from your photos, so you can watch staged movement across your own arch instead of a generic smile.</span>
            </li>
            <li>
              <strong>Decide before the appointment.</strong>
              <span>Scrub start to finish, look at crowding, contacts, and spacing, and only book a scan if the direction feels worth it.</span>
            </li>
            <li>
              <strong>Scans come later, if you go ahead.</strong>
              <span>This does not replace an intraoral scan or a clinician. It lets you visualize the plan while you are still deciding.</span>
            </li>
          </ul>
        </section>
        <section className="landing-how compact">
          <h2>How it works</h2>
          <ol>
            <li>
              <strong>Add five photos</strong>
              <span>One angle at a time — we’ll tell you what to capture.</span>
            </li>
            <li>
              <strong>We estimate a plan</strong>
              <span>Geometry is derived from the photos on your device.</span>
            </li>
            <li>
              <strong>Scrub the movements</strong>
              <span>Preview clear-aligner-style staging without an office scan yet.</span>
            </li>
          </ol>
        </section>
      </div>
    )
  }

  if (phase === 'review') {
    return (
      <div className="photo-flow review" inert={busy} aria-busy={busy}>
        <header className="intake-top soft">
          <BrandMark/>
          <span className="step-chip">{doneCount} / 5 ready</span>
        </header>
        <main className="review-main">
          <p className="eyebrow">Review</p>
          <h1>Photos ready — build the aligner-style preview?</h1>
          <p className="lede">Tap a photo to replace it. Next we’ll estimate staged tooth movement from these views.</p>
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
            <button type="button" className="solid xl" disabled={!ready || busy} onClick={() => openPreview(photos as PhotoSet)}>
              Simulate movements <ArrowRight/>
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
    <div className="photo-flow guide" inert={busy} aria-busy={busy}>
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
