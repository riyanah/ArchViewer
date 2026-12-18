import type {Contact} from './analysis'
import type {Case, Pose} from './case'
import type {Plan} from './types'

export interface StageMarker {
  stage: number
  kind: 'move-start' | 'move-end' | 'ipr'
  label: string
}

export interface StageSnapshot {
  stage: number
  active: string[]
  starting: string[]
  ending: string[]
  iprKeys: string[]
  iprMm: number
}

/** Normalized timeline fraction for an absolute stage index. */
export function fraction(stage: number, stages: number) {
  return stages <= 0 ? 0 : Math.min(1, Math.max(0, stage / stages))
}

export function moveCovers(start: number, end: number, t: number) {
  if (t <= 0) return false
  if (t >= 1) return end >= 1 || start < 1
  return t > start && t <= end
}

export function activeTeeth(plan: Plan, stage: number): string[] {
  const t = fraction(stage, plan.stages)
  return Object.entries(plan.moves)
    .filter(([, m]) => {
      const moving =
        m.translation.some(v => v) || m.rotation.some(v => v)
      return moving && moveCovers(m.start, m.end, t)
    })
    .map(([id]) => id)
}

export function stageSnapshot(plan: Plan, stage: number): StageSnapshot {
  const t = fraction(stage, plan.stages)
  const eps = 1 / Math.max(plan.stages * 2, 1)
  const starting: string[] = []
  const ending: string[] = []
  const active: string[] = []
  for (const [id, m] of Object.entries(plan.moves)) {
    const moving = m.translation.some(v => v) || m.rotation.some(v => v)
    if (!moving) continue
    if (Math.abs(m.start - t) < eps && t < 1) starting.push(id)
    if (Math.abs(m.end - t) < eps) ending.push(id)
    if (moveCovers(m.start, m.end, t)) active.push(id)
  }
  const iprKeys: string[] = []
  let iprMm = 0
  for (const [key, amount] of Object.entries(plan.ipr)) {
    if (!(amount > 0)) continue
    const at = plan.iprAt?.[key] ?? 0
    if (Math.abs(at - t) <= eps || (stage === 0 && at === 0)) {
      iprKeys.push(key)
      iprMm += amount
    }
  }
  return {stage, active, starting, ending, iprKeys, iprMm}
}

/** Distinct timeline markers for the scrubber (capped for UI density). */
export function stageMarkers(plan: Plan, limit = 24): StageMarker[] {
  const marks = new Map<number, StageMarker>()
  const put = (stage: number, kind: StageMarker['kind'], label: string) => {
    const s = Math.round(Math.min(plan.stages, Math.max(0, stage)))
    if (!marks.has(s) || kind === 'ipr') marks.set(s, {stage: s, kind, label})
  }
  for (const [id, m] of Object.entries(plan.moves)) {
    if (!(m.translation.some(v => v) || m.rotation.some(v => v))) continue
    put(m.start * plan.stages, 'move-start', `${id} starts`)
    put(m.end * plan.stages, 'move-end', `${id} ends`)
  }
  for (const [key, amount] of Object.entries(plan.ipr)) {
    if (!(amount > 0)) continue
    const at = plan.iprAt?.[key] ?? 0
    put(at * plan.stages, 'ipr', `IPR ${key} ${amount.toFixed(2)}`)
  }
  return [...marks.values()].sort((a, b) => a.stage - b.stage).slice(0, limit)
}

export function iprTotals(plan: Plan, data: Case) {
  let upper = 0
  let lower = 0
  let count = 0
  for (const [key, amount] of Object.entries(plan.ipr)) {
    if (!(amount > 0)) continue
    count++
    const arch = data.parts.find(p => p.id === key.split(':')[0])?.arch
    if (arch === 'upper') upper += amount
    else if (arch === 'lower') lower += amount
  }
  return {upper, lower, total: upper + lower, count}
}

/** Suggest IPR amounts from intersecting adjacent contacts (annotation only). */
export function suggestIprFromContacts(
  plan: Plan,
  contacts: Contact[],
  gapLimit = 0.05,
): Plan {
  const ipr = {...plan.ipr}
  const iprAt = {...(plan.iprAt ?? {})}
  let changed = false
  for (const hit of contacts) {
    if (hit.kind !== 'adjacent') continue
    if (!hit.intersects && hit.distance >= gapLimit) continue
    const key = `${hit.a}:${hit.b}`
    const alt = `${hit.b}:${hit.a}`
    const existing = ipr[key] ?? ipr[alt] ?? 0
    const amount = hit.intersects
      ? Math.max(existing, 0.2)
      : Math.max(existing, Number(Math.min(0.35, Math.max(0.1, 0.15 - hit.distance)).toFixed(2)))
    if (amount > existing) {
      if (alt in ipr) delete ipr[alt]
      if (alt in iprAt) delete iprAt[alt]
      ipr[key] = amount
      if (iprAt[key] === undefined) iprAt[key] = 0
      changed = true
    }
  }
  if (!changed) return plan
  return {...plan, ipr, iprAt}
}

export function clearZeroIpr(plan: Plan): Plan {
  const ipr = Object.fromEntries(Object.entries(plan.ipr).filter(([, v]) => v > 0))
  const iprAt = Object.fromEntries(
    Object.entries(plan.iprAt ?? {}).filter(([k]) => Object.hasOwn(ipr, k)),
  )
  return {...plan, ipr, iprAt}
}

export type ContactFilter = 'all' | 'intersect' | 'near' | 'open'

export function filterContacts(contacts: Contact[], filter: ContactFilter, near = 0.05) {
  return contacts.filter(c => {
    if (filter === 'intersect') return c.intersects
    if (filter === 'near') return !c.intersects && c.distance < near
    if (filter === 'open') return !c.intersects && c.distance >= near
    return true
  })
}

export function rankContacts(contacts: Contact[]) {
  return [...contacts].sort((a, b) => {
    if (a.intersects !== b.intersects) return a.intersects ? -1 : 1
    return a.distance - b.distance
  })
}

/** Keep the entire slider continuous, with at most two intermediate stops. */
export function previewStages(last: number) {
  const intervals = Math.min(last, 3)
  if (intervals <= 0) return [0]
  return Array.from({length: intervals + 1}, (_, i) => Math.round(i * last / intervals))
}

/** Reuse the original stage-zero matrices. Coincident crowns need no tint. */
export function stageGhosts(start: Pose, current: Pose, isolated?: string) {
  const ghosts: Pose = {}
  for (const [id, matrix] of Object.entries(start)) {
    if (isolated && id !== isolated) continue
    if (current[id] && !matrix.equals(current[id])) ghosts[id] = matrix
  }
  return ghosts
}
