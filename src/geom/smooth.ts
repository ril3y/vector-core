/**
 * Smoothing an outline: take the wobble out of traced or hand-drawn art and give it back as a few
 * clean curves. Pure, in the path's own space; returns a new path.
 *
 * The outline is cut at the nodes that must stay where they are (the ends of an open path, its
 * corners when they are kept, and every node outside the chosen ones). Each stretch between two
 * such nodes is walked as evenly spaced points, evened out (a Gaussian-weighted average along the
 * line, applied so that the shape does not shrink) and fitted again with as few cubic curves as stay within a
 * small error (Schneider's method). A stretch of a single segment is already one curve and is
 * copied as it was.
 *
 * Node indexes are the ones `geom/nodes.ts` uses: anchor 0 is the path's start and anchor `k` is
 * where segment `k - 1` ends.
 */
import type { Pt, Seg, VPath } from '../types.js'
import { flatten } from './flatten.js'

export interface SmoothOptions {
  /** 0 to 1: how much wobble is taken out, and how loosely the curves are fitted */
  strength: number
  /** Leave sharp corners sharp */
  keepCorners: boolean
  /** Only the stretches through these anchors change; every other anchor stays */
  nodes?: ReadonlySet<number>
}

/** A turn sharper than this, measured over a short stretch either side, is a corner */
const CORNER_DEG = 50
/** The even spacing, as a share of the outline's diagonal */
const SPACING = 1 / 250
/** How far either side of a node the corner test looks, as a share of the diagonal */
const CORNER_REACH = 0.05
/** How far along the line the averaging reaches at full strength (one sigma), as a share of the diagonal */
const MAX_SIGMA = 0.05

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k]
const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1]
const len = (a: Pt): number => Math.hypot(a[0], a[1])
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1])
const unit = (a: Pt): Pt => {
  const l = len(a)
  return l < 1e-12 ? [0, 0] : [a[0] / l, a[1] / l]
}

interface Bezier {
  p0: Pt
  c1: Pt
  c2: Pt
  p3: Pt
}

/** The path's segments with the closing edge written out, so anchor k always starts segment k */
function segmentsOf(path: VPath): { starts: Pt[]; segs: Seg[] } {
  const segs = [...path.segs]
  const last = segs.at(-1)?.to ?? path.start
  if (path.closed && dist(last, path.start) > 1e-9) segs.push({ t: 'line', to: path.start })
  const starts = [path.start, ...segs.map((s) => s.to)]
  return { starts, segs }
}

/** The straight points of one segment after its start, ending exactly on its end */
function segPoints(from: Pt, seg: Seg, tol: number): Pt[] {
  return flatten({ start: from, segs: [seg], closed: false }, tol).slice(1)
}

/** `pts` as evenly spaced points `h` apart, keeping the first and the last exactly */
function resample(pts: Pt[], h: number): Pt[] {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  const total = cum.at(-1) ?? 0
  const n = Math.max(2, Math.ceil(total / h))
  const out: Pt[] = [pts[0]]
  let j = 1
  for (let i = 1; i < n; i++) {
    const s = (total * i) / n
    while (j < cum.length - 1 && cum[j] < s) j++
    const span = cum[j] - cum[j - 1]
    const t = span < 1e-12 ? 0 : (s - cum[j - 1]) / span
    out.push(add(pts[j - 1], mul(sub(pts[j], pts[j - 1]), t)))
  }
  out.push(pts.at(-1) as Pt)
  return out
}

/** One Gaussian-weighted average of each point with its neighbours, `sigma` points wide */
function blur(pts: Pt[], sigma: number, ring: boolean): Pt[] {
  const n = pts.length
  const reach = Math.ceil(sigma * 3)
  const weights = Array.from({ length: reach + 1 }, (_, k) => Math.exp(-(k * k) / (2 * sigma * sigma)))
  // Past an end the line is continued by turning it about that end, so the end holds and a
  // straight run stays straight
  const at = (i: number): Pt => {
    if (ring) return pts[((i % n) + n) % n]
    if (i < 0) return sub(mul(pts[0], 2), pts[Math.min(n - 1, -i)])
    if (i >= n) return sub(mul(pts[n - 1], 2), pts[Math.max(0, 2 * (n - 1) - i)])
    return pts[i]
  }
  return pts.map((_, i) => {
    let sum: Pt = mul(pts[i], weights[0])
    let total = weights[0]
    for (let k = 1; k <= reach; k++) {
      sum = add(sum, mul(add(at(i - k), at(i + k)), weights[k]))
      total += 2 * weights[k]
    }
    return mul(sum, 1 / total)
  })
}

