/**
 * The order outlines are marked in, and straight steps for showing that order on screen.
 *
 * Ported from graphtec `src/job/order.ts`. The server decides the real run order; the editor uses
 * this for its preview and for anything that must agree with "inner shapes first, then nearest".
 */
import type { Pt, VPath } from '../types.js'

type Box = { minX: number; minY: number; maxX: number; maxY: number }

function boxOf(path: VPath): Box {
  const b: Box = { minX: path.start[0], minY: path.start[1], maxX: path.start[0], maxY: path.start[1] }
  const add = (p: Pt) => {
    b.minX = Math.min(b.minX, p[0])
    b.maxX = Math.max(b.maxX, p[0])
    b.minY = Math.min(b.minY, p[1])
    b.maxY = Math.max(b.maxY, p[1])
  }
  for (const s of path.segs) {
    if (s.t === 'cubic') {
      add(s.c1)
      add(s.c2)
    }
    add(s.to)
  }
  return b
}

const contains = (outer: Box, inner: Box) =>
  outer.minX <= inner.minX &&
  outer.minY <= inner.minY &&
  outer.maxX >= inner.maxX &&
  outer.maxY >= inner.maxY &&
  (outer.minX < inner.minX || outer.minY < inner.minY || outer.maxX > inner.maxX || outer.maxY > inner.maxY)

const dist2 = (a: Pt, b: Pt) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2

/** Where the beam is after marking the path. */
export const endOf = (path: VPath): Pt => (path.closed ? path.start : (path.segs.at(-1)?.to ?? path.start))

/**
 * Run order: anything lying inside another shape goes before that shape (so an outer cut does not
 * free the material first), and among the shapes that may go next, the nearest one does.
 * `from` is where the beam is beforehand.
 */
export function orderPaths(paths: VPath[], from: Pt = [0, 0]): VPath[] {
  const boxes = paths.map(boxOf)
  // Containment is worked out once. Taking a shape releases the shapes around it.
  const containers: number[][] = paths.map(() => [])
  const blocked = new Uint32Array(paths.length)
  for (let outer = 0; outer < paths.length; outer++) {
    for (let inner = 0; inner < paths.length; inner++) {
      if (outer !== inner && contains(boxes[outer], boxes[inner])) {
        containers[inner].push(outer)
        blocked[outer] += 1
      }
    }
  }
  const left = new Set(paths.map((_, i) => i))
  const out: VPath[] = []
  let pos: Pt = from
  while (left.size > 0) {
    let best = -1
    let bestD = Infinity
    for (const i of left) {
      if (blocked[i] > 0) continue
      const d = dist2(pos, paths[i].start)
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    // Containment has no loops, so something is always free; this only guards against bad numbers.
    if (best < 0) best = left.values().next().value ?? 0
    left.delete(best)
    for (const outer of containers[best]) blocked[outer] -= 1
    out.push(paths[best])
    pos = endOf(paths[best])
  }
  return out
}

export type PreviewStep = { kind: 'travel' | 'mark'; from: Pt; to: Pt; path: number }

const CHORDS = 16

function cubicAt(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return [a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1]]
}

/** Straight-line steps for drawing the run on screen. Curves are approximated here only. */
export function previewSteps(paths: VPath[]): PreviewStep[] {
  const steps: PreviewStep[] = []
  let pos: Pt = [0, 0]
  paths.forEach((path, i) => {
    if (pos[0] !== path.start[0] || pos[1] !== path.start[1]) {
      steps.push({ kind: 'travel', from: pos, to: path.start, path: i })
    }
    pos = path.start
    for (const s of path.segs) {
      if (s.t === 'line') {
        steps.push({ kind: 'mark', from: pos, to: s.to, path: i })
      } else {
        let prev = pos
        for (let k = 1; k <= CHORDS; k++) {
          const p = k === CHORDS ? s.to : cubicAt(pos, s.c1, s.c2, s.to, k / CHORDS)
          steps.push({ kind: 'mark', from: prev, to: p, path: i })
          prev = p
        }
      }
      pos = s.to
    }
    if (path.closed && (pos[0] !== path.start[0] || pos[1] !== path.start[1])) {
      steps.push({ kind: 'mark', from: pos, to: path.start, path: i })
      pos = path.start
    }
  })
  return steps
}
