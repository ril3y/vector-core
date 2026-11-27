/**
 * Grid snap: a point, or a move, rounded to a grid. Pure.
 *
 * The grid starts at the lens field centre (the origin) and has the same spacing both ways.
 * Rounding is to the nearest line on either side of the origin, half way going outwards, so the
 * grid behaves the same left and right, above and below.
 */
import type { Pt } from '../types.js'

/** The grid: spacing in millimetres, and whether snapping is on. */
export interface SnapSettings {
  grid_mm: number
  snap: boolean
}

/** Results are kept to this many decimals, so a 0.1 mm grid gives 0.3 and not 0.30000000000000004. */
const DECIMALS = 1e6

const usable = (s: SnapSettings): boolean => s.snap && Number.isFinite(s.grid_mm) && s.grid_mm > 0

function toGrid(value: number, grid: number): number {
  const lines = Math.round(Math.abs(value) / grid)
  return (Math.sign(value) * Math.round(lines * grid * DECIMALS)) / DECIMALS + 0
}

/** The nearest grid crossing, or the point itself when snap is off or the grid is unusable. */
export function snapPoint(pt: Pt, settings: SnapSettings): Pt {
  if (!usable(settings)) return pt
  return [toGrid(pt[0], settings.grid_mm), toGrid(pt[1], settings.grid_mm)]
}

/**
 * A move changed so that `anchor` (a corner of what is moved) lands on the grid. With no anchor
 * the distance itself is rounded, which keeps something already on the grid on it.
 */
export function snapDelta(delta: Pt, anchor: Pt | null, settings: SnapSettings): Pt {
  if (!usable(settings)) return delta
  if (!anchor) return snapPoint(delta, settings)
  const to = snapPoint([anchor[0] + delta[0], anchor[1] + delta[1]], settings)
  return [to[0] - anchor[0] + 0, to[1] - anchor[1] + 0]
}
