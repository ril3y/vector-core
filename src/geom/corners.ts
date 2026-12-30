/**
 * The corners of an outline: finding them, sharp or already rounded, and setting their radius. A corner is where two
 * straight sides meet; a rounded one is an arc that runs on smoothly from both, and it is read as the point where its
 * sides would meet and the radius of its arc. So a radius can be set, set again and set back to 0, and the outline
 * comes back as it was. Pure, in the path's own space; every function returns a new path.
 *
 * Arcs are written as cubic curves of a quarter circle or less, as `roundedRect` writes its corners, so each stays
 * within a hair of its circle. Where a curve meets a side or another curve there is no corner to set: such places are
 * only counted, so a caller can say they were left.
 *
 * Corners are numbered from the one the path starts at, in the path's own order, and setting a radius keeps that
 * numbering. Nodes are numbered as `nodes.ts` numbers them.
 */
import type { Pt, Seg, VPath } from '../types.js'
import { nodeCount } from './nodes.js'

type Cubic = Extract<Seg, { t: 'cubic' }>

/**
 * A change of direction smaller than this, in degrees, is no corner, and neither is one within it of turning right
 * back. Traced and imported outlines are full of such bends where a straight side was meant, and rounding one moves
 * the outline by under a ten-thousandth of the radius.
 */
export const MIN_TURN_DEG = 1
/**
 * What a side always keeps of its length, in millimetres, when the corners at its ends are made as large as it allows.
 * With nothing left between them, two arcs would read as one, and the side and its two corners would be lost.
 */
export const KEEP_MM = 0.01

const MIN_TURN = (MIN_TURN_DEG * Math.PI) / 180
/** Shorter than this a side is no side at all, as a point written twice. */
const NOTHING = 1e-9
/** How nearly an arc's end must run the way the side beside it does, and its pieces run on from each other. */
const SMOOTH = (0.5 * Math.PI) / 180
/**
 * How near to its circle an arc must stay: a thousandth of its radius, for the cubic's own error, and half a micron,
 * for points written to four places and read back.
 */
const NEAR_MM = 5e-4
const near = (r: number): number => 1e-3 * r + NEAR_MM
/** Radii this close are the same radius, so asking again for the one a corner has changes nothing. */
const SAME_RADIUS = 5e-4

/** One corner of an outline. */
export interface Corner {
  /** Where its two sides meet, which is the corner's own point when it is sharp. */
  at: Pt
  /** The radius of its arc, 0 when it is sharp. */
  radius: number
  /** How far the outline turns there, in degrees. */
  turn: number
  /** The ways its two sides run, into it and out of it, as directions of length 1. */
  ways: [Pt, Pt]
  /** Its nodes: the one point of a sharp corner, or every node of its arc, from end to end. */
  nodes: number[]
}

export interface CornersFound {
  corners: Corner[]
  /** Places where a curve meets a side or another curve at an angle, which are not corners here. */
  curves: number
}

export interface CornersSet {
  /** The outline with the corners set, or the one given when none of them changes. */
  path: VPath
  /** Corners asked for that the outline has. */
  asked: number
  /** Of those, the ones whose radius changed. */
  changed: number
  /** Of those asked, the ones given less than asked, as the sides beside them are too short. */
  smaller: number
  /** Places where a curve meets a side or another curve at an angle, left as they are. */
  curves: number
  /** For each node of the outline given, its nodes in the new one: a sharp corner rounded becomes both ends of its arc. */
  moved: number[][]
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k]
const len = (a: Pt): number => Math.hypot(a[0], a[1])
const dist = (a: Pt, b: Pt): number => len(sub(a, b))
const unit = (a: Pt): Pt => {
  const l = len(a)
  return l > 0 ? [a[0] / l, a[1] / l] : [0, 0]
}
const cross = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0]
const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1]
/** The angle between two directions, 0 to pi. */
const angleOf = (u: Pt, w: Pt): number => Math.acos(Math.max(-1, Math.min(1, dot(u, w))))
const turnBy = (a: Pt, angle: number): Pt => [
  a[0] * Math.cos(angle) - a[1] * Math.sin(angle),
  a[0] * Math.sin(angle) + a[1] * Math.cos(angle),
]
const copy = (s: Seg): Seg =>
  s.t === 'line' ? { t: 'line', to: [...s.to] } : { t: 'cubic', c1: [...s.c1], c2: [...s.c2], to: [...s.to] }

