/** Curves to straight points: how close the points stay to the true curve, and how many it takes. */
import { describe, expect, test } from 'vitest'
import type { VPath } from '../types.js'
import { flatten } from './flatten.js'
import { ellipse, rectangle } from './primitives.js'

describe('flatten', () => {
  test('straight segments pass through untouched', () => {
    const open: VPath = {
      start: [0, 0],
      closed: false,
      segs: [
        { t: 'line', to: [5, 0] },
        { t: 'line', to: [5, 5] },
      ],
    }
    expect(flatten(open)).toEqual([
      [0, 0],
      [5, 0],
      [5, 5],
    ])
  })

  test('a closed outline is a ring without its first point repeated', () => {
    expect(flatten(rectangle(4, 2))).toHaveLength(4)
    const ring = flatten(ellipse(40, 40))
    expect(ring[0]).toEqual([20, 0])
    expect(ring.at(-1)).not.toEqual([20, 0])
  })

  test('points on a circle stay within the tolerance of the true curve', () => {
    for (const tol of [0.5, 0.01]) {
      const ring = flatten(ellipse(40, 40), tol)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % ring.length]
        const mid = Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        // The four-curve circle is itself within 0.03 % of round.
        expect(20 - mid).toBeLessThan(tol + 20 * 0.0003)
        expect(Math.hypot(a[0], a[1])).toBeCloseTo(20, 1)
      }
    }
  })

  test('a finer tolerance takes more points, and a flat curve takes none extra', () => {
    expect(flatten(ellipse(40, 40), 0.01).length).toBeGreaterThan(flatten(ellipse(40, 40), 0.5).length)
    const flat: VPath = { start: [0, 0], closed: false, segs: [{ t: 'cubic', c1: [1, 0], c2: [2, 0], to: [3, 0] }] }
    expect(flatten(flat)).toEqual([
      [0, 0],
      [3, 0],
    ])
  })

  test('a curve that ends where it starts is still followed', () => {
    const loop: VPath = {
      start: [0, 0],
      closed: false,
      segs: [{ t: 'cubic', c1: [10, 10], c2: [-10, 10], to: [0, 0] }],
    }
    expect(flatten(loop).length).toBeGreaterThan(4)
  })

  test('the tolerance must be a positive number', () => {
    expect(() => flatten(rectangle(1, 1), 0)).toThrow()
  })
})
