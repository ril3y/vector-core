import { describe, expect, test } from 'vitest'
import { snapDelta, snapPoint } from './snap.js'

const on = (grid_mm: number) => ({ grid_mm, snap: true })

describe('snapPoint', () => {
  test('rounds to the nearest grid line', () => {
    expect(snapPoint([1.4, 2.6], on(1))).toEqual([1, 3])
    expect(snapPoint([7.4, 12.6], on(5))).toEqual([5, 15])
  })

  test('negative coordinates round to the nearest line too, not towards zero', () => {
    expect(snapPoint([-1.4, -1.6], on(1))).toEqual([-1, -2])
    expect(snapPoint([-7.4, -7.6], on(5))).toEqual([-5, -10])
  })

  test('a half way point goes away from zero on both sides of the origin', () => {
    expect(snapPoint([2.5, -2.5], on(1))).toEqual([3, -3])
    expect(snapPoint([0.5, -0.5], on(1))).toEqual([1, -1])
  })

  test('never gives minus zero', () => {
    const [x, y] = snapPoint([-0.2, -0.0001], on(1))
    expect(Object.is(x, 0)).toBe(true)
    expect(Object.is(y, 0)).toBe(true)
  })

  test('a fine grid gives tidy numbers', () => {
    expect(snapPoint([0.31, -0.69], on(0.1))).toEqual([0.3, -0.7])
    expect(snapPoint([-12.349, 3.351], on(0.05))).toEqual([-12.35, 3.35])
  })

  test('off, or with no usable grid, the point comes back as it was', () => {
    expect(snapPoint([1.4, -2.6], { grid_mm: 1, snap: false })).toEqual([1.4, -2.6])
    expect(snapPoint([1.4, -2.6], on(0))).toEqual([1.4, -2.6])
    expect(snapPoint([1.4, -2.6], on(NaN))).toEqual([1.4, -2.6])
  })
})

describe('snapDelta', () => {
  test('moves the anchor onto the grid, so an item off the grid lands on it', () => {
    // The corner is at -3.3, 2.2 and is dragged by 1.1, 1.1: nearest lines are -2 and 3
    const [dx, dy] = snapDelta([1.1, 1.1], [-3.3, 2.2], on(1))
    expect(dx).toBeCloseTo(1.3, 9)
    expect(dy).toBeCloseTo(0.8, 9)
  })

  test('with no anchor the distance itself is rounded', () => {
    expect(snapDelta([-1.4, 2.6], null, on(1))).toEqual([-1, 3])
  })

  test('off, the distance comes back as it was', () => {
    expect(snapDelta([1.1, 1.1], [-3.3, 2.2], { grid_mm: 1, snap: false })).toEqual([1.1, 1.1])
  })
})