/**
 * Evens out the points. Averaging twice and taking 2·once − twice keeps the broad shape (a plain
 * average pulls curves inwards) while the jitter, much shorter than `sigma`, still goes.
 */
function even(pts: Pt[], sigma: number, ring: boolean): Pt[] {
  if (pts.length < 3 || !(sigma > 0.3)) return pts
  const once = blur(pts, sigma, ring)
  const twice = blur(once, sigma, ring)
  const out = once.map((p, i) => sub(mul(p, 2), twice[i]))
  if (!ring) {
    out[0] = pts[0]
    out[out.length - 1] = pts[pts.length - 1]
  }
  return out
}

// --- fitting (Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems) ---

const bez = (b: Bezier, t: number): Pt => {
  const s = 1 - t
  return add(add(mul(b.p0, s * s * s), mul(b.c1, 3 * s * s * t)), add(mul(b.c2, 3 * s * t * t), mul(b.p3, t * t * t)))
}
const bezD1 = (b: Bezier, t: number): Pt => {
  const s = 1 - t
  return add(add(mul(sub(b.c1, b.p0), 3 * s * s), mul(sub(b.c2, b.c1), 6 * s * t)), mul(sub(b.p3, b.c2), 3 * t * t))
}
const bezD2 = (b: Bezier, t: number): Pt =>
  add(mul(add(sub(b.c2, mul(b.c1, 2)), b.p0), 6 * (1 - t)), mul(add(sub(b.p3, mul(b.c2, 2)), b.c1), 6 * t))

function chordParams(pts: Pt[]): number[] {
  const u = [0]
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]))
  const total = u.at(-1) || 1
  return u.map((v) => v / total)
}

function generate(pts: Pt[], u: number[], t1: Pt, t2: Pt): Bezier {
  const p0 = pts[0]
  const p3 = pts.at(-1) as Pt
  const c = [
    [0, 0],
    [0, 0],
  ]
  const x = [0, 0]
  for (let i = 0; i < pts.length; i++) {
    const t = u[i]
    const s = 1 - t
    const a1 = mul(t1, 3 * s * s * t)
    const a2 = mul(t2, 3 * s * t * t)
    c[0][0] += dot(a1, a1)
    c[0][1] += dot(a1, a2)
    c[1][1] += dot(a2, a2)
    const tmp = sub(pts[i], add(mul(p0, s * s * s + 3 * s * s * t), mul(p3, 3 * s * t * t + t * t * t)))
    x[0] += dot(a1, tmp)
    x[1] += dot(a2, tmp)
  }
  c[1][0] = c[0][1]
  const det = c[0][0] * c[1][1] - c[1][0] * c[0][1]
  const span = dist(p0, p3)
  let alpha1 = det === 0 ? 0 : (x[0] * c[1][1] - x[1] * c[0][1]) / det
  let alpha2 = det === 0 ? 0 : (c[0][0] * x[1] - c[1][0] * x[0]) / det
  // A handle that comes out backwards, vanishingly short or wildly long: fall back to a third
  const eps = 1e-6 * span
  if (!(alpha1 > eps) || !(alpha2 > eps) || alpha1 > span * 2 || alpha2 > span * 2) alpha1 = alpha2 = span / 3
  return { p0, c1: add(p0, mul(t1, alpha1)), c2: add(p3, mul(t2, alpha2)), p3 }
}

function worst(b: Bezier, pts: Pt[], u: number[]): { error: number; at: number } {
  let error = 0
  let at = Math.floor(pts.length / 2)
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(bez(b, u[i]), pts[i])
    if (d > error) {
      error = d
      at = i
    }
  }
  return { error, at }
}

