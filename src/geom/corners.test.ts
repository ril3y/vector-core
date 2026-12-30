import { describe, expect, test } from 'vitest'
import { pathBounds } from '../bounds.js'
import { pathData } from '../pathData.js'
import { parsePathData } from '../svgPath.js'
import type { Pt, Seg, VPath } from '../types.js'
import { KEEP_MM, MIN_TURN_DEG, findCorners, mostRadius, roundCorners, setCorners } from './corners.js'
import { nodeAt, nodeCount } from './nodes.js'
import { ellipse, roundedRect } from './primitives.js'

type Cubic = Extract<Seg, { t: 'cubic' }>
const path = (d: string): VPath => parsePathData(d).paths[0]
/** The outline written out and read back, as a drawing saved and opened again has it. */
const saved = (p: VPath): VPath => path(pathData([p]))
const box = (p: VPath): number[] => {
  const b = pathBounds([p])!
  return [b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(6))
}
const cubics = (p: VPath): Cubic[] => p.segs.filter((s): s is Cubic => s.t === 'cubic')
function at(a: Pt, s: Cubic, t: number): Pt {
  const u = 1 - t
  return [0, 1].map((i) => u * u * u * a[i] + 3 * u * u * t * s.c1[i] + 3 * u * t * t * s.c2[i] + t * t * t * s.to[i]) as Pt
}
/** How far points along every curve stray from the nearest of these circles of radius `r`. */
function stray(p: VPath, centres: Pt[], r: number): number {
  let worst = 0
  let from = p.start
  for (const s of p.segs) {
    if (s.t === 'cubic') {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const q = at(from, s, t)
        worst = Math.max(worst, Math.min(...centres.map((c) => Math.abs(Math.hypot(q[0] - c[0], q[1] - c[1]) - r))))
      }
    }
    from = s.to
  }
  return worst
}
/** The points an outline passes through, in order: its nodes. */
const points = (p: VPath): Pt[] => Array.from({ length: nodeCount(p) }, (_, i) => nodeAt(p, i))
const far = (a: Pt[], b: Pt[]): number => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])))
const radii = (p: VPath): number[] => findCorners(p).corners.map((c) => +c.radius.toFixed(4))

const square = (): VPath => path('M0,0L10,0L10,10L0,10Z')
// The case that asked for this: a board outline 101.6 by 105.41 mm.
const board = (): VPath => path('M20.2,16L121.8,16L121.8,121.41L20.2,121.41Z')

