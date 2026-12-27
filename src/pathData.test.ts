/** Writing outlines as SVG path data: the reverse of parsePathData. */
import { describe, expect, test } from 'vitest'
import { ellipse, rectangle } from './geom/primitives.js'
import { pathData } from './pathData.js'
import { parsePathData } from './svgPath.js'
import type { VPath } from './types.js'

describe('pathData', () => {
  test('lines, curves and closing are written with absolute commands', () => {
    const p: VPath = { start: [0, 0], closed: true, segs: [{ t: 'line', to: [10, 0] }, { t: 'cubic', c1: [10, 5], c2: [5, 10], to: [0, 10] }] }
    expect(pathData([p])).toBe('M0,0L10,0C10,5 5,10 0,10Z')
  })

  test('an open path is left open, and several paths follow one another', () => {
    const open: VPath = { start: [1, 2], closed: false, segs: [{ t: 'line', to: [3, 4] }] }
    expect(pathData([open, open])).toBe('M1,2L3,4M1,2L3,4')
    expect(pathData([])).toBe('')
  })

  test('numbers are rounded to the places asked for, with no trailing zeros and no minus zero', () => {
    const p: VPath = { start: [1 / 3, -0.00001], closed: false, segs: [{ t: 'line', to: [2.5, 1e-9] }] }
    expect(pathData([p])).toBe('M0.3333,0L2.5,0')
    expect(pathData([p], { places: 1 })).toBe('M0.3,0L2.5,0')
  })

  test('y can be turned over, for outlines kept y up and drawn y down', () => {
    const p: VPath = { start: [0, 10], closed: false, segs: [{ t: 'cubic', c1: [1, 9], c2: [2, 8], to: [3, 7] }] }
    expect(pathData([p], { flipY: true })).toBe('M0,-10C1,-9 2,-8 3,-7')
  })

  test('what is written reads back as the same outlines', () => {
    const paths = [rectangle(10, 4), ellipse(6, 3)]
    expect(parsePathData(pathData(paths, { places: 9 })).paths).toEqual(
      paths.map((p) => ({ ...p, start: p.start.map((n) => +n.toFixed(9)), segs: p.segs.map((s) => (s.t === 'line' ? { t: 'line', to: s.to.map((n) => +n.toFixed(9)) } : { t: 'cubic', c1: s.c1.map((n) => +n.toFixed(9)), c2: s.c2.map((n) => +n.toFixed(9)), to: s.to.map((n) => +n.toFixed(9)) })) })),
    )
  })

  test('a point that is not a number is refused', () => {
    const bad: VPath = { start: [0, Number.NaN], closed: false, segs: [] }
    expect(() => pathData([bad])).toThrow('An outline has a point that is not a number.')
  })

  test('the places asked for must be a whole number from 0 to 12', () => {
    const p: VPath = { start: [1, 2], closed: false, segs: [] }
    expect(pathData([p], { places: 0 })).toBe('M1,2')
    expect(pathData([p], { places: 12 })).toBe('M1,2')
    for (const places of [309, 13, -1, 2.5, Number.NaN]) {
      expect(() => pathData([p], { places })).toThrow('Decimal places must be a whole number from 0 to 12.')
    }
  })

  test('a number too large to round is written whole, never as something that is not a number', () => {
    const p: VPath = { start: [1e306, -1e306], closed: false, segs: [] }
    expect(pathData([p])).toBe('M1e+306,-1e+306')
  })
})

describe('parsePathData on long runs', () => {
  test('a long run of points after one command is read in time that grows with its length, not its square', () => {
    // One L followed by many points, as programs write a polyline. Counting what is left of the run
    // again for every point took minutes on a path a laser job can easily hold.
    const points = 20_000
    const d = 'M0 0L' + Array.from({ length: points }, (_, i) => `${i} ${i % 7}`).join(' ')
    const before = performance.now()
    const read = parsePathData(d)
    expect(read.complete).toBe(true)
    expect(read.paths[0]!.segs).toHaveLength(points)
    expect(performance.now() - before).toBeLessThan(2000)
  }, 20_000)
})
