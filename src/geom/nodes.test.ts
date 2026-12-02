import { describe, expect, test } from 'vitest'
import type { Pt, Seg, VPath } from '../types.js'
import {
  deleteNode,
  deleteNodes,
  insertNode,
  isSmooth,
  listNodes,
  moveHandle,
  moveNode,
  moveNodes,
  nearestOnPath,
  nodeAt,
  nodeCount,
  toggleSmooth,
} from './nodes.js'
import { ellipse } from './primitives.js'

const triangle = (): VPath => ({
  start: [0, 0],
  segs: [
    { t: 'line', to: [10, 0] },
    { t: 'line', to: [5, 8] },
  ],
  closed: true,
})
const square = (): VPath => ({
  start: [0, 0],
  segs: [
    { t: 'line', to: [10, 0] },
    { t: 'line', to: [10, 10] },
    { t: 'line', to: [0, 10] },
  ],
  closed: true,
})
/** An open S: two curves that meet smoothly at 10, 0. */
const wave = (): VPath => ({
  start: [0, 0],
  segs: [
    { t: 'cubic', c1: [3, 6], c2: [7, 4], to: [10, 0] },
    { t: 'cubic', c1: [13, -4], c2: [17, -6], to: [20, 0] },
  ],
  closed: false,
})

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
function segAt(from: Pt, seg: Seg, t: number): Pt {
  if (seg.t === 'line') return lerp(from, seg.to, t)
  const a = lerp(from, seg.c1, t)
  const b = lerp(seg.c1, seg.c2, t)
  const c = lerp(seg.c2, seg.to, t)
  return lerp(lerp(a, b, t), lerp(b, c, t), t)
}
const from = (path: VPath, seg: number): Pt => (seg === 0 ? path.start : path.segs[seg - 1].to)

describe('nodeCount', () => {
  test('a closed path whose last curve returns to the start does not count that point twice', () => {
    expect(nodeCount(ellipse(20, 10))).toBe(4)
    expect(nodeCount(triangle())).toBe(3)
    expect(nodeCount(wave())).toBe(3)
  })
})

describe('insertNode', () => {
  test('splitting a curve keeps its shape', () => {
    const before = wave()
    const t = 0.3
    const after = insertNode(before, 1, t)
    expect(after.segs).toHaveLength(3)
    expect(after.segs[0]).toEqual(before.segs[0])
    for (let i = 0; i <= 100; i++) {
      const u = i / 100
      const want = segAt(from(before, 1), before.segs[1], u)
      const got =
        u <= t ? segAt(from(after, 1), after.segs[1], u / t) : segAt(from(after, 2), after.segs[2], (u - t) / (1 - t))
      expect(Math.hypot(got[0] - want[0], got[1] - want[1])).toBeLessThan(1e-6)
    }
  })

  test('splitting every curve of an ellipse keeps every sampled point', () => {
    const before = ellipse(30, 12)
    let after = before
    // Last first, so the earlier indexes still mean the same curves
    for (let s = 3; s >= 0; s--) after = insertNode(after, s, 0.5)
    expect(nodeCount(after)).toBe(8)
    for (let s = 0; s < 4; s++) {
      for (let i = 0; i <= 20; i++) {
        const u = i / 20
        const want = segAt(from(before, s), before.segs[s], u)
        const half = u <= 0.5 ? 2 * s : 2 * s + 1
        const got = segAt(from(after, half), after.segs[half], u <= 0.5 ? u * 2 : (u - 0.5) * 2)
        expect(Math.hypot(got[0] - want[0], got[1] - want[1])).toBeLessThan(1e-6)
      }
    }
  })

  test('a straight edge gets a point on it and stays straight', () => {
    const after = insertNode(square(), 0, 0.25)
    expect(after.segs.slice(0, 2)).toEqual([
      { t: 'line', to: [2.5, 0] },
      { t: 'line', to: [10, 0] },
    ])
  })

  test('the edge that closes a path can be split too', () => {
    const after = insertNode(square(), 3, 0.5)
    expect(nodeCount(after)).toBe(5)
    expect(after.segs.at(-1)).toEqual({ t: 'line', to: [0, 5] })
    expect(after.closed).toBe(true)
  })

  test('refuses a segment that is not there and a place that is not inside it', () => {
    expect(() => insertNode(wave(), 2, 0.5)).toThrow()
    expect(() => insertNode(wave(), 0, 0)).toThrow()
    expect(() => insertNode(wave(), 0, 1)).toThrow()
  })
})