describe('findCorners', () => {
  test('a square has four sharp corners, in order from its start, each at its own node', () => {
    const { corners, curves } = findCorners(square())
    expect(curves).toBe(0)
    expect(corners.map((c) => c.at)).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]])
    expect(corners.map((c) => [c.radius, +c.turn.toFixed(6), c.nodes])).toEqual([
      [0, 90, [0]], [0, 90, [1]], [0, 90, [2]], [0, 90, [3]],
    ])
  })

  test('each corner says which way its sides run into it and out of it', () => {
    const { corners } = findCorners(square())
    expect(corners[0].ways).toEqual([[0, -1], [1, 0]])
    expect(corners[1].ways).toEqual([[1, 0], [0, 1]])
    const round = findCorners(setCorners(square(), 2).path).corners
    expect(round[1].ways.map((w) => w.map((v) => +v.toFixed(9) + 0))).toEqual([[1, 0], [0, 1]])
  })

  test('a point written twice is one corner, with both its nodes', () => {
    const { corners } = findCorners(path('M0,0L10,0L10,0L10,10L0,10Z'))
    expect(corners).toHaveLength(4)
    expect(corners[1].nodes).toEqual([1, 2])
  })

  test('a rounded rectangle has four corners of its radius, where its sides would meet', () => {
    const { corners } = findCorners(roundedRect(20, 10, 3))
    expect(corners).toHaveLength(4)
    for (const c of corners) expect(c.radius).toBeCloseTo(3, 3)
    // The first is the corner the path starts at: here its start is where the last arc ends.
    expect(corners.map((c) => c.at.map((v) => +v.toFixed(6)))).toEqual([[-10, -5], [10, -5], [10, 5], [-10, 5]])
    // Each is the two ends of its arc.
    expect(corners.map((c) => c.nodes)).toEqual([[7, 0], [1, 2], [3, 4], [5, 6]])
  })

  test('a slot, its short sides all arc, is a rectangle whose corners take the whole of those sides', () => {
    const { corners } = findCorners(roundedRect(30, 4, 2))
    expect(corners).toHaveLength(4)
    for (const c of corners) expect(c.radius).toBeCloseTo(2, 3)
  })

  test('an outline that starts part way round an arc still has that arc as one corner', () => {
    // A triangle's corners each turn by more than a quarter, so each arc is two curves; start between two of them.
    const round = setCorners(path('M0,0L30,0L15,20Z'), 2).path
    const segs = [...round.segs, { t: 'line', to: round.start } as Seg]
    const turned: VPath = { start: segs[0].to, segs: [...segs.slice(1), segs[0]], closed: true }
    const { corners } = findCorners(turned)
    expect(corners).toHaveLength(3)
    for (const c of corners) expect(c.radius).toBeCloseTo(2, 6)
    expect(radii(setCorners(turned, 1).path)).toEqual([1, 1, 1])
  })

  test('an open line has corners only at its bends, not at its ends', () => {
    expect(findCorners(path('M0,0L10,0L10,10')).corners.map((c) => c.nodes)).toEqual([[1]])
  })

  test('where a curve meets a side is no corner here, and is counted; a curve that runs on from a side is neither', () => {
    expect(findCorners(path('M0,0L10,0C12,5 15,8 10,10L0,10Z'))).toMatchObject({ curves: 2 })
    expect(findCorners(path('M0,0L10,0C12,5 15,8 10,10L0,10Z')).corners).toHaveLength(2)
    expect(findCorners(path('M0,0L10,0C15,0 15,10 10,10L0,10Z'))).toMatchObject({ curves: 0 })
    expect(findCorners(ellipse(10, 6))).toEqual({ corners: [], curves: 0 })
  })

  test('an arc that does not run on from both its sides is a curve, not a rounded corner', () => {
    // A quarter circle that bulges out between two sides it does not touch smoothly.
    const scallop = path('M0,0L10,0C10,5.5 4.5,10 0,10Z')
    expect(findCorners(scallop).corners).toHaveLength(1)
    expect(findCorners(scallop).curves).toBe(2)
  })

  test(`a bend of less than ${MIN_TURN_DEG} degree is no corner, and a point that turns right back is none either`, () => {
    expect(MIN_TURN_DEG).toBe(1)
    const bend = (deg: number): VPath => {
      const a = (deg * Math.PI) / 180
      return { start: [0, 0], closed: false, segs: [{ t: 'line', to: [10, 0] }, { t: 'line', to: [10 + 10 * Math.cos(a), 10 * Math.sin(a)] }] }
    }
    expect(findCorners(bend(0.5)).corners).toHaveLength(0)
    expect(findCorners(bend(2)).corners).toHaveLength(1)
    expect(findCorners(path('M0,0L10,0L0,0.0000001')).corners).toHaveLength(0)
  })
})

