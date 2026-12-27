/**
 * The number work of the SVG importer: lengths, transforms, basic shapes, arcs and path data.
 *
 * Split out of `svgImport.ts` (both ported from graphtec `src/import/svg.ts`). Everything here is
 * in SVG user units with y down and knows nothing about colours, layers or millimetres on the
 * field. Whatever cannot be read exactly is reported as such, never guessed.
 */
import { multiply } from './matrix.js'
import type { Matrix, Pt, Seg, VPath } from './types.js'

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/

export const MM_PER: Record<string, number> = {
  mm: 1,
  cm: 10,
  in: 25.4,
  pt: 25.4 / 72,
  pc: 25.4 / 6,
  px: 25.4 / 96,
  '': 25.4 / 96,
}

/** A length such as "4in" or "96" in millimetres, or null when it is not a plain length. */
export function lengthToMm(v: string | null): number | null {
  if (!v) return null
  const m = new RegExp(`^\\s*(${NUMBER.source})\\s*([a-zA-Z]*)\\s*$`).exec(v)
  if (!m) return null
  const per = MM_PER[m[2].toLowerCase()]
  return per === undefined ? null : Number(m[1]) * per
}

/** True for text that is one plain number, with an optional "px". */
export function plainNumber(raw: string): number | null {
  const t = raw.trim().replace(/px$/, '')
  if (!new RegExp(`^${NUMBER.source}$`).test(t)) return null
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

/** Returns null when the transform cannot be read exactly (unit suffixes, unknown functions). */
export function parseTransform(s: string | null | undefined): Matrix | null {
  let out: Matrix = [1, 0, 0, 1, 0, 0]
  if (!s || s.trim() === '' || s.trim() === 'none') return out
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g
  let matched = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    matched += m[0].length
    // CSS transforms write lengths with "px"; that is the same as a bare number here.
    const a = m[2]
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((t) => Number(t.replace(/px$/, '')))
    if (a.some((v) => !Number.isFinite(v))) return null
    const n = (i: number, d = 0) => a[i] ?? d
    const tan = (deg: number) => Math.tan((deg * Math.PI) / 180)
    let t: Matrix
    switch (m[1]) {
      case 'matrix':
        t = [n(0, 1), n(1), n(2), n(3, 1), n(4), n(5)]
        break
      case 'translate':
        t = [1, 0, 0, 1, n(0), n(1)]
        break
      case 'scale':
        t = [n(0, 1), 0, 0, a.length > 1 ? n(1) : n(0, 1), 0, 0]
        break
      case 'rotate': {
        const r = (n(0) * Math.PI) / 180
        const rot: Matrix = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]
        t = a.length >= 3 ? multiply(multiply([1, 0, 0, 1, n(1), n(2)], rot), [1, 0, 0, 1, -n(1), -n(2)]) : rot
        break
      }
      case 'skewX':
        t = [1, 0, tan(n(0)), 1, 0, 0]
        break
      case 'skewY':
        t = [1, tan(n(0)), 0, 1, 0, 0]
        break
      default:
        return null
    }
    out = multiply(out, t)
  }
  // Anything left over besides separators means part of the transform was not understood.
  return s.replace(re, '').replace(/[\s,]/g, '') === '' && matched > 0 ? out : null
}

const KAPPA = 0.5522847498307936
const cubic = (c1: Pt, c2: Pt, to: Pt): Seg => ({ t: 'cubic', c1, c2, to })
const line = (to: Pt): Seg => ({ t: 'line', to })

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): VPath | null {
  if (!(rx > 0) || !(ry > 0)) return null
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  return {
    start: [cx + rx, cy],
    closed: true,
    segs: [
      cubic([cx + rx, cy + ky], [cx + kx, cy + ry], [cx, cy + ry]),
      cubic([cx - kx, cy + ry], [cx - rx, cy + ky], [cx - rx, cy]),
      cubic([cx - rx, cy - ky], [cx - kx, cy - ry], [cx, cy - ry]),
      cubic([cx + kx, cy - ry], [cx + rx, cy - ky], [cx + rx, cy]),
    ],
  }
}

export function polyPath(pts: Pt[], closed: boolean): VPath | null {
  if (pts.length < 2) return null
  return { start: pts[0], closed, segs: pts.slice(1).map(line) }
}

export function roundedRectPath(x: number, y: number, w: number, h: number, rx: number, ry: number): VPath {
  const kx = rx * (1 - KAPPA)
  const ky = ry * (1 - KAPPA)
  return {
    start: [x + rx, y],
    closed: true,
    segs: [
      line([x + w - rx, y]),
      cubic([x + w - kx, y], [x + w, y + ky], [x + w, y + ry]),
      line([x + w, y + h - ry]),
      cubic([x + w, y + h - ky], [x + w - kx, y + h], [x + w - rx, y + h]),
      line([x + rx, y + h]),
      cubic([x + kx, y + h], [x, y + h - ky], [x, y + h - ry]),
      line([x, y + ry]),
      cubic([x, y + ky], [x + kx, y], [x + rx, y]),
    ],
  }
}

