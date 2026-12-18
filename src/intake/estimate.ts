import type {PhotoSet, PhotoViewId} from './views'

/** Per-view image cues derived from luminance / edge structure (not metric anatomy). */
export interface ViewSignals {
  id: PhotoViewId
  width: number
  height: number
  meanLuma: number
  /** Fraction of ROI pixels with strong local contrast (0–1). */
  edgeDensity: number
  /** Positive → brighter/busier patient-left half (viewer right in photo). */
  midlineBias: number
  /** Occlusal width / depth of the high-contrast bounding box; ~1 is square. */
  archAspect: number
}

export interface PhotoSignals {
  views: Record<PhotoViewId, ViewSignals>
  /** 0 mild → 1 severe crowding proxy from frontal + occlusal edge density. */
  crowding: number
  /** Frontal midline bias in −1…1 (patient left positive). */
  midline: number
  /** Mean occlusal aspect; >1 suggests a wider / shallower arch form cue. */
  archForm: number
  /** Side-to-side imbalance from left vs right buccal edge density. */
  asymmetry: number
  findings: string[]
}

const ROI = {x0: 0.18, x1: 0.82, y0: 0.28, y1: 0.78}

function clamp01(v: number) {
  return Math.min(1, Math.max(0, v))
}

function luma(r: number, g: number, b: number) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Analyze a single RGBA buffer. Pure — used by browser loaders and unit tests. */
export function analyzeImageData(
  id: PhotoViewId,
  data: Uint8ClampedArray,
  width: number,
  height: number,
): ViewSignals {
  const x0 = Math.floor(width * ROI.x0)
  const x1 = Math.max(x0 + 1, Math.floor(width * ROI.x1))
  const y0 = Math.floor(height * ROI.y0)
  const y1 = Math.max(y0 + 1, Math.floor(height * ROI.y1))
  const midX = (x0 + x1) / 2

  let sum = 0
  let count = 0
  let edges = 0
  let leftSum = 0
  let leftN = 0
  let rightSum = 0
  let rightN = 0
  let minX = x1
  let maxX = x0
  let minY = y1
  let maxY = y0

  const at = (x: number, y: number) => {
    const i = (y * width + x) * 4
    return luma(data[i], data[i + 1], data[i + 2])
  }

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const L = at(x, y)
      sum += L
      count++
      if (x < midX) {
        leftSum += L
        leftN++
      } else {
        rightSum += L
        rightN++
      }
      if (x > x0 && y > y0 && x < x1 - 1 && y < y1 - 1) {
        const gx = at(x + 1, y) - at(x - 1, y)
        const gy = at(x, y + 1) - at(x, y - 1)
        const mag = Math.hypot(gx, gy)
        if (mag > 28) {
          edges++
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
  }

  const meanLuma = count ? sum / count : 0
  const area = Math.max(1, (x1 - x0 - 2) * (y1 - y0 - 2))
  const edgeDensity = clamp01(edges / area)
  const leftMean = leftN ? leftSum / leftN : meanLuma
  const rightMean = rightN ? rightSum / rightN : meanLuma
  // Photo x increases to the right; patient left is viewer right → flip sign.
  const midlineBias = clamp01(0.5 + (rightMean - leftMean) / 80) * 2 - 1
  const boxW = Math.max(1, maxX - minX)
  const boxH = Math.max(1, maxY - minY)
  const archAspect = edges > 40 ? boxW / boxH : 1

  return {id, width, height, meanLuma, edgeDensity, midlineBias, archAspect}
}

export function aggregateSignals(views: Record<PhotoViewId, ViewSignals>): PhotoSignals {
  const crowding = clamp01(
    0.45 * views.center.edgeDensity +
      0.28 * views.top.edgeDensity +
      0.27 * views.bottom.edgeDensity,
  )
  const midline = Math.max(-1, Math.min(1, views.center.midlineBias))
  const archForm = (views.top.archAspect + views.bottom.archAspect) / 2
  const asymmetry = Math.max(
    -1,
    Math.min(1, views.left.edgeDensity - views.right.edgeDensity),
  )

  const findings: string[] = []
  findings.push(
    crowding > 0.42
      ? `Elevated frontal/occlusal edge structure (${(crowding * 100).toFixed(0)}%) — plan favors stronger alignment and staged expansion.`
      : crowding > 0.22
        ? `Moderate dental-region contrast (${(crowding * 100).toFixed(0)}%) — mild alignment and leveling adjustments.`
        : `Lower dental-region contrast (${(crowding * 100).toFixed(0)}%) — lighter staged finishing moves.`,
  )
  if (Math.abs(midline) > 0.12) {
    findings.push(
      `Frontal luminance bias suggests a ~${Math.abs(midline).toFixed(2)} midline cue toward patient ${midline > 0 ? 'left' : 'right'} (illustrative only).`,
    )
  } else {
    findings.push('Frontal midline cue near neutral.')
  }
  if (archForm > 1.25) {
    findings.push(`Occlusal aspect ~${archForm.toFixed(2)} — wider/shallower arch form cue; expansion capped.`)
  } else if (archForm < 0.85) {
    findings.push(`Occlusal aspect ~${archForm.toFixed(2)} — deeper/narrower arch form cue; expansion favored.`)
  } else {
    findings.push(`Occlusal aspect ~${archForm.toFixed(2)} — near-square arch form cue.`)
  }
  if (Math.abs(asymmetry) > 0.08) {
    findings.push(
      `Buccal edge imbalance (${asymmetry > 0 ? 'left' : 'right'} busier) — slight unilateral derotation emphasis.`,
    )
  }
  findings.push(
    'Limits: photo cues are not metric reconstructions, CBCT, or clinical diagnoses. Geometry stays illustrative and unscaled.',
  )

  return {views, crowding, midline, archForm, asymmetry, findings}
}

async function loadView(url: string, id: PhotoViewId): Promise<ViewSignals> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not read ${id} photograph`)
  const blob = await res.blob()
  const bitmap = await createImageBitmap(blob)
  const w = Math.min(320, bitmap.width)
  const h = Math.max(1, Math.round((bitmap.height * w) / bitmap.width))
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), {width: w, height: h})
  const ctx = canvas.getContext('2d') as
    | OffscreenCanvasRenderingContext2D
    | CanvasRenderingContext2D
    | null
  if (!ctx) {
    bitmap.close()
    throw new Error('Canvas unavailable for photograph analysis')
  }
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  const image = ctx.getImageData(0, 0, w, h)
  return analyzeImageData(id, image.data, w, h)
}

/** Local-only analysis of the five submitted photographs. */
export async function estimateFromPhotos(photos: PhotoSet): Promise<PhotoSignals> {
  const entries = await Promise.all(
    (Object.keys(photos) as PhotoViewId[]).map(async id => [id, await loadView(photos[id], id)] as const),
  )
  return aggregateSignals(Object.fromEntries(entries) as Record<PhotoViewId, ViewSignals>)
}
