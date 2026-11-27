import { describe, expect, test } from 'vitest'
import { apply } from '../matrix.js'
import type { Pt } from '../types.js'
import { circularArray, gridArray } from './array.js'

const close = (got: Pt, want: Pt): void => {
  expect(got[0]).toBeCloseTo(want[0], 9)
  expect(got[1]).toBeCloseTo(want[1], 9)
}

describe('gridArray', () => {
  test('3 by 2: six moves, row by row, the first staying put', () => {
    const out = gridArray({ cols: 3, rows: 2, dx_mm: 12, dy_mm: -8 })
    expect(out).toEqual([
      [1, 0, 0, 1, 0, 0],
      [1, 0, 0, 1, 12, 0],
      [1, 0, 0, 1, 24, 0],
      [1, 0, 0, 1, 0, -8],
      [1, 0, 0, 1, 12, -8],
      [1, 0, 0, 1, 24, -8],
    ])
  })

  test('one by one is the original alone', () => {
    expect(gridArray({ cols: 1, rows: 1, dx_mm: 5, dy_mm: 5 })).toEqual([[1, 0, 0, 1, 0, 0]])
  })

  test('refuses counts that are not whole and positive, and steps that are not numbers', () => {
    expect(() => gridArray({ cols: 0, rows: 2, dx_mm: 1, dy_mm: 1 })).toThrow()
    expect(() => gridArray({ cols: 2.5, rows: 2, dx_mm: 1, dy_mm: 1 })).toThrow()
    expect(() => gridArray({ cols: 2, rows: 2, dx_mm: NaN, dy_mm: 1 })).toThrow()
  })
})

describe('circularArray', () => {
  // The original is at the origin; the circle's centre is one radius away, opposite the start angle.
  test('six round a full circle: 60 degrees apart on the circle, the first staying put', () => {
    const out = circularArray({ count: 6, radius_mm: 10, start_deg: 0, sweep_deg: 360, rotate_items: false })
    expect(out).toHaveLength(6)
    expect(out[0]).toEqual([1, 0, 0, 1, 0, 0])
    const centre: Pt = [-10, 0]
    out.forEach((m, k) => {
      const a = (k * 60 * Math.PI) / 180
      close(apply(m, [0, 0]), [centre[0] + 10 * Math.cos(a), centre[1] + 10 * Math.sin(a)])
      // Not turned: a point beside the item stays beside it the same way
      close(apply(m, [1, 0]), [centre[0] + 10 * Math.cos(a) + 1, centre[1] + 10 * Math.sin(a)])
    })
  })

  test('turning the items keeps the same side facing the centre', () => {
    const out = circularArray({ count: 6, radius_mm: 10, start_deg: 0, sweep_deg: 360, rotate_items: true })
    const centre: Pt = [-10, 0]
    out.forEach((m, k) => {
      const a = (k * 60 * Math.PI) / 180
      // The point 1 mm further out along the radius stays 1 mm further out
      close(apply(m, [1, 0]), [centre[0] + 11 * Math.cos(a), centre[1] + 11 * Math.sin(a)])
    })
  })

  test('part of a circle puts the first and last at the ends of the sweep', () => {
    const out = circularArray({ count: 3, radius_mm: 5, start_deg: 90, sweep_deg: 180, rotate_items: false })
    // Centre is 5 below the original; the copies sit at 90, 180 and 270 degrees
    close(apply(out[0], [0, 0]), [0, 0])
    close(apply(out[1], [0, 0]), [-5, -5])
    close(apply(out[2], [0, 0]), [0, -10])
  })

  test('refuses a count below one and a radius that is not positive', () => {
    const base = { count: 4, radius_mm: 10, start_deg: 0, sweep_deg: 360, rotate_items: false }
    expect(() => circularArray({ ...base, count: 0 })).toThrow()
    expect(() => circularArray({ ...base, radius_mm: 0 })).toThrow()
    expect(() => circularArray({ ...base, sweep_deg: Infinity })).toThrow()
  })
})