describe('deleteNode', () => {
  test('is refused on a closed path of three nodes', () => {
    for (const index of [0, 1, 2]) expect(deleteNode(triangle(), index)).toBeNull()
  })

  test('is refused on an open path of two nodes', () => {
    const line: VPath = { start: [0, 0], segs: [{ t: 'line', to: [5, 5] }], closed: false }
    expect(deleteNode(line, 0)).toBeNull()
  })

  test('takes a corner off a square', () => {
    const after = deleteNode(square(), 1)
    expect(after).toEqual({
      start: [0, 0],
      segs: [
        { t: 'line', to: [10, 10] },
        { t: 'line', to: [0, 10] },
      ],
      closed: true,
    })
  })

  test('taking the start of a closed path makes the next node the start', () => {
    const after = deleteNode(square(), 0)
    expect(after?.start).toEqual([10, 0])
    expect(after && nodeCount(after)).toBe(3)
    expect(after?.closed).toBe(true)
  })

  test('the middle of two curves leaves one curve with the outer handles', () => {
    const after = deleteNode(wave(), 1)
    expect(after).toEqual({
      start: [0, 0],
      segs: [{ t: 'cubic', c1: [3, 6], c2: [17, -6], to: [20, 0] }],
      closed: false,
    })
  })

  test('an end of an open path just goes', () => {
    expect(deleteNode(wave(), 2)).toEqual({ start: [0, 0], segs: [wave().segs[0]], closed: false })
    expect(deleteNode(wave(), 0)).toEqual({ start: [10, 0], segs: [wave().segs[1]], closed: false })
  })

  test('an ellipse loses a node and stays closed with three', () => {
    const after = deleteNode(ellipse(20, 10), 4)
    expect(after && nodeCount(after)).toBe(3)
    expect(after?.closed).toBe(true)
  })
})

describe('moveNode', () => {
  test('takes the node there with both its handles', () => {
    const after = moveNode(wave(), 1, [11, 2])
    expect(after.segs[0]).toEqual({ t: 'cubic', c1: [3, 6], c2: [8, 6], to: [11, 2] })
    expect(after.segs[1]).toEqual({ t: 'cubic', c1: [14, -2], c2: [17, -6], to: [20, 0] })
  })

  test('the start of a closed curve moves the end that meets it', () => {
    const before = ellipse(20, 10)
    const after = moveNode(before, 0, [12, 1])
    expect(after.start).toEqual([12, 1])
    expect(after.segs[3].to).toEqual([12, 1])
    expect(after.closed).toBe(true)
    expect(nodeCount(after)).toBe(4)
  })

  test('does not change the path it was given', () => {
    const before = wave()
    moveNode(before, 1, [50, 50])
    expect(before).toEqual(wave())
  })
})

describe('moveHandle', () => {
  test('on a smooth node the other handle turns to stay opposite, keeping its length', () => {
    // At 10, 0 the handles are 7, 4 and 13, -4: opposite, each 5 long
    const after = moveHandle(wave(), 1, 'c1', [10, -10])
    const [first, second] = after.segs
    expect(second.t === 'cubic' && second.c1).toEqual([10, -10])
    expect(first.t === 'cubic' && first.c2[0]).toBeCloseTo(10, 9)
    expect(first.t === 'cubic' && first.c2[1]).toBeCloseTo(5, 9)
  })

  test('on a corner the other handle is left alone', () => {
    const corner = toggleSmooth(wave(), 1)
    const bent = moveHandle(moveHandle(corner, 0, 'c2', [8, 3]), 1, 'c1', [10, -10])
    expect(bent.segs[0].t === 'cubic' && bent.segs[0].c2).toEqual([8, 3])
  })
})

