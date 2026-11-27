/**
 * The geometry vector-core works in. Every type is plain JSON, so a value in memory is exactly what
 * an app saves. Lengths are millimetres, X right, Y up (an app with Y down converts at its edge).
 */

/** A point, `[x, y]` in millimetres. */
export type Pt = [number, number]

export type Seg = { t: 'line'; to: Pt } | { t: 'cubic'; c1: Pt; c2: Pt; to: Pt }

/** One outline. A closed path returns to `start` with a straight edge if its last point differs. */
export interface VPath {
  start: Pt
  segs: Seg[]
  closed: boolean
}

/** `[a, b, c, d, e, f]`: `x' = a*x + c*y + e`, `y' = b*x + d*y + f`. Maps local to parent. */
export type Matrix = [number, number, number, number, number, number]

export interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export type FillRule = 'evenodd' | 'nonzero'

/** A shape drawn from its measurements. */
export type ShapeSpec =
  | { kind: 'rect'; w_mm: number; h_mm: number }
  | { kind: 'rounded_rect'; w_mm: number; h_mm: number; radius_mm: number }
  | { kind: 'ellipse'; w_mm: number; h_mm: number }
  | { kind: 'polygon'; sides: number; diameter_mm: number }
  | { kind: 'star'; points: number; diameter_mm: number; inner_ratio: number }
  | { kind: 'line'; dx_mm: number; dy_mm: number }
  | { kind: 'polyline'; points: Pt[]; closed: boolean }

/** Lettering to turn into outlines. */
export interface TextSpec {
  text: string
  font: string
  /** Height of a capital letter. */
  size_mm: number
  align: 'left' | 'center' | 'right'
  /** Line spacing as a multiple of the font's own. */
  line_gap: number
  letter_gap_mm: number
  weld: boolean
}
