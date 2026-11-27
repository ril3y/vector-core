// @vitest-environment jsdom
import '../testing/canvasStub.js'

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { Pt, VPath } from '../types.js'
import { exclude, fromPaper, intersect, subtract, toPaper, unite, weld } from './boolean.js'
import { ellipse, rectangle } from './primitives.js'
import { parseFont, textToPaths } from '../text.js'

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
/** Shoelace area over segment end points; exact for straight-sided shapes. */
const area = (p: VPath): number => {
  const v = ends(p)
  let a = 0
  for (let i = 0; i < v.length; i++) {
    const p0 = v[i]
    const p1 = v[(i + 1) % v.length]
    a += p0[0] * p1[1] - p1[0] * p0[1]
  }
  return Math.abs(a / 2)
}
const areas = (paths: VPath[]): number[] => paths.map(area).sort((a, b) => a - b)

const font = () => {
  const bytes = readFileSync(join(import.meta.dirname, '../fixtures/DejaVuSans-Bold.ttf'))
  return parseFont(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
}
const letters = (text: string): VPath[] =>
  textToPaths(font(), { text, size_mm: 20, align: 'left', line_gap: 1, letter_gap_mm: 0, weld: false })

describe('weld (unite of one set)', () => {
  test('two overlapping rectangles become one outline covering both', () => {
    const out = weld([rectangle(10, 10), shift(rectangle(10, 10), 5, 0)])
    expect(out).toHaveLength(1)
    expect(out[0].closed).toBe(true)
    expect(area(out[0])).toBeCloseTo(150, 3)
  })

  test('shapes that do not touch stay separate', () => {
    expect(weld([rectangle(10, 10), shift(rectangle(10, 10), 30, 0)])).toHaveLength(2)
  })

  test('a shape fully inside another disappears into it', () => {
    const out = weld([rectangle(40, 40), shift(rectangle(5, 5), 10, 10)])
    expect(out).toHaveLength(1)
    expect(area(out[0])).toBeCloseTo(1600, 3)
  })

  test('curves stay curves', () => {
    const out = weld([ellipse(20, 20), shift(ellipse(20, 20), 10, 0)])
    expect(out).toHaveLength(1)
    expect(out[0].segs.some((s) => s.t === 'cubic')).toBe(true)
  })

  test('open paths are passed through untouched', () => {
    const open: VPath = { start: [0, 0], closed: false, segs: [{ t: 'line', to: [5, 5] }] }
    const out = weld([open, rectangle(10, 10)])
    expect(out).toContainEqual(open)
    expect(out).toHaveLength(2)
  })

  test('nothing in, nothing out', () => {
    expect(weld([])).toEqual([])
  })

  test("a letter's hole survives welding", () => {
    expect(weld(letters('O'))).toHaveLength(2)
  })

  test('overlapping letters end up with fewer outlines than unwelded', () => {
    const l = letters('l')
    expect(weld([...l, ...l.map((p) => shift(p, 1, 0))])).toHaveLength(1)
  })
})

describe('unite', () => {
  test('joins two sets into one outline', () => {
    const out = unite([rectangle(10, 10)], [shift(rectangle(10, 10), 5, 0)])
    expect(areas(out)).toEqual([expect.closeTo(150, 3)])
  })

  test('an even-odd ring keeps its hole when its rule is given', () => {
    const ring = [rectangle(40, 40), rectangle(10, 10)]
    expect(unite(ring, [], { a: 'nonzero' })).toHaveLength(1)
    const kept = unite(ring, [], { a: 'evenodd' })
    expect(areas(kept)).toEqual([expect.closeTo(100, 3), expect.closeTo(1600, 3)])
  })
})

describe('subtract', () => {
  test('a shape inside another leaves a hole', () => {
    const out = subtract([rectangle(40, 40)], [rectangle(10, 10)])
    expect(out).toHaveLength(2)
    expect(areas(out)).toEqual([expect.closeTo(100, 3), expect.closeTo(1600, 3)])
    expect(out.every((p) => p.closed)).toBe(true)
  })

  test('an overlapping shape takes a bite out of the edge', () => {
    const out = subtract([rectangle(10, 10)], [shift(rectangle(10, 10), 5, 0)])
    expect(areas(out)).toEqual([expect.closeTo(50, 3)])
  })

  test('taking away something that covers everything leaves nothing', () => {
    expect(subtract([rectangle(10, 10)], [rectangle(40, 40)])).toEqual([])
  })

  test('nothing to take away leaves the shape as it was', () => {
    expect(areas(subtract([rectangle(10, 10)], []))).toEqual([expect.closeTo(100, 3)])
  })
})

describe('intersect', () => {
  test('keeps only the shared part', () => {
    const out = intersect([rectangle(10, 10)], [shift(rectangle(10, 10), 5, 0)])
    expect(areas(out)).toEqual([expect.closeTo(50, 3)])
  })

  test('shapes that do not touch share nothing', () => {
    expect(intersect([rectangle(10, 10)], [shift(rectangle(10, 10), 30, 0)])).toEqual([])
    expect(intersect([rectangle(10, 10)], [])).toEqual([])
  })
})

describe('exclude', () => {
  test('keeps what only one of the two covers', () => {
    const out = exclude([rectangle(10, 10)], [shift(rectangle(10, 10), 5, 0)])
    expect(areas(out)).toEqual([expect.closeTo(50, 3), expect.closeTo(50, 3)])
  })
})

describe('open paths', () => {
  const open: VPath = { start: [0, 0], closed: false, segs: [{ t: 'line', to: [5, 5] }] }

  test('pass through every operation unchanged, after the result', () => {
    for (const op of [unite, subtract, intersect, exclude]) {
      const out = op([open, rectangle(10, 10)], [shift(rectangle(10, 10), 5, 0)])
      expect(out.at(-1)).toEqual(open)
      expect(out.filter((p) => !p.closed)).toHaveLength(1)
    }
  })
})

describe('toPaper and fromPaper', () => {
  test('a curved outline survives the trip there and back', () => {
    const back = fromPaper(toPaper(ellipse(30, 12)))
    expect(back?.closed).toBe(true)
    expect(back?.segs).toHaveLength(4)
    expect(back?.segs.every((s) => s.t === 'cubic')).toBe(true)
    expect(back?.start[0]).toBeCloseTo(15, 9)
  })

  test('a straight outline does not gain a closing edge', () => {
    expect(fromPaper(toPaper(rectangle(20, 10)))?.segs).toHaveLength(3)
  })
})
