/**
 * Arrays: the transforms that put copies of something in a grid or round a circle. Pure.
 *
 * Every transform is about the middle of what is copied (take that as the origin), and the first
 * is always the identity: the original stays where it is and the others are its copies.
 */
import { multiply, rotate, translate } from '../matrix.js'
import type { Matrix } from '../types.js'

export interface GridArraySpec {
  cols: number
  rows: number
  /** From one column to the next, and one row to the next. Negative steps go left or down. */
  dx_mm: number
  dy_mm: number
}

export interface CircularArraySpec {
  count: number
  radius_mm: number
  /** Where on the circle the original sits, anticlockwise from the right. */
  start_deg: number
  /** How much of the circle the copies cover. 360 spaces them all the way round. */
  sweep_deg: number
  /** Turn each copy so the same side keeps facing the centre. */
  rotate_items: boolean
}

/** The most copies one array may make: a slip of the finger must not freeze the page. */
export const MAX_ARRAY_ITEMS = 2000

function count(n: number, what: string): void {
  if (!Number.isInteger(n) || n < 1) throw new Error(`${what} must be a whole number, 1 or more.`)
}
function finite(...values: number[]): void {
  if (values.some((v) => !Number.isFinite(v))) throw new Error('Array sizes must be numbers.')
}
function limit(n: number): void {
  if (n > MAX_ARRAY_ITEMS) throw new Error(`An array makes at most ${MAX_ARRAY_ITEMS} items.`)
}

/** Row by row: `cols * rows` moves, the first row first. */
export function gridArray(spec: GridArraySpec): Matrix[] {
  count(spec.cols, 'Columns')
  count(spec.rows, 'Rows')
  finite(spec.dx_mm, spec.dy_mm)
  limit(spec.cols * spec.rows)
  const out: Matrix[] = []
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) out.push(translate(c * spec.dx_mm + 0, r * spec.dy_mm + 0))
  }
  return out
}

/**
 * Round a circle whose centre is one radius from the original, on the side away from
 * `start_deg`. A full sweep divides the circle by `count`; a part sweep puts the first and last
 * copies at its two ends.
 */
export function circularArray(spec: CircularArraySpec): Matrix[] {
  count(spec.count, 'The count')
  finite(spec.radius_mm, spec.start_deg, spec.sweep_deg)
  if (!(spec.radius_mm > 0)) throw new Error('The radius must be more than 0.')
  limit(spec.count)
  const full = Math.abs(spec.sweep_deg) >= 360
  const step = spec.count === 1 ? 0 : spec.sweep_deg / (full ? spec.count : spec.count - 1)
  const on = (deg: number): [number, number] => {
    const rad = (deg * Math.PI) / 180
    return [spec.radius_mm * Math.cos(rad), spec.radius_mm * Math.sin(rad)]
  }
  const [x0, y0] = on(spec.start_deg)
  const out: Matrix[] = []
  for (let k = 0; k < spec.count; k++) {
    if (k === 0) {
      out.push(translate(0, 0))
      continue
    }
    const [x, y] = on(spec.start_deg + k * step)
    const move = translate(x - x0, y - y0)
    out.push(spec.rotate_items ? multiply(move, rotate(k * step)) : move)
  }
  return out
}
