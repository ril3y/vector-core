/**
 * 2D affine matrix maths for item transforms.
 *
 * A matrix is `[a, b, c, d, e, f]` with `x' = a*x + c*y + e` and `y' = b*x + d*y + f` (the SVG and
 * canvas order). Y is up, so a positive rotation turns anticlockwise. Everything returns a new
 * matrix.
 */
import type { Matrix, Pt } from './types.js'

/** Turns the `-0` that falls out of products into `0`, so matrices compare and serialise cleanly. */
const tidy = (m: Matrix): Matrix => [m[0] + 0, m[1] + 0, m[2] + 0, m[3] + 0, m[4] + 0, m[5] + 0]

export const identity = (): Matrix => [1, 0, 0, 1, 0, 0]

export const isIdentity = (m: Matrix): boolean =>
  m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0

/** The matrix that applies `b` first, then `a`: `apply(multiply(a, b), p)` is `apply(a, apply(b, p))`. */
export function multiply(a: Matrix, b: Matrix): Matrix {
  return tidy([
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ])
}

export const determinant = (m: Matrix): number => m[0] * m[3] - m[1] * m[2]

/** Throws for a matrix that flattens everything onto a line or a point: it cannot be undone. */
export function invert(m: Matrix): Matrix {
  const det = determinant(m)
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) throw new Error('This transform cannot be reversed.')
  const [a, b, c, d, e, f] = m
  return tidy([d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det])
}

export const translate = (tx: number, ty: number): Matrix => [1, 0, 0, 1, tx, ty]

export const scale = (sx: number, sy: number = sx): Matrix => [sx, 0, 0, sy, 0, 0]

/** Anticlockwise turn in degrees about the origin. Quarter turns are exact. */
export function rotate(deg: number): Matrix {
  const turn = ((deg % 360) + 360) % 360
  if (turn % 90 === 0) {
    const cos = [1, 0, -1, 0][turn / 90] ?? 1
    const sin = [0, 1, 0, -1][turn / 90] ?? 0
    return tidy([cos, sin, -sin, cos, 0, 0])
  }
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return [cos, sin, -sin, cos, 0, 0]
}

/** `m` done around `center` in place of the origin, so that point stays where it is. */
export const about = (m: Matrix, center: Pt): Matrix =>
  multiply(translate(center[0], center[1]), multiply(m, translate(-center[0], -center[1])))

export const apply = (m: Matrix, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]

/** A matrix as move, turn, skew and scale: `translate * rotate * skewX * scale`. */
export interface Decomposed {
  translate: Pt
  rotation_deg: number
  scale_x: number
  /** Negative when the matrix mirrors. */
  scale_y: number
  skew_deg: number
}

export function decompose(m: Matrix): Decomposed {
  const [a, b, c, d, e, f] = m
  const sx = Math.hypot(a, b)
  if (sx < 1e-12) {
    return { translate: [e, f], rotation_deg: 0, scale_x: 0, scale_y: Math.hypot(c, d), skew_deg: 0 }
  }
  const sy = determinant(m) / sx
  const shear = (a * c + b * d) / sx
  return {
    translate: [e, f],
    rotation_deg: (Math.atan2(b, a) * 180) / Math.PI,
    scale_x: sx,
    scale_y: sy,
    skew_deg: Math.abs(sy) < 1e-12 ? 0 : (Math.atan2(shear, sy) * 180) / Math.PI,
  }
}

/** The inverse of `decompose`. */
export function compose(d: Decomposed): Matrix {
  const skew: Matrix = [1, 0, Math.tan((d.skew_deg * Math.PI) / 180), 1, 0, 0]
  const local = multiply(rotate(d.rotation_deg), multiply(skew, scale(d.scale_x, d.scale_y)))
  return multiply(translate(d.translate[0], d.translate[1]), local)
}

export const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) && value.length === 6 && value.every((v) => typeof v === 'number' && Number.isFinite(v))
