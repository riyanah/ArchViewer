import type { Arch } from '../types'
import { GINGIVA, Labels, SCAN, teeth, type Surface } from './surface'

export interface AutoSegmentResult {
  toothCount: number
  gingivaFaces: number
  unassigned: number
  note: string
}

function height(surface: Surface, face: number, sign: number) {
  return sign * surface.centers[face * 3 + 1]
}

function crease(surface: Surface, face: number) {
  const { neighbors, normals: n } = surface
  const i = face * 3
  let sum = 0, count = 0
  for (let e = i; e < i + 3; e++) {
    const next = neighbors[e]
    if (next < 0) continue
    const p = next * 3
    const dot = n[i] * n[p] + n[i + 1] * n[p + 1] + n[i + 2] * n[p + 2]
    sum += 1 - Math.min(1, Math.max(-1, dot))
    count++
  }
  return count ? sum / count : 0
}

function extrusionDot(surface: Surface, face: number, sign: number) {
  return sign * surface.normals[face * 3 + 1]
}

function fdiFor(arch: Arch, side: 'right' | 'left', fromPosterior: number) {
  const row = teeth(arch)
  const n = Math.min(7, Math.max(0, fromPosterior))
  return side === 'right' ? row[7 - n] : row[8 + n]
}

/**
 * Automatic crown/gingiva labeling for a whole-arch scan already oriented in
 * ArchViewer coordinates (+X patient left, +Y superior, +Z anterior).
 *
 * Method: tip seeds → crease-aware region growth → FDI assignment along the arch.
 * Remaining soft-tissue faces near the base become gingiva. Manual correction
 * remains available afterward. This is geometric estimation, not a validated
 * clinical segmentation.
 */