/** One piece of the outline from `a`, with the nodes it runs from and to. */
interface Edge {
  a: Pt
  seg: Seg
  from: number
  to: number
}
const isLine = (e: Edge): boolean => e.seg.t === 'line'
/** The way an edge leaves its start and comes into its end, from the first of its points that differs. */
function leaving(e: Edge): Pt {
  const s = e.seg
  for (const p of s.t === 'line' ? [s.to] : [s.c1, s.c2, s.to]) if (dist(p, e.a) > NOTHING) return unit(sub(p, e.a))
  return [0, 0]
}
function arriving(e: Edge): Pt {
  const s = e.seg
  for (const p of s.t === 'line' ? [e.a] : [s.c2, s.c1, e.a]) if (dist(s.to, p) > NOTHING) return unit(sub(s.to, p))
  return [0, 0]
}
function pointOn(e: Edge, t: number): Pt {
  const s = e.seg as Cubic
  const u = 1 - t
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  return [0, 1].map((i) => k[0] * e.a[i] + k[1] * s.c1[i] + k[2] * s.c2[i] + k[3] * s.to[i]) as Pt
}

/** The edges of an outline, with sides of no length left out and the closing side of a closed one written out. */
function edgesOf(path: VPath, count: number): Edge[] {
  const node = (i: number): number => i % count
  const edges: Edge[] = []
  let from = path.start
  path.segs.forEach((seg, i) => {
    if (!(seg.t === 'line' && dist(seg.to, from) <= NOTHING)) edges.push({ a: from, seg, from: node(i), to: node(i + 1) })
    from = seg.to
  })
  if (path.closed && dist(path.start, from) > NOTHING) {
    edges.push({ a: from, seg: { t: 'line', to: path.start }, from: node(path.segs.length), to: 0 })
  }
  return edges
}

/** The nodes from `a` to `b`, going round a closed outline past its start. */
function span(a: number, b: number, count: number): number[] {
  const out = [a]
  for (let i = a; i !== b && out.length <= count; ) out.push((i = (i + 1) % count))
  return out
}

/** A rounded corner as read: its arc's ends and their directions, its radius and the point its sides would meet at. */
interface Arc {
  p: Pt
  q: Pt
  tp: Pt
  tq: Pt
  radius: number
  at: Pt
  segs: Seg[]
  nodes: number[]
}

/** How far curves turn from end to end, with the side they turn to by its sign, or null where they do not run on from each other. */
function sweepOf(pieces: Edge[]): number | null {
  let sweep = 0
  for (let i = 0; i < pieces.length; i++) {
    const s = leaving(pieces[i])
    const e = arriving(pieces[i])
    if (i > 0 && angleOf(arriving(pieces[i - 1]), s) > SMOOTH) return null
    sweep += Math.atan2(cross(s, e), dot(s, e))
  }
  return sweep
}

/** Curves read as one arc of a circle that turns by a corner's worth, or null. */
function arcOf(pieces: Edge[], count: number): Arc | null {
  const sweep = sweepOf(pieces)
  if (sweep === null) return null
  const turn = Math.abs(sweep)
  if (turn < MIN_TURN || turn > Math.PI - MIN_TURN) return null
  const first = pieces[0]
  const last = pieces[pieces.length - 1]
  const p = first.a
  const q = last.seg.to
  const tp = leaving(first)
  const tq = arriving(last)
  const radius = dist(p, q) / (2 * Math.sin(turn / 2))
  const side = Math.sign(sweep)
  const centre = add(p, mul([-tp[1] * side, tp[0] * side], radius))
  const off = (x: Pt): number => Math.abs(dist(x, centre) - radius)
  if (off(q) > near(radius)) return null
  for (const e of pieces) for (const t of [0.25, 0.5, 0.75]) if (off(pointOn(e, t)) > near(radius)) return null
  const reach = radius * Math.tan(turn / 2)
  const at = mul(add(add(p, mul(tp, reach)), sub(q, mul(tq, reach))), 0.5)
  return { p, q, tp, tq, radius, at, segs: pieces.map((e) => e.seg), nodes: span(first.from, last.to, count) }
}

