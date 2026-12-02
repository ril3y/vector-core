/** Growing and shrinking closed outlines by a distance. */
import { describe, expect, test } from 'vitest'
import { pathBounds } from '../bounds.js'
import type { Pt, VPath } from '../types.js'
import { offset, strokeOutline } from './offset.js'
import { ellipse, rectangle } from './primitives.js'

const shift = (p: VPath, dx: number, dy: number): VPath => {
  const m = (q: Pt): Pt => [q[0] + dx, q[1] + dy]
  return {
    start: m(p.start),
    closed: p.closed,
    segs: p.segs.map((s) =>
      s.t === 'line' ? { t: 'line', to: m(s.to) } : { t: 'cubic', c1: m(s.c1), c2: m(s.c2), to: m(s.to) },
    ),
  }
}
const ends = (p: VPath): Pt[] => [p.start, ...p.segs.map((s) => s.to)]
/** Shoelace area over segment end points, signed by winding; exact for straight-sided shapes. */
const signedArea = (p: VPath): number => {
  const v = ends(p)
  let a = 0
  for (let i = 0; i < v.length; i++) {
    const p0 = v[i]
    const p1 = v[(i + 1) % v.length]
    a += p0[0] * p1[1] - p1[0] * p0[1]
  }
  return a / 2
}
/** Area the outlines enclose together: holes wind the other way, so they subtract. */
const netArea = (paths: VPath[]): number => Math.abs(paths.reduce((a, p) => a + signedArea(p), 0))
const reversed = (p: VPath): VPath => {
  const [start, ...rest] = ends(p).reverse()
  return { start, segs: rest.map((to) => ({ t: 'line', to })), closed: true }
}

