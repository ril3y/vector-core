/// <reference types="paper" preserve="true" />
/**
 * Combining closed outlines: union, difference, overlap and exclusion, and welding one set.
 *
 * Ported from graphtec `src/shapes/weld.ts` and widened from one operation to four. The geometry
 * is done by paper.js (MIT), which keeps curves as curves. Results come back as plain outlines
 * with outer edges and holes wound opposite ways, so they fill the same by either fill rule.
 * Open paths cannot enclose anything: they are handed back unchanged, after the result.
 */
import paper from 'paper/dist/paper-core'
import type { FillRule, Pt, Seg, VPath } from '../types.js'

/** How each side fills before it is combined. Font outlines and welded sets need `nonzero`. */
export interface BooleanRules {
  a?: FillRule
  b?: FillRule
}

type Operation = 'unite' | 'subtract' | 'intersect' | 'exclude'

let ready = false
function scope(): void {
  if (ready) return
  paper.setup(new paper.Size(1, 1))
  ready = true
}

const point = (p: Pt): paper.Point => new paper.Point(p[0], p[1])

/** One outline as a closed paper path that belongs to no project. */
export function toPaper(p: VPath): paper.Path {
  scope()
  const path = new paper.Path({ insert: false })
  path.moveTo(point(p.start))
  for (const s of p.segs) {
    if (s.t === 'line') path.lineTo(point(s.to))
    else path.cubicCurveTo(point(s.c1), point(s.c2), point(s.to))
  }
  path.closePath()
  return path
}

/** A paper path as a closed outline, or null when it has no edges. */
export function fromPaper(path: paper.Path): VPath | null {
  const curves = path.curves
  if (curves.length === 0) return null
  const pt = (p: paper.Point): Pt => [p.x, p.y]
  const segs: Seg[] = curves.map((c) =>
    c.isStraight()
      ? { t: 'line', to: pt(c.point2) }
      : { t: 'cubic', c1: pt(c.point1.add(c.handle1)), c2: pt(c.point2.add(c.handle2)), to: pt(c.point2) },
  )
  // The last curve of a closed path returns to the start; a VPath says that with `closed`.
  const last = segs.at(-1)
  const start = pt(curves[0].point1)
  if (last?.t === 'line' && Math.hypot(last.to[0] - start[0], last.to[1] - start[1]) < 1e-9) segs.pop()
  return segs.length ? { start, segs, closed: true } : null
}

const encloses = (p: VPath): boolean => p.closed && p.segs.length > 0

const compound = (paths: VPath[], rule: FillRule): paper.CompoundPath =>
  new paper.CompoundPath({ children: paths.map(toPaper), fillRule: rule, insert: false })

function combine(operation: Operation, a: VPath[], b: VPath[], rules: BooleanRules): VPath[] {
  const areaA = a.filter(encloses)
  const areaB = b.filter(encloses)
  const open = [...a, ...b].filter((p) => !encloses(p))
  if (areaA.length === 0 && areaB.length === 0) return open
  scope()
  const result = compound(areaA, rules.a ?? 'nonzero')[operation](compound(areaB, rules.b ?? 'nonzero'), {
    insert: false,
  })
  const parts = result instanceof paper.CompoundPath ? (result.children as paper.Path[]) : [result as paper.Path]
  const out = parts.map(fromPaper).filter((p): p is VPath => p !== null)
  return [...out, ...open]
}

/** Everything either set covers, as one shape. With one set, overlapping outlines merge. */
export const unite = (a: VPath[], b: VPath[] = [], rules: BooleanRules = {}): VPath[] => combine('unite', a, b, rules)

/** What `a` covers and `b` does not. A `b` inside `a` leaves a hole. */
export const subtract = (a: VPath[], b: VPath[], rules: BooleanRules = {}): VPath[] => combine('subtract', a, b, rules)

/** Only what both sets cover. Sets that do not overlap give nothing. */
export const intersect = (a: VPath[], b: VPath[], rules: BooleanRules = {}): VPath[] =>
  combine('intersect', a, b, rules)

/** What exactly one of the two sets covers. */
export const exclude = (a: VPath[], b: VPath[], rules: BooleanRules = {}): VPath[] => combine('exclude', a, b, rules)

/**
 * Merges overlapping closed outlines into the outline of their combined shape, so overlapping
 * letters mark as one piece. Holes (counters) are kept.
 */
export const weld = (paths: VPath[]): VPath[] => unite(paths)
