import type { BufferGeometry, Material } from 'three'

export type Arch = 'upper' | 'lower'
/** Immutable world coordinates, +X patient left, +Y superior, +Z anterior. */
export interface Part {
  id: string // permanent FDI string for teeth, otherwise unique within case
  arch: Arch
  kind: 'tooth' | 'gingiva' | 'scan' | 'base'
  geometry: BufferGeometry
  material?: Material | Material[]
}
export type XYZ = [number, number, number]
export interface Move {
  translation: XYZ // mesial, buccal, extrusion
  rotation: XYZ // axial, tip, torque (degrees)
  pivot: XYZ // offset from tooth center in world coordinates
  start: number // fraction of timeline
  end: number
  locked: boolean
}
export interface Plan {
  stages: number
  moves: Record<string, Move>
  ipr: Record<string, number> // FDI pair a:b · planned reduction in mm
  /** Optional IPR schedule: pair → timeline fraction when reduction is annotated (0–1). */
  iprAt?: Record<string, number>
  attachments: Record<string, {point: XYZ, normal: XYZ}>
}