function reparameterize(b: Bezier, pts: Pt[], u: number[]): number[] {
  return u.map((t, i) => {
    const d = sub(bez(b, t), pts[i])
    const d1 = bezD1(b, t)
    const d2 = bezD2(b, t)
    const den = dot(d1, d1) + dot(d, d2)
    const next = Math.abs(den) < 1e-12 ? t : t - dot(d, d1) / den
    return Math.min(1, Math.max(0, next))
  })
}

function fit(pts: Pt[], t1: Pt, t2: Pt, tol: number, out: Bezier[], depth = 0): void {
  if (pts.length === 2) {
    const third = dist(pts[0], pts[1]) / 3
    out.push({ p0: pts[0], c1: add(pts[0], mul(t1, third)), c2: add(pts[1], mul(t2, third)), p3: pts[1] })
    return
  }
  let u = chordParams(pts)
  let b = generate(pts, u, t1, t2)
  let { error, at } = worst(b, pts, u)
  if (error <= tol || depth > 24) {
    out.push(b)
    return
  }
  if (error <= tol * 4) {
    for (let i = 0; i < 4; i++) {
      u = reparameterize(b, pts, u)
      b = generate(pts, u, t1, t2)
      ;({ error, at } = worst(b, pts, u))
      if (error <= tol) {
        out.push(b)
        return
      }
    }
  }
  at = Math.min(pts.length - 2, Math.max(1, at))
  const centre = unit(sub(pts[at - 1], pts[at + 1]))
  fit(pts.slice(0, at + 1), t1, centre, tol, out, depth + 1)
  fit(pts.slice(at), mul(centre, -1), t2, tol, out, depth + 1)
}

/** Which way the line leaves the first point, judged a few points in so one stray point does not decide it */
function leaving(pts: Pt[]): Pt {
  const k = Math.min(pts.length - 1, 3)
  return unit(sub(pts[k], pts[0]))
}

/** Evens out and fits one stretch of points, ends fixed (or joined, for a ring) */
function smoothStretch(points: Pt[], h: number, sigma: number, tol: number, ring: boolean): Seg[] {
  let pts = resample(points, h)
  if (ring) {
    pts.pop() // the last point is the first again
    pts = even(pts, sigma, true)
    pts = [...pts, pts[0]]
  } else {
    pts = even(pts, sigma, false)
  }
  if (pts.length < 2) return []
  let t1: Pt
  let t2: Pt
  if (ring) {
    t1 = unit(sub(pts[1], pts.at(-2) as Pt))
    t2 = mul(t1, -1)
  } else {
    t1 = leaving(pts)
    t2 = leaving([...pts].reverse())
  }
  const curves: Bezier[] = []
  fit(pts, t1, t2, tol, curves)
  return curves.map((c) => ({ t: 'cubic', c1: c.c1, c2: c.c2, to: c.p3 }))
}

/** A point `s` along the points, measured from the start; out of range wraps for a ring, else clamps */
function along(pts: Pt[], cum: number[], s: number, ring: boolean): Pt {
  const total = cum.at(-1) ?? 0
  if (ring && total > 0) s = ((s % total) + total) % total
  else s = Math.min(total, Math.max(0, s))
  let lo = 0
  let hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= s) lo = mid
    else hi = mid
  }
  const span = cum[hi] - cum[lo]
  const t = span < 1e-12 ? 0 : (s - cum[lo]) / span
  return add(pts[lo], mul(sub(pts[hi], pts[lo]), t))
}

/** Where the points between `a` and `b` along the line sit on average */
function centroid(pts: Pt[], cum: number[], a: number, b: number, ring: boolean): Pt {
  const n = 8
  let sum: Pt = [0, 0]
  for (let i = 0; i <= n; i++) sum = add(sum, along(pts, cum, a + ((b - a) * i) / n, ring))
  return mul(sum, 1 / (n + 1))
}

/**
 * The anchors where the outline turns sharply. The turn is judged on averages over a short reach
 * either side, so the jitter of traced art is not taken for corners.
 */
