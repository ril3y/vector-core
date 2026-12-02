/**
 * Editing an outline node by node: move a node or a curve handle, add a node on a segment, take
 * one out, and switch a node between smooth and corner. Pure, in the path's own space; every
 * function returns a new path.
 *
 * Indexes are the ones `editor/handles.ts` gives its node handles: anchor 0 is the path's start
 * and anchor `k` is where segment `k - 1` ends. Segment `segs.length` of a closed path is the
 * straight edge that closes it, when its last point is not already the start.
 */
import { apply } from '../matrix.js'
import type { Matrix, Pt, Seg, VPath } from '../types.js'

/** One node: where it is, and the curve handles on the way in and the way out (null on a straight edge). */
interface Node {
  at: Pt
  in: Pt | null
  out: Pt | null
}

const SAME_MM = 1e-9
const same = (a: Pt, b: Pt): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) < SAME_MM
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const length = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1])

/** A closed path whose last segment already returns to the start: that end is the start node. */
const meets = (path: VPath): boolean => {
  const last = path.segs.at(-1)
  return path.closed && last !== undefined && same(last.to, path.start)
}

function toNodes(path: VPath): Node[] {
  const nodes: Node[] = [{ at: [...path.start], in: null, out: null }]
  // A handle lying on its own node is no handle: two of those make a straight edge.
  const handle = (p: Pt, at: Pt): Pt | null => (same(p, at) ? null : [...p])
  for (const seg of path.segs) {
    const from = nodes[nodes.length - 1]
    if (seg.t === 'cubic') from.out = handle(seg.c1, from.at)
    nodes.push({ at: [...seg.to], in: seg.t === 'cubic' ? handle(seg.c2, seg.to) : null, out: null })
  }
  if (meets(path)) nodes[0].in = nodes.pop()?.in ?? null
  return nodes
}

function fromNodes(nodes: Node[], closed: boolean): VPath {
  const edge = (a: Node, b: Node): Seg =>
    a.out || b.in ? { t: 'cubic', c1: a.out ?? [...a.at], c2: b.in ?? [...b.at], to: b.at } : { t: 'line', to: b.at }
  const segs = nodes.slice(1).map((node, i) => edge(nodes[i], node))
  const last = nodes[nodes.length - 1]
  // A straight way back to the start needs no segment: `closed` says it.
  if (closed && nodes.length > 1 && (last.out || nodes[0].in)) segs.push(edge(last, nodes[0]))
  return { start: nodes[0].at, segs, closed }
}

/** The path after a matrix: a curve under an affine matrix is the curve through the moved points. */
export function pathUnder(path: VPath, m: Matrix): VPath {
  const at = (p: Pt): Pt => apply(m, p)
  return {
    start: at(path.start),
    closed: path.closed,
    segs: path.segs.map((s) =>
      s.t === 'line' ? { t: 'line', to: at(s.to) } : { t: 'cubic', c1: at(s.c1), c2: at(s.c2), to: at(s.to) },
    ),
  }
}

/** How many nodes the path has: a closing point that meets the start is not counted twice. */
export const nodeCount = (path: VPath): number => path.segs.length + (meets(path) ? 0 : 1)

/** How many segments can be split: the edge that closes a path counts. */
export const segmentCount = (path: VPath): number => (path.closed ? nodeCount(path) : path.segs.length)

function pick(nodes: Node[], path: VPath, index: number): number {
  const i = path.closed ? index % nodes.length : index
  if (!Number.isInteger(index) || index < 0 || i >= nodes.length) throw new Error(`There is no node ${index}.`)
  return i
}

/** Moves a node to `to`, taking its two handles with it. */
export function moveNode(path: VPath, index: number, to: Pt): VPath {
  const nodes = toNodes(path)
  const node = nodes[pick(nodes, path, index)]
  const dx = to[0] - node.at[0]
  const dy = to[1] - node.at[1]
  const shift = (p: Pt | null): Pt | null => (p ? [p[0] + dx, p[1] + dy] : null)
  node.in = shift(node.in)
  node.out = shift(node.out)
  node.at = [to[0], to[1]]
  return fromNodes(nodes, path.closed)
}

/** Where node `index` is. */
export function nodeAt(path: VPath, index: number): Pt {
  const nodes = toNodes(path)
  const at = nodes[pick(nodes, path, index)].at
  return [at[0], at[1]]
}

/** The chosen nodes as distinct places in the path: on a closed path the last index is the start again. */
function distinct(nodes: Node[], path: VPath, indexes: Iterable<number>): number[] {
  return [...new Set([...indexes].map((i) => pick(nodes, path, i)))]
}

/** Moves each chosen node by `by`, taking its handles with it. */
export function moveNodes(path: VPath, indexes: Iterable<number>, by: Pt): VPath {
  const nodes = toNodes(path)
  const shift = (p: Pt | null): Pt | null => (p ? [p[0] + by[0], p[1] + by[1]] : null)
  for (const i of distinct(nodes, path, indexes)) {
    const node = nodes[i]
    node.at = shift(node.at) as Pt
    node.in = shift(node.in)
    node.out = shift(node.out)
  }
  return fromNodes(nodes, path.closed)
}

