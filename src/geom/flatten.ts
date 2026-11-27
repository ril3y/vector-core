/**
 * Curves to straight points, for drawing and hit-testing in the browser.
 *
 * Each cubic is split in half until it is flat enough, so tight bends get many points and gentle
 * ones few. The server flattens for the job itself; this is never what gets marked.
 */
import type { Pt, VPath } from '../types.js'

const MAX_DEPTH = 18

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/**
 * How far `p` lies from the straight stretch between `a` and `b`. Measuring to the stretch, not
 * the endless line, catches a handle that overshoots an end along the same direction.
 */
function offChord(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const length2 = dx * dx + dy * dy
  const t = length2 < 1e-24 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/** Appends the points of the curve after `p0`, ending exactly on `p3`. */
function cubic(p0: Pt, c1: Pt, c2: Pt, p3: Pt, tol: number, depth: number, out: Pt[]): void {
  // A curve's handles bound it, so handles within the tolerance of the chord mean a flat curve.
  if (depth >= MAX_DEPTH || Math.max(offChord(c1, p0, p3), offChord(c2, p0, p3)) <= tol) {
    out.push(p3)
    return
  }
  const a = mid(p0, c1)
  const b = mid(c1, c2)
  const c = mid(c2, p3)
  const ab = mid(a, b)
  const bc = mid(b, c)
  const centre = mid(ab, bc)
  cubic(p0, a, ab, centre, tol, depth + 1, out)
  cubic(centre, bc, c, p3, tol, depth + 1, out)
}

/**
 * The path as points no further than `tolMm` from the true curve. A closed path comes back as a
 * ring: its first point is not repeated at the end.
 */
export function flatten(path: VPath, tolMm = 0.01): Pt[] {
  if (!(tolMm > 0) || !Number.isFinite(tolMm)) throw new Error('The flattening tolerance must be a positive number.')
  const out: Pt[] = [path.start]
  let pos = path.start
  for (const seg of path.segs) {
    if (seg.t === 'line') out.push(seg.to)
    else cubic(pos, seg.c1, seg.c2, seg.to, tolMm, 0, out)
    pos = seg.to
  }
  const last = out.at(-1)
  if (path.closed && out.length > 1 && last && last[0] === path.start[0] && last[1] === path.start[1]) out.pop()
  return out
}
