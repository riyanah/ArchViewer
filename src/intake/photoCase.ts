import {reference, type Case} from '../case'
import {applyTool} from '../planning'
import type {Plan} from '../types'
import type {PhotoSignals} from './estimate'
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
  const narrow = signals.archForm < 0.95 ? 1 : signals.archForm > 1.2 ? 0.45 : 0.75

  plan = applyTool(plan, data.axes, teeth, 'Alignment', 0.15 + c * 0.55)
  plan = applyTool(plan, data.axes, teeth, 'Leveling', 0.08 + c * 0.28)
  plan = applyTool(plan, data.axes, teeth, 'Expansion', (0.12 + c * 0.4) * narrow)
  plan = applyTool(plan, data.axes, teeth, 'Derotation', 4 + c * 14)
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
  const base = reference()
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
export async function photoCaseFromSet(photos: PhotoSet): Promise<PhotoCaseResult> {
  const {estimateFromPhotos} = await import('./estimate')
  const estimate = await estimateFromPhotos(photos)
  return buildPhotoCase(estimate)
}