/** Whether a straight side runs on smoothly from an arc's end at `at`, going `t` there. */
function runsOn(d: Pt, t: Pt): boolean {
  if (dot(d, t) <= 0) return false
  // A long side must point the arc's way; a short one need only stay within a hair of it.
  return angleOf(unit(d), t) <= SMOOTH || Math.abs(cross(d, t)) <= NEAR_MM
}

/**
 * Curves between two straight sides read as rounded corners: one arc, or, where they turn right round as the end of a
 * slot does, the two corners of a side used up between them. Null when they are not.
 */
function cornersIn(run: Edge[], before: Edge, after: Edge, count: number): Arc[] | null {
  const sweep = sweepOf(run)
  if (sweep === null) return null
  let arcs: Arc[] | null = null
  if (Math.abs(sweep) <= Math.PI - MIN_TURN) {
    const one = arcOf(run, count)
    arcs = one && [one]
  } else if (Math.abs(sweep) < Math.PI + MIN_TURN && run.length > 1) {
    // Split where the curves have turned half way.
    let at = 1
    let turned = 0
    let best = Infinity
    for (let m = 1; m < run.length; m++) {
      turned += Math.abs(sweepOf([run[m - 1]]) ?? 0)
      const miss = Math.abs(turned - Math.abs(sweep) / 2)
      if (miss < best) [best, at] = [miss, m]
    }
    const one = arcOf(run.slice(0, at), count)
    const two = arcOf(run.slice(at), count)
    arcs = one && two && [one, two]
  }
  if (!arcs) return null
  const fits = runsOn(sub(arcs[0].p, before.a), arcs[0].tp) && runsOn(sub(after.seg.to, arcs[arcs.length - 1].q), arcs[arcs.length - 1].tq)
  return fits ? arcs : null
}

/** A piece of the outline between two joints: a straight side, or a curve kept as it is. */
interface Part {
  line: boolean
  /** The curve, for a curve; null for a side used up between two arcs. */
  seg: Seg | null
  a: Pt
  b: Pt
  from: number
  to: number
}

/** Where one part meets the next. */
interface Joint {
  at: Pt
  arc: Arc | null
  nodes: number[]
  spot: Spot | null
}

/** A corner as this file works on it. */
interface Spot {
  index: number
  joint: Joint
  /** The part before it and the part after. */
  before: number
  after: number
  at: Pt
  /** The ways its sides run, into it and out of it. */
  u: Pt
  w: Pt
  turn: number
  radius: number
  arc: Arc | null
}

interface Reading {
  closed: boolean
  count: number
  parts: Part[]
  /** The joint before each part: every one on a closed outline, none before the first on an open one. */
  joints: (Joint | null)[]
  spots: Spot[]
  curves: number
  /** On an open outline, the nodes at its two ends. */
  ends: [number[], number[]]
}

