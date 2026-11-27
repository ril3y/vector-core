import { describe, expect, test } from 'vitest'
import type { Pt, VPath } from '../types.js'
import { flatten } from './flatten.js'
import { nodeCount } from './nodes.js'
import { smoothPath } from './smooth.js'

/** A circle of radius `r` traced as `n` straight steps, each point pushed in or out by `wobble` */
function wobblyCircle(r: number, n: number, wobble: number): VPath {
  const pts: Pt[] = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    const rr = r + (i % 2 === 0 ? wobble : -wobble) + wobble * Math.sin(i * 1.7)
    return [rr * Math.cos(a), rr * Math.sin(a)]
  })
  return { start: pts[0], segs: pts.slice(1).map((to) => ({ t: 'line', to })), closed: true }
}

/** How far the outline strays from a circle of radius `r` about the origin, at worst */
const worstOff = (path: VPath, r: number): number =>
  Math.max(...flatten(path, 0.001).map(([x, y]) => Math.abs(Math.hypot(x, y) - r)))

const square = (side: number, steps: number): VPath => {
  const pts: Pt[] = []
  const corners: Pt[] = [
    [0, 0],
    [side, 0],
    [side, side],
    [0, side],
  ]
  corners.forEach((c, k) => {
    const n = corners[(k + 1) % 4]
    for (let i = 0; i < steps; i++) pts.push([c[0] + ((n[0] - c[0]) * i) / steps, c[1] + ((n[1] - c[1]) * i) / steps])
  })
  return { start: pts[0], segs: pts.slice(1).map((to) => ({ t: 'line', to })), closed: true }
}

describe('smoothPath', () => {
  test('a wobbly traced circle comes back rounder and with far fewer nodes', () => {
    const path = wobblyCircle(10, 120, 0.15)
    const out = smoothPath(path, { strength: 0.6, keepCorners: true })
    expect(worstOff(out, 10)).toBeLessThan(worstOff(path, 10) / 2)
    expect(nodeCount(out)).toBeLessThan(nodeCount(path) / 4)
    expect(out.closed).toBe(true)
  })

  test('more strength takes out more wobble', () => {
    const path = wobblyCircle(10, 120, 0.15)
    const gentle = worstOff(smoothPath(path, { strength: 0.1, keepCorners: true }), 10)
    const strong = worstOff(smoothPath(path, { strength: 0.9, keepCorners: true }), 10)
    expect(strong).toBeLessThan(gentle)
  })

  test('a closed result ends where it starts, so it has no gap', () => {
    const out = smoothPath(wobblyCircle(10, 60, 0.1), { strength: 0.5, keepCorners: true })
    const last = out.segs.at(-1)?.to as Pt
    expect(Math.hypot(last[0] - out.start[0], last[1] - out.start[1])).toBeLessThan(1e-9)
  })

  test('corners stay sharp when asked, and round off when not', () => {
    const path = square(10, 8)
    const kept = flatten(smoothPath(path, { strength: 0.8, keepCorners: true }), 0.001)
    const nearCorner = (pts: Pt[]) => Math.min(...pts.map(([x, y]) => Math.hypot(x - 10, y - 10)))
    expect(nearCorner(kept)).toBeLessThan(1e-6)
    const rounded = flatten(smoothPath(path, { strength: 0.8, keepCorners: false }), 0.001)
    expect(nearCorner(rounded)).toBeGreaterThan(0.05)
  })

  test('an open path keeps both ends where they were', () => {
    const pts: Pt[] = Array.from({ length: 40 }, (_, i) => [i * 0.5, Math.sin(i / 4) * 3 + (i % 2 ? 0.1 : -0.1)])
    const path: VPath = { start: pts[0], segs: pts.slice(1).map((to) => ({ t: 'line', to })), closed: false }
    const out = smoothPath(path, { strength: 0.7, keepCorners: true })
    expect(out.start).toEqual(pts[0])
    expect(out.segs.at(-1)?.to).toEqual(pts.at(-1))
    expect(out.closed).toBe(false)
  })

  test('with chosen nodes only the stretch through them changes', () => {
    const path = wobblyCircle(10, 120, 0.15)
    // Anchors 30 to 60: the rest of the outline is copied as it was
    const chosen = new Set(Array.from({ length: 31 }, (_, i) => 30 + i))
    const out = smoothPath(path, { strength: 0.8, keepCorners: true, nodes: chosen })
    const before = flatten(path, 0.001)
    const after = flatten(out, 0.001)
    // Every original point outside the stretch is still on the outline
    const kept = before.filter((_, i) => i < 29 || i > 61)
    for (const p of kept) expect(Math.min(...after.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])))).toBeLessThan(1e-9)
    expect(nodeCount(out)).toBeLessThan(nodeCount(path))
  })

  test('nothing to smooth gives the same path back', () => {
    const path: VPath = { start: [0, 0], segs: [{ t: 'line', to: [5, 0] }], closed: false }
    expect(smoothPath(path, { strength: 0.5, keepCorners: true })).toEqual(path)
    expect(smoothPath(wobblyCircle(10, 60, 0.1), { strength: 0, keepCorners: true }).segs.length).toBeGreaterThan(0)
  })
})