/** Point list for polyline and polygon; null when any value is not a plain number. */
export function parsePoints(s: string | null): Pt[] | null {
  const n = (s ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
  if (n.some((v) => !Number.isFinite(v))) return null
  const pts: Pt[] = []
  for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]])
  return pts
}

/** Plain-number attributes. Null means one is present but not a plain number ("50%", "15mm"). */
export function numbers(el: Element, ...names: string[]): number[] | null {
  const out: number[] = []
  for (const name of names) {
    const raw = el.getAttribute(name)
    const v = raw === null || raw.trim() === '' ? 0 : plainNumber(raw)
    if (v === null) return null
    out.push(v)
  }
  return out
}

/** Geometry of one shape element in user units, or why it cannot be used. */
export function shapeOf(el: Element, tag: string): VPath[] | 'data' | 'units' {
  const one = (p: VPath | null): VPath[] => (p ? [p] : [])
  switch (tag) {
    case 'path': {
      const r = parsePathData(el.getAttribute('d'))
      return r.complete ? r.paths : 'data'
    }
    case 'rect': {
      const v = numbers(el, 'x', 'y', 'width', 'height', 'rx', 'ry')
      if (!v) return 'units'
      const [x, y, w, h] = v
      if (!(w > 0) || !(h > 0)) return []
      const rx = Math.max(0, Math.min(el.hasAttribute('rx') ? v[4] : v[5], w / 2))
      const ry = Math.max(0, Math.min(el.hasAttribute('ry') ? v[5] : v[4], h / 2))
      if (rx > 0 && ry > 0) return [roundedRectPath(x, y, w, h, rx, ry)]
      return one(polyPath([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true)) // prettier-ignore
    }
    case 'circle': {
      const v = numbers(el, 'cx', 'cy', 'r')
      return v ? one(ellipsePath(v[0], v[1], v[2], v[2])) : 'units'
    }
    case 'ellipse': {
      const v = numbers(el, 'cx', 'cy', 'rx', 'ry')
      return v ? one(ellipsePath(v[0], v[1], v[2], v[3])) : 'units'
    }
    case 'line': {
      const v = numbers(el, 'x1', 'y1', 'x2', 'y2')
      return v ? one(polyPath([[v[0], v[1]], [v[2], v[3]]], false)) : 'units' // prettier-ignore
    }
    default: {
      const points = parsePoints(el.getAttribute('points'))
      return points === null ? 'data' : one(polyPath(points, tag === 'polygon'))
    }
  }
}

/** Endpoint arc (SVG "A") to cubic curves, one per quarter turn or less. */
export function arcToCubics(
  p0: Pt,
  rxIn: number,
  ryIn: number,
  rotDeg: number,
  large: boolean,
  sweep: boolean,
  p1: Pt,
) {
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if (rx === 0 || ry === 0) return [line(p1)]
  if (p0[0] === p1[0] && p0[1] === p1[1]) return []
  const phi = (rotDeg * Math.PI) / 180
  const cosP = Math.cos(phi)
  const sinP = Math.sin(phi)
  const dx = (p0[0] - p1[0]) / 2
  const dy = (p0[1] - p1[1]) / 2
  const x1 = cosP * dx + sinP * dy
  const y1 = -sinP * dx + cosP * dy
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lam > 1) {
    rx *= Math.sqrt(lam)
    ry *= Math.sqrt(lam)
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den))
  const cxp = (co * rx * y1) / ry
  const cyp = (-co * ry * x1) / rx
  const cx = cosP * cxp - sinP * cyp + (p0[0] + p1[0]) / 2
  const cy = sinP * cxp + cosP * cyp + (p0[1] + p1[1]) / 2
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const t1 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry)
  let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry)
  if (!sweep && dt > 0) dt -= 2 * Math.PI
  if (sweep && dt < 0) dt += 2 * Math.PI

  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9))
  const step = dt / n
  const k = (4 / 3) * Math.tan(step / 4)
  const at = (t: number): Pt => [
    cx + rx * Math.cos(t) * cosP - ry * Math.sin(t) * sinP,
    cy + rx * Math.cos(t) * sinP + ry * Math.sin(t) * cosP,
  ]
  const slope = (t: number): Pt => [
    -rx * Math.sin(t) * cosP - ry * Math.cos(t) * sinP,
    -rx * Math.sin(t) * sinP + ry * Math.cos(t) * cosP,
  ]
  const segs: Seg[] = []
  for (let i = 0; i < n; i++) {
    const a = t1 + i * step
    const pa = at(a)
    const pb = i === n - 1 ? p1 : at(a + step)
    const da = slope(a)
    const db = slope(a + step)
    segs.push(cubic([pa[0] + k * da[0], pa[1] + k * da[1]], [pb[0] - k * db[0], pb[1] - k * db[1]], pb))
  }
  return segs
}