function read(path: VPath): Reading {
  const count = nodeCount(path)
  const edges = edgesOf(path, count)
  const n = edges.length
  const closed = path.closed
  // On a closed outline, start from the beginning of the curves its start is part of, so none are split in two.
  let s = 0
  if (closed && n && !isLine(edges[0]) && edges.some(isLine)) while (!isLine(edges[(s + n - 1) % n])) s = (s + n - 1) % n
  const order = [...edges.slice(s), ...edges.slice(0, s)]

  const parts: Part[] = []
  const arcAt = new Map<number, Arc>()
  for (let i = 0; i < n; ) {
    const e = order[i]
    if (isLine(e)) {
      parts.push({ line: true, seg: e.seg, a: e.a, b: e.seg.to, from: e.from, to: e.to })
      i++
      continue
    }
    let j = i
    while (j < n && !isLine(order[j])) j++
    const run = order.slice(i, j)
    const before = i > 0 ? order[i - 1] : closed ? order[n - 1] : null
    const after = j < n ? order[j] : closed ? order[0] : null
    const arcs = before && after && isLine(before) && isLine(after) ? cornersIn(run, before, after, count) : null
    if (arcs) {
      arcAt.set(parts.length, arcs[0])
      if (arcs.length === 2) {
        const gap = arcs[0].nodes[arcs[0].nodes.length - 1]
        parts.push({ line: true, seg: null, a: arcs[0].q, b: arcs[0].q, from: gap, to: gap })
        arcAt.set(parts.length, arcs[1])
      }
    } else {
      for (const e of run) parts.push({ line: false, seg: e.seg, a: e.a, b: e.seg.to, from: e.from, to: e.to })
    }
    i = j
  }
  const m = parts.length
  // Curves that close a closed outline round the corner at its start.
  if (closed && arcAt.has(m)) {
    arcAt.set(0, arcAt.get(m)!)
    arcAt.delete(m)
  }

  const joints: (Joint | null)[] = parts.map((part, k) => {
    if (!closed && k === 0) return null
    const arc = arcAt.get(k) ?? null
    const prev = parts[(k + m - 1) % m]
    return { at: arc ? arc.at : part.a, arc, nodes: arc ? arc.nodes : span(prev.to, part.from, count), spot: null }
  })
  const after = (k: number): Joint | null => (closed ? joints[(k + 1) % m] : k + 1 < m ? joints[k + 1] : null)
  // Each side as it would be with its corners sharp.
  const from = (k: number): Pt => joints[k]?.at ?? parts[k].a
  const to = (k: number): Pt => after(k)?.at ?? parts[k].b
  const runOf = (k: number, end: 'in' | 'out'): Pt => {
    const part = parts[k]
    if (part.line) return unit(sub(to(k), from(k)))
    const e: Edge = { a: part.a, seg: part.seg!, from: part.from, to: part.to }
    return end === 'in' ? arriving(e) : leaving(e)
  }

  const spots: Spot[] = []
  let curves = 0
  joints.forEach((joint, k) => {
    if (!joint) return
    const b = (k + m - 1) % m
    const u = runOf(b, 'in')
    const w = runOf(k, 'out')
    const turn = angleOf(u, w)
    const corner = turn >= MIN_TURN && turn <= Math.PI - MIN_TURN
    if (!(parts[b].line && parts[k].line)) {
      if (corner && len(u) > 0 && len(w) > 0) curves++
      return
    }
    if (!joint.arc && (!corner || !len(u) || !len(w))) return
    const spot: Spot = {
      index: spots.length,
      joint,
      before: b,
      after: k,
      at: joint.at,
      u: len(u) ? u : joint.arc!.tp,
      w: len(w) ? w : joint.arc!.tq,
      turn: len(u) && len(w) ? turn : angleOf(joint.arc!.tp, joint.arc!.tq),
      radius: joint.arc ? joint.arc.radius : 0,
      arc: joint.arc,
    }
    joint.spot = spot
    spots.push(spot)
  })
  const ends: [number[], number[]] = closed || !m ? [[], []] : [span(0, parts[0].from, count), span(parts[m - 1].to, count - 1, count)]
  return { closed, count, parts, joints, spots, curves, ends }
}

/** The corners of one outline, from the one its start is at, and how many places a curve meets something at an angle. */
export function findCorners(path: VPath): CornersFound {
  const { spots, curves } = read(path)
  return {
    corners: spots.map((s) => ({
      at: [...s.at],
      radius: s.radius,
      turn: (s.turn * 180) / Math.PI,
      ways: [[...s.u], [...s.w]],
      nodes: [...s.joint.nodes],
    })),
    curves,
  }
}

/** How much of the side before (`in`) or after (`out`) a corner its arc takes now. */
const used = (s: Spot, end: 'in' | 'out'): number => (s.arc ? dist(s.at, end === 'in' ? s.arc.p : s.arc.q) : 0)

/** Each side between corners, as it is with them sharp, and the corner at each of its ends. */
function sides(r: Reading): { length: number; start: Spot | null; end: Spot | null }[] {
  const m = r.parts.length
  const after = (k: number): Joint | null => (r.closed ? r.joints[(k + 1) % m] : k + 1 < m ? r.joints[k + 1] : null)
  return r.parts.flatMap((part, k) => {
    if (!part.line) return []
    const start = r.joints[k]
    const end = after(k)
    return [{ length: dist(end?.at ?? part.b, start?.at ?? part.a), start: start?.spot ?? null, end: end?.spot ?? null }]
  })
}

