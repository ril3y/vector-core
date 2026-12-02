/** Outlines to SVG path data: the reverse of parsePathData. */
import type { Pt, VPath } from './types.js'

export interface PathDataOptions {
  /** Decimal places kept, 0 to 12. Four, the default, is a tenth of a micron in millimetres. */
  places?: number
  /** Write y negated, for outlines kept y up that are to be drawn y down. */
  flipY?: boolean
}

/**
 * The `d` of an SVG path for these outlines: absolute M, L, C and Z only, so any reader takes it
 * and each sub-path can be told apart by its M.
 */
export function pathData(paths: VPath[], options: PathDataOptions = {}): string {
  const places = options.places ?? 4
  if (!Number.isInteger(places) || places < 0 || places > 12) {
    throw new Error('Decimal places must be a whole number from 0 to 12.')
  }
  const scale = 10 ** places
  const sign = options.flipY ? -1 : 1
  const n = (v: number): string => {
    if (!Number.isFinite(v)) throw new Error('An outline has a point that is not a number.')
    // Adding zero turns -0 into 0, which would otherwise be written "-0".
    const scaled = v * scale
    // A number too large to scale has no decimals left to round away.
    return String((Number.isFinite(scaled) ? Math.round(scaled) / scale : v) + 0)
  }
  const pt = (p: Pt): string => `${n(p[0])},${n(sign * p[1])}`
  let d = ''
  for (const p of paths) {
    d += `M${pt(p.start)}`
    for (const s of p.segs) d += s.t === 'line' ? `L${pt(s.to)}` : `C${pt(s.c1)} ${pt(s.c2)} ${pt(s.to)}`
    if (p.closed) d += 'Z'
  }
  return d
}