describe('offset', () => {
  test('a square grown with sharp corners is a larger square', () => {
    const out = offset([rectangle(10, 10)], 1, { join: 'miter' })
    expect(out).toHaveLength(1)
    expect(out[0].closed).toBe(true)
    expect(netArea(out)).toBeCloseTo(144, 3)
    const box = pathBounds(out)!
    expect([box.minX, box.minY, box.maxX, box.maxY].map((n) => +n.toFixed(4))).toEqual([-6, -6, 6, 6])
  })

  test('corners are rounded unless asked otherwise', () => {
    const out = offset([rectangle(10, 10)], 1)
    // The square, four 10 x 1 strips and four quarter circles of radius 1.
    const exact = 100 + 40 + Math.PI
    expect(netArea(out)).toBeGreaterThan(exact - 0.05)
    expect(netArea(out)).toBeLessThanOrEqual(exact + 1e-6)
    const box = pathBounds(out)!
    expect(box.maxX).toBeCloseTo(6, 3)
    expect(box.maxY).toBeCloseTo(6, 3)
  })

  test('a negative distance shrinks', () => {
    const out = offset([rectangle(10, 10)], -1)
    expect(out).toHaveLength(1)
    expect(netArea(out)).toBeCloseTo(64, 3)
  })

  test('a shape shrunk by more than half its width disappears', () => {
    expect(offset([rectangle(10, 4)], -1.9)).toHaveLength(1)
    expect(offset([rectangle(10, 4)], -2.5)).toEqual([])
  })

  test('growing a shape narrows its hole, and the hole winds the other way', () => {
    const plate = [rectangle(20, 20), reversed(rectangle(10, 10))]
    const out = offset(plate, 1, { join: 'miter' })
    expect(out).toHaveLength(2)
    expect(netArea(out)).toBeCloseTo(22 * 22 - 8 * 8, 3)
    expect(Math.sign(signedArea(out[0]))).toBe(-Math.sign(signedArea(out[1])))
  })

  test('a hole is a hole by the even-odd rule whichever way it winds', () => {
    const plate = [rectangle(20, 20), rectangle(10, 10)]
    expect(netArea(offset(plate, 1, { join: 'miter', rule: 'evenodd' }))).toBeCloseTo(22 * 22 - 8 * 8, 3)
    // By non-zero the inner square is just more of the same shape.
    expect(netArea(offset(plate, 1, { join: 'miter', rule: 'nonzero' }))).toBeCloseTo(22 * 22, 3)
  })

  test('shapes closer than twice the distance grow into one', () => {
    const pair = [rectangle(10, 10), shift(rectangle(10, 10), 11, 0)]
    expect(offset(pair, 0.4, { join: 'miter' })).toHaveLength(2)
    const out = offset(pair, 1, { join: 'miter' })
    expect(out).toHaveLength(1)
    expect(netArea(out)).toBeCloseTo(23 * 12, 3)
  })

  test('curves are followed within the tolerance and come back as straight segments', () => {
    const tol = 0.01
    const out = offset([ellipse(20, 20)], 2, { tolMm: tol })
    expect(out).toHaveLength(1)
    expect(out[0].segs.every((s) => s.t === 'line')).toBe(true)
    const ring = ends(out[0])
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i]
      const [nx, ny] = ring[(i + 1) % ring.length]
      // The four-curve circle is itself within 0.03 % of round.
      expect(Math.abs(Math.hypot(x, y) - 12)).toBeLessThan(tol + 12 * 0.0003)
      // The middle of each straight stretch is where it strays furthest inside the true circle.
      expect(12 - Math.hypot((x + nx) / 2, (y + ny) / 2)).toBeLessThan(tol + 12 * 0.0003)
    }
    expect(netArea(out)).toBeGreaterThan(Math.PI * 144 * 0.995)
  })

  test('a coarser tolerance uses fewer points', () => {
    const fine = offset([ellipse(20, 20)], 2, { tolMm: 0.005 })[0].segs.length
    const coarse = offset([ellipse(20, 20)], 2, { tolMm: 0.2 })[0].segs.length
    expect(coarse).toBeLessThan(fine / 2)
  })

  test('shrinking then growing removes a tab thinner than twice the distance', () => {
    // A 10 x 10 square with a 0.4 wide tab sticking 5 out of its right side, to x = 10.
    const square = rectangle(10, 10)
    const tab = shift(rectangle(5.2, 0.4), 7.4, 0)
    const out = offset(offset([square, tab], -0.3), 0.3)
    expect(out).toHaveLength(1)
    // What is left is everything a 0.3 disc can reach from inside. At the root of the tab a disc
    // rests against both of its corners, 0.2 either side, so a small nub remains there.
    expect(pathBounds(out)!.maxX).toBeCloseTo(5 - Math.sqrt(0.3 ** 2 - 0.2 ** 2) + 0.3, 2)
    // The four corners lose their rounding, (4 - pi) * 0.3^2, and the nub adds less than that.
    expect(netArea(out)).toBeGreaterThan(100 - 0.08)
    expect(netArea(out)).toBeLessThan(100)
  })

  test('open paths enclose nothing and are handed back unchanged, after the result', () => {
    const open: VPath = { start: [0, 0], closed: false, segs: [{ t: 'line', to: [5, 0] }] }
    const out = offset([open, rectangle(10, 10)], 1, { join: 'miter' })
    expect(out).toHaveLength(2)
    expect(netArea([out[0]])).toBeCloseTo(144, 3)
    expect(out[1]).toBe(open)
  })

  test('a distance of zero changes nothing', () => {
    const paths = [ellipse(20, 20)]
    expect(offset(paths, 0)).toEqual(paths)
  })

  test('a distance or tolerance that is not a usable number is refused', () => {
    expect(() => offset([rectangle(1, 1)], Number.NaN)).toThrow('The offset distance must be a number.')
    expect(() => offset([rectangle(1, 1)], Infinity)).toThrow('The offset distance must be a number.')
    expect(() => offset([rectangle(1, 1)], 1, { tolMm: 0 })).toThrow('tolerance must be a positive number')
    expect(() => offset([rectangle(1, 1)], 1, { join: 'miter', miterLimit: 0.5 })).toThrow(
      'The miter limit must be 1 or more.',
    )
  })

  test('a tolerance finer than the working grid is refused', () => {
    expect(() => offset([rectangle(1, 1)], 1, { tolMm: 0.0001 })).toThrow(
      'The offset tolerance cannot be finer than 0.001 mm.',
    )
    expect(offset([rectangle(1, 1)], 1, { tolMm: 0.001 })).toHaveLength(1)
  })

  test('a distance or outline too large to work on exactly is refused', () => {
    expect(() => offset([rectangle(1, 1)], Number.MAX_VALUE)).toThrow('too large')
    expect(() => offset([rectangle(1, 1)], -2e6)).toThrow('too large')
    expect(() => offset([shift(rectangle(1, 1), 2e6, 0)], 1)).toThrow('too large')
    const broken: VPath = { start: [0, 0], closed: true, segs: [{ t: 'line', to: [Number.NaN, 1] }, { t: 'line', to: [1, 1] }] }
    expect(() => offset([broken], 1)).toThrow('An outline has a point that is not a number.')
    expect(offset([shift(rectangle(1, 1), 9e5, 0)], 1, { join: 'miter' })).toHaveLength(1)
  })

  test('a long spike on a sharp corner is cut off at the miter limit', () => {
    // A thin wedge with its tip at x = 0: with sharp corners the tip would run out 20 times the distance.
    const wedge: VPath = {
      start: [0, 0],
      closed: true,
      segs: [
        { t: 'line', to: [20, 1] },
        { t: 'line', to: [20, -1] },
      ],
    }
    const limited = pathBounds(offset([wedge], 1, { join: 'miter', miterLimit: 2 }))!
    const free = pathBounds(offset([wedge], 1, { join: 'miter', miterLimit: 100 }))!
    expect(limited.minX).toBeCloseTo(-1, 3)
    expect(free.minX).toBeCloseTo(-Math.hypot(20, 1), 2)
  })
})