describe('toggleSmooth', () => {
  test('tells a smooth node from a corner', () => {
    expect(isSmooth(wave(), 1)).toBe(true)
    expect(isSmooth(square(), 1)).toBe(false)
  })

  test('a smooth node becomes a corner: its handles are drawn in', () => {
    const after = toggleSmooth(wave(), 1)
    expect(isSmooth(after, 1)).toBe(false)
    expect(after.segs[0]).toEqual({ t: 'cubic', c1: [3, 6], c2: [10, 0], to: [10, 0] })
    expect(after.segs[1]).toEqual({ t: 'cubic', c1: [10, 0], c2: [17, -6], to: [20, 0] })
  })

  test('a corner becomes smooth: handles along the line between its neighbours', () => {
    const after = toggleSmooth(square(), 1)
    expect(isSmooth(after, 1)).toBe(true)
    const [edge, next] = after.segs
    if (edge.t !== 'cubic' || next.t !== 'cubic') throw new Error('expected curves')
    // Neighbours are 0, 0 and 10, 10: the handles lie on that diagonal through 10, 0
    expect(edge.c2[0] - 10).toBeCloseTo(edge.c2[1], 9)
    expect(next.c1[0] - 10).toBeCloseTo(next.c1[1], 9)
    expect(edge.c2[0]).toBeLessThan(10)
    expect(next.c1[0]).toBeGreaterThan(10)
    // The far ends of the two edges are untouched
    expect(edge.c1).toEqual([0, 0])
    expect(next.c2).toEqual([10, 10])
  })

  test('twice on a corner of straight edges gives straight edges back', () => {
    expect(toggleSmooth(toggleSmooth(square(), 1), 1)).toEqual(square())
  })
})

describe('nearestOnPath', () => {
  test('finds the edge and how far along it', () => {
    const hit = nearestOnPath(square(), [10.2, 2.5])
    expect(hit.seg).toBe(1)
    expect(hit.t).toBeCloseTo(0.25, 6)
    expect(hit.distance).toBeCloseTo(0.2, 6)
  })

  test('the closing edge counts', () => {
    const hit = nearestOnPath(square(), [-1, 5])
    expect(hit.seg).toBe(3)
    expect(hit.t).toBeCloseTo(0.5, 6)
  })

  test('on a curve', () => {
    const path = wave()
    const at = segAt(from(path, 1), path.segs[1], 0.7)
    const hit = nearestOnPath(path, at)
    expect(hit.seg).toBe(1)
    expect(hit.t).toBeCloseTo(0.7, 3)
    expect(hit.distance).toBeLessThan(1e-3)
  })
})

describe('several nodes at once', () => {
  test('moveNodes shifts each chosen node by the same amount, handles and all', () => {
    const out = moveNodes(wave(), [0, 1], [1, 2])
    expect(nodeAt(out, 0)).toEqual([1, 2])
    expect(nodeAt(out, 1)).toEqual([11, 2])
    expect(nodeAt(out, 2)).toEqual([20, 0])
    expect(out.segs[0]).toEqual({ t: 'cubic', c1: [4, 8], c2: [8, 6], to: [11, 2] })
  })

  test('on a closed path the last index is the start, so it moves once', () => {
    const out = moveNodes(square(), [0, 4], [1, 0])
    expect(nodeAt(out, 0)).toEqual([1, 0])
  })

  test('deleteNodes leaves a closed path at least three nodes, and says when it could not take all', () => {
    expect(nodeCount(deleteNodes(square(), [1]) as VPath)).toBe(3)
    expect(deleteNodes(square(), [1, 2])).toBeNull()
    expect(nodeCount(deleteNodes(wave(), [1]) as VPath)).toBe(2)
  })
})

describe('listNodes', () => {
  test('gives each node once, with its handles and how to move them', () => {
    const circle = ellipse(10, 10)
    const nodes = listNodes(circle)
    expect(nodes.length).toBe(nodeCount(circle))
    expect(nodes.every((n) => n.smooth && n.in && n.out)).toBe(true)
    // Moving a handle by the address listed moves that handle and nothing else's node.
    const h = nodes[1].out!
    const moved = listNodes(moveHandle(circle, h.seg, h.role, [h.at[0] + 1, h.at[1] + 2]))
    expect(moved[1].out!.at).toEqual([h.at[0] + 1, h.at[1] + 2])
    expect(moved[1].at).toEqual(nodes[1].at)
    // The first node of a closed curve has its way in from the last segment.
    expect(nodes[0].in).toMatchObject({ seg: circle.segs.length - 1, role: 'c2' })
  })
  test('a straight-edged shape has nodes and no handles', () => {
    const nodes = listNodes(triangle())
    expect(nodes.map((n) => [n.at, n.in, n.out, n.smooth])).toEqual([[[0, 0], null, null, false], [[10, 0], null, null, false], [[5, 8], null, null, false]])
  })
})