describe('setCorners', () => {
  test('each corner of a square becomes an arc of the radius touching both sides, and its box stays', () => {
    const given = square()
    const out = setCorners(given, 2)
    expect([out.asked, out.changed, out.smaller, out.curves]).toEqual([4, 4, 0, 0])
    expect(cubics(out.path)).toHaveLength(4)
    expect(box(out.path)).toEqual([0, 0, 10, 10])
    expect(stray(out.path, [[2, 2], [8, 2], [8, 8], [2, 8]], 2)).toBeLessThan(0.002)
    expect(radii(out.path)).toEqual([2, 2, 2, 2])
    expect(given).toEqual(square())
  })

  test('the corners keep their order, and the path still starts at the first of them', () => {
    const out = setCorners(square(), 2).path
    expect(findCorners(out).corners.map((c) => c.at.map((v) => +v.toFixed(9)))).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]])
  })

  test('3 mm, then 5, then 0 gives the outline it started from, saved and opened between each', () => {
    for (const first of [board(), square(), path('M0,0L10,0L10,4L4,4L4,10L0,10Z')]) {
      const three = saved(setCorners(first, 3).path)
      const five = saved(setCorners(three, 5).path)
      const back = saved(setCorners(five, 0).path)
      expect(radii(back).every((r) => r === 0)).toBe(true)
      expect(nodeCount(back)).toBe(nodeCount(first))
      expect(far(points(back), points(first))).toBeLessThan(0.001)
      expect(back.closed).toBe(true)
    }
  })

  test('the board outline at 3 mm keeps its box, has four arcs of 3 mm, and is still one closed outline', () => {
    const out = setCorners(board(), 3)
    expect(out.changed).toBe(4)
    expect(box(out.path)).toEqual([20.2, 16, 121.8, 121.41])
    expect(cubics(out.path)).toHaveLength(4)
    expect(stray(out.path, [[23.2, 19], [118.8, 19], [118.8, 118.41], [23.2, 118.41]], 3)).toBeLessThan(0.002)
    expect(out.path.closed).toBe(true)
  })

  test('only the corners asked for change, and the others are written as they were', () => {
    const once = setCorners(square(), 2, [0, 2]).path
    expect(radii(once)).toEqual([2, 0, 2, 0])
    const twice = setCorners(once, 1, [1])
    expect(radii(twice.path)).toEqual([2, 1, 2, 0])
    expect(twice.changed).toBe(1)
    // The arcs not asked for are the same curves, not curves made again.
    const arcsOf = (p: VPath): Cubic[] => cubics(p)
    expect(arcsOf(twice.path)).toContainEqual(arcsOf(once)[0])
    expect(arcsOf(twice.path)).toContainEqual(arcsOf(once)[1])
  })

  test('says where each node went, so what was chosen can stay chosen', () => {
    const out = setCorners(square(), 2, [1])
    const after = findCorners(out.path).corners
    // The second corner was node 1, and is now the two ends of its arc.
    expect(out.moved[1]).toEqual(after[1].nodes)
    expect(out.moved.map((m) => m.length)).toEqual([1, 2, 1, 1])
    // Back to sharp, its two ends are one node again.
    const back = setCorners(out.path, 0, [1])
    expect(back.moved[after[1].nodes[0]]).toEqual([1])
    expect(back.moved[after[1].nodes[1]]).toEqual([1])
  })

  test('the last corner rounded on its own keeps its own nodes, not the start', () => {
    const out = setCorners(square(), 2, [3])
    const after = findCorners(out.path).corners
    expect(out.moved[3]).toEqual(after[3].nodes)
    expect(out.moved[3]).not.toContain(0)
    expect(out.moved[0]).toEqual([0])
  })

  test('a rounded corner given another radius is the new arc, and 0 makes it sharp', () => {
    const out = setCorners(roundedRect(20, 10, 3), 1)
    expect(radii(out.path)).toEqual([1, 1, 1, 1])
    expect(box(out.path)).toEqual([-10, -5, 10, 5])
    const sharp = setCorners(out.path, 0).path
    expect(sharp.segs.every((s) => s.t === 'line')).toBe(true)
    expect(box(sharp)).toEqual([-10, -5, 10, 5])
  })

  test('inner corners as well as outer ones, on both ways round', () => {
    const l = 'M0,0L10,0L10,4L4,4L4,10L0,10Z'
    const centres: Pt[] = [[1, 1], [9, 1], [9, 3], [5, 5], [3, 9], [1, 9]]
    const out = setCorners(path(l), 1)
    expect(out.changed).toBe(6)
    expect(stray(out.path, centres, 1)).toBeLessThan(0.002)
    // The same outline written the other way round.
    const back = setCorners(path('M0,0L0,10L4,10L4,4L10,4L10,0Z'), 1)
    expect(stray(back.path, centres, 1)).toBeLessThan(0.002)
  })

  test('an open line keeps its ends where they are', () => {
    const out = setCorners(path('M0,0L10,0L10,10'), 3).path
    expect(out.closed).toBe(false)
    expect(out.start).toEqual([0, 0])
    expect(out.segs.at(-1)!.to).toEqual([10, 10])
    expect(stray(out, [[7, 3]], 3)).toBeLessThan(0.002)
  })

  test(`a side too short for its corners is shared between them, keeps ${KEEP_MM} mm, and they stay corners`, () => {
    expect(KEEP_MM).toBe(0.01)
    // 10 by 4 at 3 mm: each short side gives its two corners all but a hundredth of a millimetre.
    const out = setCorners(path('M0,0L10,0L10,4L0,4Z'), 3)
    expect([out.asked, out.changed, out.smaller]).toEqual([4, 4, 4])
    const r = (4 - KEEP_MM) / 2
    expect(radii(out.path)).toEqual([r, r, r, r].map((v) => +v.toFixed(4)))
    expect(box(out.path)).toEqual([0, 0, 10, 4])
    expect(findCorners(saved(out.path)).corners).toHaveLength(4)
  })

  test('a thin wedge: every straight piece still runs the way its side did', () => {
    const thin = setCorners(path('M0,0L40,1L0,2Z'), 5)
    expect(thin.smaller).toBe(3)
    const sides: Pt[] = [[40, 1], [-40, 1], [0, -2]]
    let from = thin.path.start
    for (const s of thin.path.segs) {
      if (s.t === 'line') {
        const d: Pt = [s.to[0] - from[0], s.to[1] - from[1]]
        const along = sides.some((v) => Math.abs(d[0] * v[1] - d[1] * v[0]) < 1e-6 * Math.hypot(...v) && d[0] * v[0] + d[1] * v[1] > 0)
        expect(along).toBe(true)
      }
      from = s.to
    }
  })

  test('a corner where a curve meets a side is left, and counted', () => {
    const out = setCorners(path('M0,0L10,0C12,5 15,8 10,10L0,10Z'), 1)
    expect([out.changed, out.curves]).toEqual([2, 2])
  })

  test('the radius it already has changes nothing, and the same outline comes back', () => {
    const once = setCorners(path('M0,0L10,0L10,4L0,4Z'), 3).path
    const again = setCorners(saved(once), 3)
    expect([again.changed, again.smaller]).toEqual([0, 4])
    const same = setCorners(once, findCorners(once).corners[0].radius)
    expect(same.changed).toBe(0)
    expect(same.path).toBe(once)
  })

  test('a large turn is written as more than one curve, each a quarter circle or less, and read back as one corner', () => {
    const a = (20 * Math.PI) / 180
    const sharp: VPath = { start: [0, 0], closed: false, segs: [{ t: 'line', to: [50, 0] }, { t: 'line', to: [50 - 50 * Math.cos(a), 50 * Math.sin(a)] }] }
    const out = setCorners(sharp, 2).path
    expect(cubics(out)).toHaveLength(2)
    const d = 2 / Math.sin(a / 2)
    expect(stray(out, [[50 - d * Math.cos(a / 2), d * Math.sin(a / 2)]], 2)).toBeLessThan(0.0005)
    expect(radii(out)).toEqual([2])
  })

  test('a radius below nothing or not a number is refused', () => {
    expect(() => setCorners(square(), -1)).toThrow(/radius/)
    expect(() => setCorners(square(), Number.NaN)).toThrow(/radius/)
  })
})