export function autoSegment(labels: Labels, arch: Arch, options: {
  maxTeeth?: number
  tipPercentile?: number
  creaseStop?: number
  growAngle?: number
} = {}): AutoSegmentResult {
  const surface = labels.surface
  const count = labels.values.length
  if (count < 12) throw new Error('Scan is too small to auto-segment.')

  const maxTeeth = options.maxTeeth ?? 14
  const tipPercentile = options.tipPercentile ?? 0.88
  const creaseStop = options.creaseStop ?? 0.42
  const growAngle = options.growAngle ?? 28
  const sign = arch === 'upper' ? -1 : 1

  labels.clear()

  const heights = new Float32Array(count)
  const creases = new Float32Array(count)
  let minH = Infinity, maxH = -Infinity
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (let f = 0; f < count; f++) {
    heights[f] = height(surface, f, sign)
    creases[f] = crease(surface, f)
    if (heights[f] < minH) minH = heights[f]
    if (heights[f] > maxH) maxH = heights[f]
    const x = surface.centers[f * 3], z = surface.centers[f * 3 + 2]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  const span = Math.max(1e-6, maxH - minH)
  const tipFloor = minH + tipPercentile * span
  const baseCeiling = minH + 0.28 * span
  const archSpan = Math.hypot(maxX - minX, maxZ - minZ) || 1
  const minSeedDist2 = Math.max(2.2, archSpan / Math.max(8, maxTeeth + 2)) ** 2

  const tipCandidates: number[] = []
  for (let f = 0; f < count; f++) {
    if (heights[f] < tipFloor) continue
    // Prefer outward occlusal normals, but accept flipped windings on imported scans.
    if (Math.abs(extrusionDot(surface, f, sign)) < 0.12 && heights[f] < minH + 0.96 * span) continue
    if (creases[f] > Math.max(0.95, creaseStop)) continue
    const i = f * 3
    let localMax = true
    for (let e = i; e < i + 3; e++) {
      const next = surface.neighbors[e]
      if (next >= 0 && heights[next] > heights[f] + 1e-6) { localMax = false; break }
    }
    if (localMax) tipCandidates.push(f)
  }
  tipCandidates.sort((a, b) => heights[b] - heights[a])

  const seeds: number[] = []
  for (const face of tipCandidates) {
    const x = surface.centers[face * 3], z = surface.centers[face * 3 + 2]
    if (seeds.some(s => {
      const dx = surface.centers[s * 3] - x
      const dz = surface.centers[s * 3 + 2] - z
      return dx * dx + dz * dz < minSeedDist2
    })) continue
    seeds.push(face)
    if (seeds.length >= maxTeeth) break
  }
  if (seeds.length < 2) {
    throw new Error('Could not find enough crown tips. Check arch orientation or segment manually.')
  }

  const claimed = new Int32Array(count).fill(-1)
  const growLimit = Math.cos(growAngle * Math.PI / 180)
  const crownBand = minH + 0.45 * span
  for (let s = 0; s < seeds.length; s++) {
    const queue = [seeds[s]]
    claimed[seeds[s]] = s
    for (let k = 0; k < queue.length; k++) {
      const face = queue[k]
      const i = face * 3
      for (let e = i; e < i + 3; e++) {
        const next = surface.neighbors[e]
        if (next < 0 || claimed[next] !== -1) continue
        if (heights[next] < baseCeiling) continue
        const p = next * 3
        const dot =
          surface.normals[i] * surface.normals[p] +
          surface.normals[i + 1] * surface.normals[p + 1] +
          surface.normals[i + 2] * surface.normals[p + 2]
        // Vertical crown walls are allowed; creases matter near the gingival band.
        if (heights[next] < crownBand) {
          if (1 - dot > creaseStop) continue
          if (dot < growLimit - 1e-6) continue
        }
        claimed[next] = s
        queue.push(next)
      }
    }
  }

  const sizes = new Array(seeds.length).fill(0)
  for (let f = 0; f < count; f++) if (claimed[f] >= 0) sizes[claimed[f]]++
  const minSize = Math.max(8, Math.floor(count / (seeds.length * 40)))
  const keep = sizes.map(n => n >= minSize)
  const keptSeeds = seeds.filter((_, i) => keep[i])
  if (keptSeeds.length < 2) {
    throw new Error('Auto-segmentation produced unstable crown regions. Use manual labeling.')
  }

  const cx = (minX + maxX) / 2
  const right = keptSeeds
    .filter(f => surface.centers[f * 3] < cx)
    .sort((a, b) => surface.centers[a * 3 + 2] - surface.centers[b * 3 + 2])
  const left = keptSeeds
    .filter(f => surface.centers[f * 3] >= cx)
    .sort((a, b) => surface.centers[a * 3 + 2] - surface.centers[b * 3 + 2])

  const seedToFdi = new Map<number, number>()
  right.forEach((face, i) => seedToFdi.set(face, fdiFor(arch, 'right', right.length - 1 - i)))
  left.forEach((face, i) => seedToFdi.set(face, fdiFor(arch, 'left', left.length - 1 - i)))

  // Map original seed index → FDI via kept seed face.
  const indexToFdi = new Map<number, number>()
  for (let i = 0; i < seeds.length; i++) {
    if (!keep[i]) continue
    const fdi = seedToFdi.get(seeds[i])
    if (fdi != null) indexToFdi.set(i, fdi)
  }

  const next = new Uint8Array(count)
  for (let f = 0; f < count; f++) {
    const old = claimed[f]
    if (old < 0) continue
    const fdi = indexToFdi.get(old)
    if (fdi != null) next[f] = fdi
  }

  const queue: number[] = []
  const visited = new Uint8Array(count)
  for (let f = 0; f < count; f++) {
    if (next[f] !== SCAN || heights[f] > baseCeiling) continue
    queue.push(f)
    visited[f] = 1
  }
  for (let k = 0; k < queue.length; k++) {
    const face = queue[k]
    next[face] = GINGIVA
    const i = face * 3
    for (let e = i; e < i + 3; e++) {
      const n = surface.neighbors[e]
      if (n < 0 || visited[n] || next[n] !== SCAN) continue
      if (heights[n] > minH + 0.55 * span) continue
      const p = n * 3
      const edgeCrease = 1 - (
        surface.normals[i] * surface.normals[p] +
        surface.normals[i + 1] * surface.normals[p + 1] +
        surface.normals[i + 2] * surface.normals[p + 2]
      )
      if (edgeCrease > creaseStop * 1.15) continue
      visited[n] = 1
      queue.push(n)
    }
  }

  labels.applyAll(next)

  let gingivaFaces = 0, unassigned = 0, toothFaces = 0
  const toothIds = new Set<number>()
  for (let f = 0; f < count; f++) {
    const id = next[f]
    if (id === SCAN) unassigned++
    else if (id === GINGIVA) gingivaFaces++
    else { toothFaces++; toothIds.add(id) }
  }

  return {
    toothCount: toothIds.size,
    gingivaFaces,
    unassigned,
    note: `Assigned ${toothIds.size} crowns and gingiva by tip growth (${toothFaces.toLocaleString()} crown faces). Review and correct contacts before import.`,
  }
}