function cornersOf(line: Pt[], at: number[], ring: boolean, reach: number): Set<number> {
  const cum = [0]
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i - 1], line[i]))
  const total = cum.at(-1) ?? 0
  const out = new Set<number>()
  const limit = Math.cos((CORNER_DEG * Math.PI) / 180)
  at.forEach((i, k) => {
    const s = cum[i]
    if (!ring && (s < reach || s > total - reach)) return
    const before = centroid(line, cum, s - reach, s - reach / 3, ring)
    const middle = centroid(line, cum, s - reach / 6, s + reach / 6, ring)
    const after = centroid(line, cum, s + reach / 3, s + reach, ring)
    const din = unit(sub(middle, before))
    const dout = unit(sub(after, middle))
    if (len(din) > 0 && len(dout) > 0 && dot(din, dout) < limit) out.add(k)
  })
  return out
}

export function smoothPath(path: VPath, opts: SmoothOptions): VPath {
  const { starts, segs } = segmentsOf(path)
  if (segs.length < 2) return path
  const ring = path.closed
  // Anchors: a ring has one per segment, an open path one more for its end
  const anchors = ring ? segs.length : segs.length + 1

  // The whole outline as fine points, remembering where each anchor falls
  const fine = Math.max(1e-6, 1e-4 * Math.max(...starts.map((p) => len(sub(p, starts[0])))) + 1e-6)
  const line: Pt[] = [starts[0]]
  const at: number[] = [0]
  segs.forEach((seg, k) => {
    line.push(...segPoints(starts[k], seg, fine))
    if (k + 1 < anchors) at.push(line.length - 1)
  })
  const xs = line.map((p) => p[0])
  const ys = line.map((p) => p[1])
  const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  if (!(diag > 0)) return path

  const s = Math.min(1, Math.max(0, opts.strength))
  const h = diag * SPACING
  // In points of the even spacing
  const sigma = (MAX_SIGMA * s) / SPACING
  const tol = diag * (0.0005 + 0.002 * s)

  // The anchors that stay where they are
  const fixed = new Set<number>()
  if (!ring) {
    fixed.add(0)
    fixed.add(anchors - 1)
  }
  if (opts.keepCorners)
    for (const k of cornersOf(ring ? line.slice(0, -1) : line, at, ring, diag * CORNER_REACH)) fixed.add(k)
  if (opts.nodes) for (let k = 0; k < anchors; k++) if (!opts.nodes.has(k)) fixed.add(k)
  if (opts.nodes && fixed.size === anchors) return path

  // The points of `count` segments from anchor a, going round
  const pointsFrom = (a: number, count: number): Pt[] => {
    const pts: Pt[] = [starts[a]]
    for (let j = 0, k = a; j < count; j++, k = (k + 1) % segs.length) pts.push(...segPoints(starts[k], segs[k], fine))
    return pts
  }

  if (fixed.size === 0) {
    // A ring with nothing held: smoothed all the way round
    const out = smoothStretch(pointsFrom(0, segs.length), h, sigma, tol, true)
    // The ring starts where its smoothed first point went, which is where it also ends
    const start = out.at(-1)?.to ?? starts[0]
    return close({ start, segs: out, closed: true })
  }

  const order = [...fixed].sort((a, b) => a - b)
  const out: Seg[] = []
  const stretches = ring ? order.length : order.length - 1
  for (let i = 0; i < stretches; i++) {
    const a = order[i]
    const b = order[(i + 1) % order.length]
    const count = (b - a + segs.length) % segs.length || segs.length
    if (count === 1) {
      out.push(segs[a])
      continue
    }
    const fitted = smoothStretch(pointsFrom(a, count), h, sigma, tol, false)
    // The stretch must end exactly on the anchor it runs to
    const end = fitted.at(-1)
    if (end) end.to = starts[b]
    out.push(...fitted)
  }
  const start = starts[order[0]]
  return ring ? close({ start, segs: out, closed: true }) : { start, segs: out, closed: false }
}

/** A ring's last segment lands exactly on its start */
function close(path: VPath): VPath {
  const last = path.segs.at(-1)
  if (last) last.to = path.start
  return path
}
