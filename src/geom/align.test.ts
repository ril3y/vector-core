import { describe, expect, test } from 'vitest'
import { apply } from '../matrix.js'
import type { Box, Matrix } from '../types.js'
import { align, distribute } from './align.js'
import type { AlignMode } from './align.js'

const box = (minX: number, minY: number, w: number, h: number): Box => ({ minX, minY, maxX: minX + w, maxY: minY + h })

/** A 10 by 4, a 20 by 10 and a 6 by 6, none lined up with another. */
const three = (): Box[] => [box(0, 0, 10, 4), box(30, 20, 20, 10), box(-40, -15, 6, 6)]

const moved = (b: Box, m: Matrix): Box => {
  const [minX, minY] = apply(m, [b.minX, b.minY])
  const [maxX, maxY] = apply(m, [b.maxX, b.maxY])
  return { minX, minY, maxX, maxY }
}
const after = (boxes: Box[], deltas: Matrix[]): Box[] => boxes.map((b, i) => moved(b, deltas[i]))

const edge: Record<AlignMode, (b: Box) => number> = {
  left: (b) => b.minX,
  hcenter: (b) => (b.minX + b.maxX) / 2,
  right: (b) => b.maxX,
  top: (b) => b.maxY,
  vcenter: (b) => (b.minY + b.maxY) / 2,
  bottom: (b) => b.minY,
}
/** Where each mode puts things for the three boxes together (-40..50 by -15..30). */
const SELECTION: Record<AlignMode, number> = { left: -40, hcenter: 5, right: 50, top: 30, vcenter: 7.5, bottom: -15 }
/** And for a 100 mm field centred on the origin. */
const FIELD: Record<AlignMode, number> = { left: -50, hcenter: 0, right: 50, top: 50, vcenter: 0, bottom: -50 }
const field: Box = { minX: -50, minY: -50, maxX: 50, maxY: 50 }
const MODES = Object.keys(edge) as AlignMode[]

describe('align', () => {
  test.each(MODES)('%s to the selection', (mode) => {
    const boxes = three()
    const deltas = align(boxes, mode, 'selection')
    expect(deltas).toHaveLength(3)
    for (const b of after(boxes, deltas)) expect(edge[mode](b)).toBeCloseTo(SELECTION[mode], 9)
  })

  test.each(MODES)('%s to the field', (mode) => {
    const boxes = three()
    for (const b of after(boxes, align(boxes, mode, 'field', field))) expect(edge[mode](b)).toBeCloseTo(FIELD[mode], 9)
  })

  test('only moves along the axis asked for, and never turns or sizes', () => {
    const boxes = three()
    for (const m of align(boxes, 'left', 'selection')) expect([m[0], m[1], m[2], m[3], m[5]]).toEqual([1, 0, 0, 1, 0])
    for (const m of align(boxes, 'top', 'field', field)) expect([m[0], m[1], m[2], m[3], m[4]]).toEqual([1, 0, 0, 1, 0])
  })

  test('with no field size, the centre is still the origin and the edges are left alone', () => {
    const boxes = three()
    for (const b of after(boxes, align(boxes, 'hcenter', 'field'))) expect(edge.hcenter(b)).toBeCloseTo(0, 9)
    expect(align(boxes, 'left', 'field')).toEqual(boxes.map(() => [1, 0, 0, 1, 0, 0]))
  })

  test('nothing to align gives nothing', () => {
    expect(align([], 'left', 'selection')).toEqual([])
  })
})

describe('distribute', () => {
  const gaps = (boxes: Box[], axis: 'h' | 'v'): number[] => {
    const lo = (b: Box) => (axis === 'h' ? b.minX : b.minY)
    const hi = (b: Box) => (axis === 'h' ? b.maxX : b.maxY)
    const sorted = [...boxes].sort((a, b) => lo(a) - lo(b))
    return sorted.slice(1).map((b, i) => lo(b) - hi(sorted[i]))
  }

  test('makes the gaps across equal and keeps the outer two where they are', () => {
    const boxes = [box(0, 0, 10, 5), box(12, 40, 4, 5), box(50, -3, 20, 5), box(80, 9, 10, 5)]
    const deltas = distribute(boxes, 'h')
    const out = after(boxes, deltas)
    const g = gaps(out, 'h')
    // 90 across, 44 of it boxes: three gaps of 46 / 3
    for (const gap of g) expect(gap).toBeCloseTo(46 / 3, 9)
    expect(deltas[0]).toEqual([1, 0, 0, 1, 0, 0])
    expect(deltas[3]).toEqual([1, 0, 0, 1, 0, 0])
    for (const m of deltas) expect(m[5]).toBe(0)
  })

  test('works down the page whatever order the boxes come in', () => {
    const boxes = [box(0, 50, 5, 10), box(0, 0, 5, 10), box(0, 12, 5, 6)]
    const out = after(boxes, distribute(boxes, 'v'))
    const g = gaps(out, 'v')
    expect(g[0]).toBeCloseTo(g[1], 9)
    expect(g[0]).toBeCloseTo(17, 9)
    expect(out[0].maxY).toBe(60)
    expect(out[1].minY).toBe(0)
  })

  test('fewer than three boxes are left alone', () => {
    const boxes = [box(0, 0, 1, 1), box(5, 0, 1, 1)]
    expect(distribute(boxes, 'h')).toEqual([
      [1, 0, 0, 1, 0, 0],
      [1, 0, 0, 1, 0, 0],
    ])
  })
})