function askedOf(r: Reading, which: Iterable<number> | undefined): Set<Spot> {
  if (which === undefined) return new Set(r.spots)
  const out = new Set<Spot>()
  for (const i of which) if (r.spots[i]) out.add(r.spots[i])
  return out
}

/**
 * The largest radius the corners asked for (all, when `which` is left out) can have together, with the others as they
 * are, before a side is too short for them. 0 when there are none.
 */
export function mostRadius(path: VPath, which?: Iterable<number>): number {
  const r = read(path)
  const asked = askedOf(r, which)
  let most = Infinity
  for (const side of sides(r)) {
    const t = (s: Spot | null): number => (s && asked.has(s) ? Math.tan(s.turn / 2) : 0)
    const fixed = (side.start && !asked.has(side.start) ? used(side.start, 'out') : 0) + (side.end && !asked.has(side.end) ? used(side.end, 'in') : 0)
    const want = t(side.start) + t(side.end)
    if (want > 0) most = Math.min(most, Math.max(0, side.length - KEEP_MM - fixed) / want)
  }
  return Number.isFinite(most) ? most : 0
}

/**
 * The arc of radius `r` from `from`, going `u`, that turns by `turn` toward the side `sign` gives and ends at `to`,
 * as cubic curves of a quarter circle or less.
 */
function arc(from: Pt, to: Pt, u: Pt, turn: number, r: number, sign: number): Seg[] {
  const centre = add(from, mul([-sign * u[1], sign * u[0]], r))
  const pieces = Math.ceil(turn / (Math.PI / 2) - 1e-9)
  const step = turn / pieces
  // The handle of a cubic that follows a circle through an angle of `step`.
  const handle = (4 / 3) * Math.tan(step / 4) * r
  const out: Seg[] = []
  let p = from
  for (let i = 1; i <= pieces; i++) {
    const next = i === pieces ? to : add(centre, turnBy(sub(from, centre), sign * step * i))
    const t0 = turnBy(u, sign * step * (i - 1))
    const t1 = turnBy(u, sign * step * i)
    out.push({ t: 'cubic', c1: add(p, mul(t0, handle)), c2: sub(next, mul(t1, handle)), to: next })
    p = next
  }
  return out
}

/**
 * One outline with the corners asked for (all, when `which` is left out, else their numbers from `findCorners`) set
 * to `radius`: 0 makes them sharp. A side too short for the corners at its ends is shared between those asked for, in
 * proportion to what each would take, after what the others already use, and always keeps `KEEP_MM`. Corners not
 * asked for, and those already at the radius, are written as they were. An open outline's ends stay where they are.
 */