const NEEDS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
const isLetter = (token: string | undefined) => token !== undefined && /^[a-zA-Z]$/.test(token)

/**
 * SVG path data to subpaths. `complete` is false when the data stopped making sense part-way; the
 * caller then leaves the whole element out, not just the damaged end of it.
 */
export function parsePathData(d: string | null): { paths: VPath[]; complete: boolean } {
  const out: VPath[] = []
  if (!d || d.trim() === '') return { paths: out, complete: true }
  const token = new RegExp(`[a-zA-Z]|${NUMBER.source}`, 'g')
  const tokens = d.match(token) ?? []
  // Characters that are neither numbers, command letters nor separators mean the data is damaged.
  let complete = d.replace(token, '').replace(/[\s,]/g, '') === ''
  let i = 0
  let cur: Pt = [0, 0]
  let start: Pt = [0, 0]
  let path: VPath | null = null
  let lastCtrl: Pt | null = null
  let lastCmd = ''
  let c = ''
  /** The current point when the command being read began. */
  let base: Pt = cur

  const num = () => Number(tokens[i++])
  /** Arc flags may be written without separators ("0 01 5 5"); take one digit at a time. */
  const flag = () => {
    const t = tokens[i] ?? ''
    if (t.length > 1 && /^[01]/.test(t)) {
      tokens[i] = t.slice(1)
      return t[0] === '1'
    }
    i++
    if (t !== '0' && t !== '1') complete = false // a flag is one digit, 0 or 1
    return t === '1'
  }
  const begin = (p: Pt) => {
    path = { start: p, segs: [], closed: false }
    out.push(path)
    start = p
  }
  const add = (...segs: Seg[]) => {
    if (!path) begin(base)
    path?.segs.push(...segs)
  }
  const reflect = (ctrl: Pt | null, ok: string): Pt =>
    ctrl && ok.includes(lastCmd) ? [2 * cur[0] - ctrl[0], 2 * cur[1] - ctrl[1]] : cur

  /** One past the last number of the run being read. */
  let runEnd = 0
  while (i < tokens.length) {
    if (isLetter(tokens[i])) c = tokens[i++]
    else if (c === '' || c === 'Z' || c === 'z') {
      complete = false // numbers with no command
      break
    } else if (c === 'M') c = 'L'
    else if (c === 'm') c = 'l'
    const rel = c === c.toLowerCase()
    const C = c.toUpperCase()
    const need = NEEDS[C]
    if (need === undefined) {
      complete = false
      break
    }
    // Where the numbers that follow run out. Found once for each run, not again for every
    // segment in it: a polyline is one command and thousands of points.
    if (i >= runEnd) for (runEnd = i; runEnd < tokens.length && !isLetter(tokens[runEnd]); runEnd++);
    const have = runEnd - i
    if (have < (C === 'A' ? 5 : need)) {
      complete = false
      break
    }
    base = cur
    /** The next two numbers as a point, measured from the current point for relative commands. */
    const pt = (): Pt => [(rel ? base[0] : 0) + num(), (rel ? base[1] : 0) + num()]
    switch (C) {
      case 'M':
        cur = pt()
        begin(cur)
        break
      case 'L':
        cur = pt()
        add(line(cur))
        break
      case 'H':
        cur = [(rel ? cur[0] : 0) + num(), cur[1]]
        add(line(cur))
        break
      case 'V':
        cur = [cur[0], (rel ? cur[1] : 0) + num()]
        add(line(cur))
        break
      case 'C':
      case 'S': {
        const c1: Pt = C === 'C' ? pt() : reflect(lastCtrl, 'CS')
        const c2 = pt()
        cur = pt()
        add(cubic(c1, c2, cur))
        lastCtrl = c2
        break
      }
      case 'Q':
      case 'T': {
        const q: Pt = C === 'Q' ? pt() : reflect(lastCtrl, 'QT')
        const to = pt()
        add(
          cubic(
            [base[0] + (2 / 3) * (q[0] - base[0]), base[1] + (2 / 3) * (q[1] - base[1])],
            [to[0] + (2 / 3) * (q[0] - to[0]), to[1] + (2 / 3) * (q[1] - to[1])],
            to,
          ),
        )
        cur = to
        lastCtrl = q
        break
      }
      case 'A': {
        const rx = num()
        const ry = num()
        const rot = num()
        const large = flag()
        const sweep = flag()
        const to = pt()
        // The count above cannot tell packed flags from missing numbers, so check what was read.
        if (![rx, ry, rot, ...to].every(Number.isFinite)) complete = false
        if (!complete) break
        cur = to
        add(...arcToCubics(base, rx, ry, rot, large, sweep, cur))
        break
      }
      case 'Z':
        if (path) (path as VPath).closed = true
        cur = start
        path = null
        break
    }
    if (!complete) break
    lastCmd = C
    if (!'CSQT'.includes(C)) lastCtrl = null
  }
  return { paths: out.filter((p) => p.segs.length > 0), complete }
}
