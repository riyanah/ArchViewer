import {reference, type Case} from '../case'
import {applyTool} from '../planning'
import type {Plan} from '../types'
import {estimateFromPhotos, type PhotoSignals, type ViewSignals} from './estimate'
import type {PhotoSet} from './views'

export interface PhotoCaseResult {
  data: Case
  estimate: PhotoSignals
  /** Short labels for the results strip (honest / non-clinical). */
  summary: string[]
}

function allTeeth(data: Case) {
  return Object.keys(data.axes)
}

function anterior(data: Case) {
  return allTeeth(data).filter(id => Number(id[1]) <= 3)
}

function seedIpr(plan: Plan, crowding: number): Plan {
  if (crowding < 0.28) return plan
  const amount = Number((0.1 + crowding * 0.35).toFixed(2))
  const pairs = ['12:11', '11:21', '21:22', '32:31', '31:41', '41:42']
  const ipr = {...plan.ipr}
  for (const pair of pairs) ipr[pair] = Math.max(ipr[pair] ?? 0, amount)
  return {...plan, ipr}
}

/** Map photo cues onto the illustrative reference plan (not a clinical prescription). */
export function tunePlan(data: Case, signals: PhotoSignals): Plan {
  let plan = structuredClone(data.plan)
  const teeth = allTeeth(data)
  const front = anterior(data)
  const c = signals.crowding
  const sides = teeth.filter(id => Number(id[1]) > 2)

  plan = applyTool(plan, data.axes, teeth, 'Alignment', 0.15 + c * 0.55)
  plan = applyTool(plan, data.axes, teeth, 'Leveling', 0.08 + c * 0.28)
  if (signals.archForm < 0.85) {
    plan = applyTool(plan, data.axes, sides, 'Expansion', 0.12 + c * 0.4)
  }
  // The fitted endpoint already corrects axial rotation. The Derotation
  // editing tool reduces that correction, so only damp it on weak cues.
  plan = applyTool(plan, data.axes, teeth, 'Derotation', Math.max(0, 2 - c * 5))
  if (Math.abs(signals.midline) > 0.1) {
    plan = applyTool(plan, data.axes, front, 'Midline', signals.midline * (0.35 + c * 0.45))
  }
  if (signals.asymmetry > 0.08) {
    const left = teeth.filter(id => id[0] === '2' || id[0] === '3')
    plan = applyTool(plan, data.axes, left, 'Derotation', 3 + c * 6)
  } else if (signals.asymmetry < -0.08) {
    const right = teeth.filter(id => id[0] === '1' || id[0] === '4')
    plan = applyTool(plan, data.axes, right, 'Derotation', 3 + c * 6)
  }

  plan = seedIpr(plan, c)
  plan.stages = Math.round(18 + c * 14)
  return plan
}

export function buildPhotoCase(signals: PhotoSignals): PhotoCaseResult {
  // Bound the effect of cropping and lighting on each reference arch.
  const fit = (view: ViewSignals) => ({
    offsetScale: Math.min(1.3, 0.7 + signals.crowding + view.edgeDensity),
    widthBias: Math.max(-0.6, Math.min(0.6, (view.archAspect - 1) * 1.5)),
  })
  const base = reference({upper: fit(signals.views.top), lower: fit(signals.views.bottom)})
  const plan = tunePlan(base, signals)
  const data = {...base, plan, illustrative: true as const}
  const summary = [
    `Crowding cue ${(signals.crowding * 100).toFixed(0)}%`,
    `Stages ${plan.stages}`,
    `IPR sites ${Object.keys(plan.ipr).length}`,
    'Illustrative · non-metric',
  ]
  return {data, estimate: signals, summary}
}

/** Full path used after photo intake: analyze photos → tune illustrative case. */
export async function photoCaseFromSet(photos: PhotoSet, cache?: ReadonlyMap<string, ViewSignals>): Promise<PhotoCaseResult> {
  const estimate = await estimateFromPhotos(photos, cache)
  return buildPhotoCase(estimate)
}

/** Describe the illustration only. Brightness alone cannot support retraction. */
export function previewChange(signals: PhotoSignals) {
  const changes: string[] = []
  if (signals.crowding > 0.22) changes.push('less crowding at the front')
  if (signals.archForm < 0.85) changes.push('a slightly wider arch')
  if (signals.crowding < 0.01) return 'Too little photo detail to personalize this example.'
  if (!changes.length) return 'Front teeth line up a little more evenly.'
  return 'The preview shows ' + changes.join(' and ') + '.'
}
