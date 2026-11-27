/** Ported from graphtec tests/shapes/primitives.test.ts; shapes are now centred on the origin. */
import { describe, expect, test } from 'vitest'
import type { Pt, VPath } from '../types.js'
import { ellipse, line, polygon, polyline, rectangle, roundedRect, shapePaths, star } from './primitives.js'

const pts = (p: VPath): Pt[] => [p.start, ...p.segs.map((s) => s.to)]
const box = (p: VPath) => {
  const xs = pts(p).map((q) => q[0])
  const ys = pts(p).map((q) => q[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

describe('primitives', () => {
  test('rectangle is centred on the origin with the given size', () => {
    const r = rectangle(40, 20)
    expect(r.closed).toBe(true)
    expect(box(r)).toEqual({ minX: -20, maxX: 20, minY: -10, maxY: 10 })
    expect(r.segs).toHaveLength(3)
  })

  test('rounded rectangle keeps its outer size and has four curved corners', () => {
    const r = roundedRect(40, 20, 5)
    const b = box(r)
    expect(b.maxX - b.minX).toBeCloseTo(40)
    expect(b.maxY - b.minY).toBeCloseTo(20)
    expect(b.minX + b.maxX).toBeCloseTo(0)
    expect(r.segs.filter((s) => s.t === 'cubic')).toHaveLength(4)
  })

  test('a corner radius larger than half the short side is clamped', () => {
    const r = roundedRect(40, 20, 50)
    expect(box(r).maxY - box(r).minY).toBeCloseTo(20)
  })

  test('a zero corner radius is a plain rectangle', () => {
    expect(roundedRect(40, 20, 0)).toEqual(rectangle(40, 20))
  })

  test('ellipse fits its box and is four curves', () => {
    const e = ellipse(30, 30)
    expect(e.segs).toHaveLength(4)
    for (const q of pts(e)) expect(Math.hypot(q[0], q[1])).toBeCloseTo(15, 5)
  })

  test('polygon has the requested number of sides and fits its diameter', () => {
    const p = polygon(6, 40)
    expect(p.segs).toHaveLength(5)
    expect(p.closed).toBe(true)
    for (const q of pts(p)) expect(Math.hypot(q[0], q[1])).toBeCloseTo(20)
    expect(p.start[0]).toBeCloseTo(0)
    expect(p.start[1]).toBeCloseTo(20)
  })

  test('polygon refuses fewer than three sides', () => {
    expect(() => polygon(2, 10)).toThrow()
  })

  test('star has two vertices per point', () => {
    const s = star(5, 40, 0.5)
    expect(pts(s)).toHaveLength(10)
    expect(s.closed).toBe(true)
    expect(Math.hypot(pts(s)[1]?.[0] ?? 0, pts(s)[1]?.[1] ?? 0)).toBeCloseTo(10)
  })

  test('sizes must be positive', () => {
    expect(() => rectangle(0, 10)).toThrow()
    expect(() => ellipse(10, -1)).toThrow()
    expect(() => star(5, Number.NaN, 0.5)).toThrow()
  })

  test('a line runs through the origin, half each way', () => {
    expect(line(10, -4)).toEqual({ start: [-5, 2], segs: [{ t: 'line', to: [5, -2] }], closed: false })
    expect(() => line(0, 0)).toThrow()
  })

  test('a polyline is moved so its box is centred on the origin', () => {
    const p = polyline(
      [
        [10, 10],
        [30, 10],
        [30, 20],
      ],
      false,
    )
    expect(pts(p)).toEqual([
      [-10, -5],
      [10, -5],
      [10, 5],
    ])
    expect(p.closed).toBe(false)
    expect(() => polyline([[0, 0]], false)).toThrow()
  })
})

describe('shapePaths', () => {
  test('builds the outline for every shape kind', () => {
    expect(shapePaths({ kind: 'rect', w_mm: 4, h_mm: 2 })).toEqual([rectangle(4, 2)])
    expect(shapePaths({ kind: 'rounded_rect', w_mm: 4, h_mm: 2, radius_mm: 0.5 })).toEqual([roundedRect(4, 2, 0.5)])
    expect(shapePaths({ kind: 'ellipse', w_mm: 4, h_mm: 2 })).toEqual([ellipse(4, 2)])
    expect(shapePaths({ kind: 'polygon', sides: 5, diameter_mm: 8 })).toEqual([polygon(5, 8)])
    expect(shapePaths({ kind: 'star', points: 5, diameter_mm: 8, inner_ratio: 0.4 })).toEqual([star(5, 8, 0.4)])
    expect(shapePaths({ kind: 'line', dx_mm: 4, dy_mm: 2 })).toEqual([line(4, 2)])
    const points: Pt[] = [
      [0, 0],
      [2, 0],
      [2, 2],
    ]
    expect(shapePaths({ kind: 'polyline', points, closed: true })).toEqual([polyline(points, true)])
  })
})