describe('strokeOutline', () => {
  const line = (a: Pt, b: Pt): VPath => ({ start: a, segs: [{ t: 'line', to: b }], closed: false })
  test('a straight line of a width is the bar it covers, with round ends', () => {
    const out = strokeOutline([line([0, 0], [10, 0])], 2)
    expect(out).toHaveLength(1)
    expect(out[0].closed).toBe(true)
    const b = pathBounds(out)!
    expect([b.minX, b.maxX, b.minY, b.maxY].map((n) => +n.toFixed(2))).toEqual([-1, 11, -1, 1])
    expect(netArea(out)).toBeCloseTo(20 + Math.PI, 1)
  })
  test('a closed outline gives a band around it, with the middle left open', () => {
    const out = strokeOutline([rectangle(10, 10)], 2)
    expect(out).toHaveLength(2)
    // Out to 12 across with round corners of radius 1, less the 8 by 8 left in the middle.
    expect(netArea(out)).toBeCloseTo(144 - (4 - Math.PI) - 64, 1)
  })
  test('lines that cross become one shape, covered once', () => {
    const out = strokeOutline([line([0, 0], [10, 0]), line([5, -5], [5, 5])], 2)
    expect(out).toHaveLength(1)
    expect(netArea(out)).toBeCloseTo(2 * (20 + Math.PI) - 4, 1)
  })
  test('a path with nothing to it gives nothing, and a width must be above zero', () => {
    expect(strokeOutline([], 2)).toEqual([])
    expect(strokeOutline([{ start: [0, 0], segs: [], closed: false }], 2)).toEqual([])
    expect(() => strokeOutline([line([0, 0], [1, 0])], 0)).toThrow('width')
    expect(() => strokeOutline([line([0, 0], [1, 0])], Number.NaN)).toThrow('width')
  })
})