/**
 * Takes out every chosen node. Null when the path would be left with too few to stay (three for
 * a closed path, two for an open one); then nothing is taken out.
 */
export function deleteNodes(path: VPath, indexes: Iterable<number>): VPath | null {
  const nodes = toNodes(path)
  const gone = new Set(distinct(nodes, path, indexes))
  if (nodes.length - gone.size < (path.closed ? 3 : 2)) return null
  return fromNodes(
    nodes.filter((_, i) => !gone.has(i)),
    path.closed,
  )
}

/** The node a curve handle hangs from, and which side of it. */
function handleOf(nodes: Node[], path: VPath, seg: number, role: 'c1' | 'c2'): { node: Node; side: 'in' | 'out' } {
  if (path.segs[seg]?.t !== 'cubic') throw new Error(`Segment ${seg} has no curve handles.`)
  return role === 'c1' ? { node: nodes[seg], side: 'out' } : { node: nodes[pick(nodes, path, seg + 1)], side: 'in' }
}

/** Both handles are out and point opposite ways, so the outline passes through without a bend. */
function smooth(node: Node): boolean {
  if (!node.in || !node.out) return false
  const a = length(node.at, node.in)
  const b = length(node.at, node.out)
  if (a < SAME_MM || b < SAME_MM) return false
  const cross =
    (node.in[0] - node.at[0]) * (node.out[1] - node.at[1]) - (node.in[1] - node.at[1]) * (node.out[0] - node.at[0])
  const dot =
    (node.in[0] - node.at[0]) * (node.out[0] - node.at[0]) + (node.in[1] - node.at[1]) * (node.out[1] - node.at[1])
  return dot < 0 && Math.abs(cross) <= 1e-6 * a * b
}

/** A curve handle as an editor shows it: where it is, and the segment and end to give `moveHandle`. */
export interface HandleInfo {
  at: Pt
  seg: number
  role: 'c1' | 'c2'
}
/** A node as an editor shows it. Its index in the list is the index the other functions here take. */
export interface NodeInfo {
  at: Pt
  /** The handle on the way in and on the way out; null on a straight edge. */
  in: HandleInfo | null
  out: HandleInfo | null
  smooth: boolean
}

/** Every node of the path, once each, with its handles: what a node editor draws. */
export function listNodes(path: VPath): NodeInfo[] {
  const nodes = toNodes(path)
  const last = path.segs.length - 1
  return nodes.map((node, i) => {
    // The way in is the end of the segment before; for the first node of a closed path, of the last one.
    const before = i > 0 ? i - 1 : meets(path) ? last : -1
    return {
      at: [node.at[0], node.at[1]] as Pt,
      in: node.in && path.segs[before]?.t === 'cubic' ? { at: [node.in[0], node.in[1]] as Pt, seg: before, role: 'c2' as const } : null,
      out: node.out && path.segs[i]?.t === 'cubic' ? { at: [node.out[0], node.out[1]] as Pt, seg: i, role: 'c1' as const } : null,
      smooth: smooth(node),
    }
  })
}

export const isSmooth = (path: VPath, index: number): boolean => {
  const nodes = toNodes(path)
  return smooth(nodes[pick(nodes, path, index)])
}

/**
 * Moves the curve handle `c1` or `c2` of a segment. On a smooth node the handle across from it
 * turns to stay opposite and keeps its length; on a corner it is left alone.
 */
export function moveHandle(path: VPath, seg: number, role: 'c1' | 'c2', to: Pt): VPath {
  const nodes = toNodes(path)
  const { node, side } = handleOf(nodes, path, seg, role)
  const other = side === 'in' ? 'out' : 'in'
  const across = node[other]
  const keep = smooth(node) && across ? length(node.at, across) : 0
  node[side] = [to[0], to[1]]
  const reach = length(node.at, to)
  if (keep > 0 && reach > SAME_MM) {
    node[other] = [
      node.at[0] - ((to[0] - node.at[0]) / reach) * keep,
      node.at[1] - ((to[1] - node.at[1]) / reach) * keep,
    ]
  }
  return fromNodes(nodes, path.closed)
}

