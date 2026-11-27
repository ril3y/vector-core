/** Ported from graphtec tests/job/order.test.ts. */
import { describe, expect, test } from 'vitest'
import type { Pt, VPath } from '../types.js'
import { endOf, orderPaths, previewSteps } from './order.js'

const sq = (x: number, y: number, s: number): VPath => ({
  start: [x, y],
  closed: true,
  segs: [
    { t: 'line', to: [x + s, y] },
    { t: 'line', to: [x + s, y + s] },
    { t: 'line', to: [x, y + s] },
  ],
})

describe('orderPaths', () => {
  test('a shape inside another goes first', () => {
    const outer = sq(0, 0, 100)
    const inner = sq(40, 40, 10)
    expect(orderPaths([outer, inner])).toEqual([inner, outer])
  })

  test('of two separate shapes the one nearer the origin goes first', () => {
    const far = sq(200, 200, 10)
    const near = sq(5, 5, 10)
    expect(orderPaths([far, near])).toEqual([near, far])
  })

  test('then the nearest remaining shape from where the last one ended', () => {
    const a = sq(0, 0, 10)
    const b = sq(300, 0, 10)
    const c = sq(20, 0, 10)
    expect(orderPaths([a, b, c])).toEqual([a, c, b])
  })

  test('does not lose or duplicate paths, and leaves the input alone', () => {
    const input = [sq(50, 50, 5), sq(0, 0, 100), sq(200, 0, 5)]
    const copy = [...input]
    const out = orderPaths(input)
    expect(out).toHaveLength(3)
    expect(new Set(out).size).toBe(3)
    expect(input).toEqual(copy)
  })

  test('the nearest shape to where the beam already is goes first', () => {
    const a = sq(5, 5, 10)
    const b = sq(200, 200, 10)
    expect(orderPaths([a, b], [190, 190])).toEqual([b, a])
  })
})

describe('endOf', () => {
  test('a closed path ends where it started, an open one at its last point', () => {
    expect(endOf(sq(1, 2, 3))).toEqual([1, 2])
    expect(endOf({ start: [0, 0], closed: false, segs: [{ t: 'line', to: [4, 5] }] })).toEqual([4, 5])
    expect(endOf({ start: [7, 8], closed: false, segs: [] })).toEqual([7, 8])
  })
})

describe('previewSteps', () => {
  test('starts with a travel from the origin', () => {
    const steps = previewSteps([sq(10, 10, 5)])
    expect(steps[0]).toEqual({ kind: 'travel', from: [0, 0], to: [10, 10], path: 0 })
  })

  test('has exactly one travel between two separate paths', () => {
    const steps = previewSteps([sq(10, 10, 5), sq(50, 50, 5)])
    expect(steps.filter((s) => s.kind === 'travel')).toHaveLength(2)
    expect(steps.filter((s) => s.kind === 'mark' && s.path === 0)).toHaveLength(4)
  })

  test('a curve is shown as 16 short marks', () => {
    const arc: VPath = {
      start: [0, 0],
      closed: false,
      segs: [{ t: 'cubic', c1: [0, 10], c2: [10, 10], to: [10, 0] }],
    }
    const marks = previewSteps([arc]).filter((s) => s.kind === 'mark')
    expect(marks).toHaveLength(16)
    expect(marks.at(-1)?.to).toEqual([10, 0])
  })
})

test('optimized ordering exactly matches the plain ordering across nested, disjoint and tied shapes', () => {
  let seed = 12345
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let run = 0; run < 40; run++) {
    const specs = Array.from({ length: 45 }, () => ({
      x: Math.floor(random() * 60),
      y: Math.floor(random() * 60),
      size: 1 + Math.floor(random() * 60),
    }))
    specs.push({ ...specs[0] })
    const paths = specs.map((b) => sq(b.x, b.y, b.size))
    const left = new Set(paths.map((_, i) => i))
    const expected: VPath[] = []
    const from: Pt = [random() * 50, random() * 50]
    let at = from
    while (left.size) {
      let best = -1
      let distance = Infinity
      for (const i of left) {
        const a = specs[i]
        const held = [...left].some((j) => {
          const b = specs[j]
          return (
            j !== i &&
            a.x <= b.x &&
            a.y <= b.y &&
            a.x + a.size >= b.x + b.size &&
            a.y + a.size >= b.y + b.size &&
            (a.x < b.x || a.y < b.y || a.x + a.size > b.x + b.size || a.y + a.size > b.y + b.size)
          )
        })
        if (held) continue
        const d = (paths[i].start[0] - at[0]) ** 2 + (paths[i].start[1] - at[1]) ** 2
        if (d < distance) {
          distance = d
          best = i
        }
      }
      left.delete(best)
      expected.push(paths[best])
      at = paths[best].start
    }
    expect(orderPaths(paths, from)).toEqual(expected)
  }
})