export function setCorners(path: VPath, radius: number, which?: Iterable<number>): CornersSet {
  if (!Number.isFinite(radius) || radius < 0) throw new Error("A corner's radius must be a length of zero or more.")
  const r = read(path)
  const asked = askedOf(r, which)
  const same = (): CornersSet => ({
    path,
    asked: asked.size,
    changed: 0,
    smaller,
    curves: r.curves,
    moved: Array.from({ length: r.count }, (_, i) => [i]),
  })

  // What each side can give the corners asked for at its ends, shared in proportion when it cannot give them all.
  const want = new Map<Spot, number>()
  for (const s of asked) want.set(s, radius * Math.tan(s.turn / 2))
  const give = new Map<Spot, number>()
  const offer = (s: Spot, v: number): void => {
    give.set(s, Math.min(give.get(s) ?? Infinity, v))
  }
  for (const side of sides(r)) {
    const ends = [side.start, side.end].filter((s): s is Spot => !!s && asked.has(s))
    if (!ends.length) continue
    const fixed = (side.start && !asked.has(side.start) ? used(side.start, 'out') : 0) + (side.end && !asked.has(side.end) ? used(side.end, 'in') : 0)
    const room = Math.max(0, side.length - KEEP_MM - fixed)
    const total = ends.reduce((sum, s) => sum + want.get(s)!, 0)
    for (const s of ends) offer(s, total <= room ? want.get(s)! : (room * want.get(s)!) / total)
  }
  const cut = new Map<Spot, number>()
  let smaller = 0
  for (const s of asked) {
    const c = Math.min(want.get(s)!, give.get(s) ?? 0)
    if (c < want.get(s)! * (1 - 1e-9)) smaller++
    const to = c / Math.tan(s.turn / 2)
    if (Math.abs(to - s.radius) > SAME_RADIUS) cut.set(s, c)
  }
  if (!cut.size) return same()

  // Where each part now starts and ends.
  const m = r.parts.length
  const jointAfter = (k: number): Joint | null => (r.closed ? r.joints[(k + 1) % m] : k + 1 < m ? r.joints[k + 1] : null)
  const startOf = (k: number): Pt => {
    const s = r.joints[k]?.spot
    if (!s) return r.parts[k].a
    if (cut.has(s)) return add(s.at, mul(s.w, cut.get(s)!))
    return s.arc ? s.arc.q : s.at
  }
  const endOf = (k: number): Pt => {
    const s = jointAfter(k)?.spot
    if (!s) return r.parts[k].b
    if (cut.has(s)) return sub(s.at, mul(s.u, cut.get(s)!))
    return s.arc ? s.arc.p : s.at
  }

  const segs: Seg[] = []
  let at: Pt = r.closed ? endOf(m - 1) : r.parts[0].a
  const start = at
  const placed = new Map<Joint, number[]>()
  const joint = (j: Joint | null, next: number): void => {
    if (!j) return
    const nodes = [segs.length]
    const s = j.spot
    if (s && cut.has(s) && cut.get(s)! > 0) {
      const to = startOf(next)
      segs.push(...arc(at, to, s.u, s.turn, cut.get(s)! / Math.tan(s.turn / 2), Math.sign(cross(s.u, s.w))))
      at = to
    } else if (s?.arc && !cut.has(s)) {
      segs.push(...s.arc.segs.map(copy))
      at = s.arc.q
    }
    for (let i = nodes[0] + 1; i <= segs.length; i++) nodes.push(i)
    placed.set(j, nodes)
  }
  if (r.closed) joint(r.joints[0], 0)
  for (let k = 0; k < m; k++) {
    if (k > 0) joint(r.joints[k], k)
    const part = r.parts[k]
    if (part.line) {
      const end = endOf(k)
      if (dist(end, at) > NOTHING) segs.push({ t: 'line', to: end })
      at = end
    } else {
      segs.push(copy(part.seg!))
      at = part.b
    }
  }
  // A straight way back to the start needs no segment: `closed` says it.
  const last = segs[segs.length - 1]
  if (r.closed && last?.t === 'line' && dist(last.to, start) <= NOTHING) segs.pop()

  const out: VPath = { start: [...start], segs, closed: r.closed }
  const total = segs.length
  // On a closed outline, the end of a closing side left to `closed` is the start again, and so is the end of the last
  // segment when it comes back to the start; when it does not, that end is a node of its own.
  const meets = r.closed && total > 0 && dist(segs[total - 1].to, start) <= NOTHING
  const fix = (i: number): number => (r.closed && (i > total || (i === total && meets)) ? 0 : i)
  const moved: number[][] = Array.from({ length: r.count }, () => [])
  const send = (olds: number[], news: number[]): void => {
    for (const o of olds) for (const v of news.map(fix)) if (!moved[o].includes(v)) moved[o].push(v)
  }
  for (const [j, nodes] of placed) send(j.nodes, nodes)
  if (!r.closed) {
    send(r.ends[0], [0])
    send(r.ends[1], [total])
  }
  return { path: out, asked: asked.size, changed: cut.size, smaller, curves: r.curves, moved }
}

/** Every corner of these outlines set to one radius, with the counts of all of them together. */
export function roundCorners(
  paths: VPath[],
  radius: number,
): { paths: VPath[]; asked: number; changed: number; smaller: number; curves: number } {
  const out = { paths: [] as VPath[], asked: 0, changed: 0, smaller: 0, curves: 0 }
  for (const p of paths) {
    const r = setCorners(p, radius)
    out.paths.push(r.path)
    out.asked += r.asked
    out.changed += r.changed
    out.smaller += r.smaller
    out.curves += r.curves
  }
  return out
}
