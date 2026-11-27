/** Boxes around points and outlines. Pure. */
import { apply, identity, isIdentity } from './matrix.js'
import type { Box, Matrix, Pt, VPath } from './types.js'

export const growBox = (box: Box | null, p: Pt): Box =>
  box
    ? {
        minX: Math.min(box.minX, p[0]),
        minY: Math.min(box.minY, p[1]),
        maxX: Math.max(box.maxX, p[0]),
        maxY: Math.max(box.maxY, p[1]),
      }
    : { minX: p[0], minY: p[1], maxX: p[0], maxY: p[1] }

export function unionBox(a: Box | null, b: Box | null): Box | null {
  if (!a || !b) return a ?? b
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  }
}

export const boxCenter = (box: Box): Pt => [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]

export const boxSize = (box: Box): Pt => [box.maxX - box.minX, box.maxY - box.minY]

/** Where one coordinate of a cubic turns round, as values of t strictly between 0 and 1. */
function turns(p0: number, p1: number, p2: number, p3: number): number[] {
  // The derivative is a*t^2 + b*t + c, up to a constant factor.
  const a = -p0 + 3 * p1 - 3 * p2 + p3
  const b = 2 * (p0 - 2 * p1 + p2)
  const c = p1 - p0
  const inside = (t: number) => t > 0 && t < 1
  if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : [-c / b].filter(inside)
  const disc = b * b - 4 * a * c
  if (disc < 0) return []
  const root = Math.sqrt(disc)
  return [(-b + root) / (2 * a), (-b - root) / (2 * a)].filter(inside)
}

function cubicAt(p0: Pt, c1: Pt, c2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return [a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1]]
}

/** The box of the outlines after `m`, or null when there are none. */
export function pathBounds(paths: VPath[], m: Matrix = identity()): Box | null {
  // A curve under an affine matrix is the curve through the moved points, so move first.
  const at = isIdentity(m) ? (p: Pt) => p : (p: Pt) => apply(m, p)
  let box: Box | null = null
  for (const path of paths) {
    let pos = at(path.start)
    box = growBox(box, pos)
    for (const seg of path.segs) {
      const to = at(seg.to)
      box = growBox(box, to)
      if (seg.t === 'cubic') {
        const c1 = at(seg.c1)
        const c2 = at(seg.c2)
        const ts = [...turns(pos[0], c1[0], c2[0], to[0]), ...turns(pos[1], c1[1], c2[1], to[1])]
        for (const t of ts) box = growBox(box, cubicAt(pos, c1, c2, to, t))
      }
      pos = to
    }
  }
  return box
}
