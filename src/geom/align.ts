/**
 * Lining boxes up and spacing them out. Pure: boxes in, one move per box out, in the same order.
 *
 * Boxes are field millimetres with Y up, so `top` is the larger Y. The caller applies each move
 * to the item the box belongs to.
 */
import { translate } from '../matrix.js'
import type { Box, Matrix } from '../types.js'

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'
/** What to line up on: the box around everything chosen, or the lens field. */
export type AlignTo = 'selection' | 'field'
export type Axis = 'h' | 'v'

const HORIZONTAL: readonly AlignMode[] = ['left', 'hcenter', 'right']
const CENTRES: readonly AlignMode[] = ['hcenter', 'vcenter']

/** The coordinate of a box that a mode lines up. */
function edge(box: Box, mode: AlignMode): number {
  switch (mode) {
    case 'left':
      return box.minX
    case 'hcenter':
      return (box.minX + box.maxX) / 2
    case 'right':
      return box.maxX
    case 'top':
      return box.maxY
    case 'vcenter':
      return (box.minY + box.maxY) / 2
    case 'bottom':
      return box.minY
  }
}

const around = (boxes: Box[]): Box => ({
  minX: Math.min(...boxes.map((b) => b.minX)),
  minY: Math.min(...boxes.map((b) => b.minY)),
  maxX: Math.max(...boxes.map((b) => b.maxX)),
  maxY: Math.max(...boxes.map((b) => b.maxY)),
})

/** True when a mode can be used: a field edge needs the field's size, its centre does not. */
export const canAlign = (mode: AlignMode, to: AlignTo, field: Box | null): boolean =>
  to === 'selection' || field !== null || CENTRES.includes(mode)

/**
 * The move that lines each box up. `selection` uses the box around them all; `field` uses the
 * lens field, whose centre is the origin. With no `field` box only the centre is known, so the
 * edge modes move nothing.
 */
export function align(boxes: Box[], mode: AlignMode, to: AlignTo, field: Box | null = null): Matrix[] {
  if (boxes.length === 0) return []
  if (!canAlign(mode, to, field)) return boxes.map(() => translate(0, 0))
  const target = to === 'selection' ? edge(around(boxes), mode) : field ? edge(field, mode) : 0
  return boxes.map((box) => {
    const by = target - edge(box, mode) + 0
    return HORIZONTAL.includes(mode) ? translate(by, 0) : translate(0, by)
  })
}

/**
 * The moves that make the gaps between neighbours equal along an axis. The two outermost boxes
 * stay where they are; fewer than three boxes are left alone.
 */
export function distribute(boxes: Box[], axis: Axis): Matrix[] {
  const out = boxes.map(() => translate(0, 0))
  if (boxes.length < 3) return out
  const lo = (b: Box): number => (axis === 'h' ? b.minX : b.minY)
  const hi = (b: Box): number => (axis === 'h' ? b.maxX : b.maxY)
  const order = boxes.map((_, i) => i).sort((a, b) => lo(boxes[a]) + hi(boxes[a]) - lo(boxes[b]) - hi(boxes[b]))
  const first = boxes[order[0]]
  const last = boxes[order[order.length - 1]]
  const filled = boxes.reduce((sum, b) => sum + hi(b) - lo(b), 0)
  const gap = (hi(last) - lo(first) - filled) / (boxes.length - 1)
  let at = hi(first) + gap
  for (const i of order.slice(1, -1)) {
    const by = at - lo(boxes[i]) + 0
    out[i] = axis === 'h' ? translate(by, 0) : translate(0, by)
    at += hi(boxes[i]) - lo(boxes[i]) + gap
  }
  return out
}