/** Adds a node on segment `seg` at `t` (strictly between 0 and 1). The outline keeps its shape. */
export function insertNode(path: VPath, seg: number, t: number): VPath {
  const nodes = toNodes(path)
  if (!Number.isInteger(seg) || seg < 0 || seg >= segmentCount(path)) throw new Error(`There is no segment ${seg}.`)
  if (!(t > 0 && t < 1)) throw new Error('A node is added inside a segment, not at its end.')
  const a = nodes[seg]
  const b = nodes[(seg + 1) % nodes.length]
  let added: Node
  if (!a.out && !b.in) {
    added = { at: lerp(a.at, b.at, t), in: null, out: null }
  } else {
    // De Casteljau: the two halves are the same curve, so nothing moves.
    const c1 = a.out ?? a.at
    const c2 = b.in ?? b.at
    const q0 = lerp(a.at, c1, t)
    const q1 = lerp(c1, c2, t)
    const q2 = lerp(c2, b.at, t)
    const r0 = lerp(q0, q1, t)
    const r1 = lerp(q1, q2, t)
    a.out = q0
    b.in = q2
    added = { at: lerp(r0, r1, t), in: r0, out: r1 }
  }
  nodes.splice(seg + 1, 0, added)
  return fromNodes(nodes, path.closed)
}

/**
 * Takes a node out; its two neighbours are joined, keeping their own handles. Null when the path
 * cannot lose one: a closed path needs three nodes left to enclose anything, an open one two.
 */
export function deleteNode(path: VPath, index: number): VPath | null {
  const nodes = toNodes(path)
  const i = pick(nodes, path, index)
  if (nodes.length <= (path.closed ? 3 : 2)) return null
  nodes.splice(i, 1)
  return fromNodes(nodes, path.closed)
}

/** How far a new smooth handle reaches towards the neighbouring node. */
const HANDLE_SHARE = 1 / 3

/**
 * Smooth to corner: both handles are drawn in. Corner to smooth: handles are put out along the
 * line between the two neighbours, a third of the way to each.
 */
export function toggleSmooth(path: VPath, index: number): VPath {
  const nodes = toNodes(path)
  const i = pick(nodes, path, index)
  const node = nodes[i]
  const neighbour = (step: number): Node | null => {
    const j = i + step
    if (path.closed) return nodes.length > 1 ? nodes[(j + nodes.length) % nodes.length] : null
    return nodes[j] ?? null
  }
  const before = neighbour(-1)
  const after = neighbour(1)
  const ended = (!before && node.out !== null) || (!after && node.in !== null)
  if (smooth(node) || ended) {
    node.in = null
    node.out = null
    return fromNodes(nodes, path.closed)
  }
  const from = before?.at ?? node.at
  const to = after?.at ?? node.at
  const span = length(from, to)
  if (span < SAME_MM) return path
  const dir: Pt = [(to[0] - from[0]) / span, (to[1] - from[1]) / span]
  const reach = (other: Node): number => length(node.at, other.at) * HANDLE_SHARE
  if (before) node.in = [node.at[0] - dir[0] * reach(before), node.at[1] - dir[1] * reach(before)]
  if (after) node.out = [node.at[0] + dir[0] * reach(after), node.at[1] + dir[1] * reach(after)]
  return fromNodes(nodes, path.closed)
}

/** The ends and handles of segment `seg`, the closing edge included. */
function segment(nodes: Node[], seg: number): [Pt, Pt, Pt, Pt] | [Pt, Pt] {
  const a = nodes[seg]
  const b = nodes[(seg + 1) % nodes.length]
  return a.out || b.in ? [a.at, a.out ?? a.at, b.in ?? b.at, b.at] : [a.at, b.at]
}

function pointAt(s: [Pt, Pt, Pt, Pt] | [Pt, Pt], t: number): Pt {
  if (s.length === 2) return lerp(s[0], s[1], t)
  const q0 = lerp(s[0], s[1], t)
  const q1 = lerp(s[1], s[2], t)
  const q2 = lerp(s[2], s[3], t)
  return lerp(lerp(q0, q1, t), lerp(q1, q2, t), t)
}

const SAMPLES = 24

/** The place on the path nearest a point: which segment, how far along it, and how far away. */
export function nearestOnPath(path: VPath, pt: Pt): { seg: number; t: number; distance: number } {
  const nodes = toNodes(path)
  let best = { seg: 0, t: 0, distance: Infinity }
  for (let seg = 0; seg < segmentCount(path); seg++) {
    const s = segment(nodes, seg)
    const off = (t: number): number => length(pointAt(s, t), pt)
    let t = 0
    if (s.length === 2) {
      const dx = s[1][0] - s[0][0]
      const dy = s[1][1] - s[0][1]
      t = Math.max(0, Math.min(1, ((pt[0] - s[0][0]) * dx + (pt[1] - s[0][1]) * dy) / (dx * dx + dy * dy || 1)))
    } else {
      // The nearest sample, then closer and closer around it.
      for (let i = 1; i <= SAMPLES; i++) if (off(i / SAMPLES) < off(t)) t = i / SAMPLES
      for (let step = 1 / SAMPLES; step > 1e-7; step /= 2) {
        for (const near of [t - step, t + step]) {
          const clamped = Math.max(0, Math.min(1, near))
          if (off(clamped) < off(t)) t = clamped
        }
      }
    }
    if (off(t) < best.distance) best = { seg, t, distance: off(t) }
  }
  return best
}