describe('mostRadius', () => {
  test('the largest radius the corners asked for can have, with the others as they are', () => {
    const r = (4 - KEEP_MM) / 2
    expect(mostRadius(path('M0,0L10,0L10,4L0,4Z'))).toBeCloseTo(r, 9)
    // With the corner beside it left sharp, one corner can have the whole short side but the hundredth.
    expect(mostRadius(path('M0,0L10,0L10,4L0,4Z'), [1])).toBeCloseTo(4 - KEEP_MM, 9)
    // And none of what a rounded neighbour already uses.
    const one = setCorners(path('M0,0L10,0L10,4L0,4Z'), 1, [2]).path
    expect(mostRadius(one, [1])).toBeCloseTo(3 - KEEP_MM, 6)
    expect(mostRadius(ellipse(10, 6))).toBe(0)
  })
})

describe('roundCorners', () => {
  test('every outline of a shape, with the counts of all of them', () => {
    const out = roundCorners(parsePathData('M0,0L10,0L10,10L0,10ZM20,0L30,0L25,8Z').paths, 1)
    expect([out.asked, out.changed]).toEqual([7, 7])
    // The triangle's corners each turn by more than a quarter, so each is written as two curves.
    expect(out.paths.map((p) => cubics(p).length)).toEqual([4, 6])
  })
})
