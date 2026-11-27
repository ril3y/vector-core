/**
 * Outlines of the basic shapes, in millimetres.
 *
 * Ported from graphtec `src/shapes/primitives.ts`, with two changes: every shape is centred on the
 * origin (an item's matrix places it), and `line` and `polyline` are added. `shapePaths` turns a
 * stored shape spec back into its outlines, which is how the editor refreshes an item's `paths`.
 */
import type { Pt, Seg, ShapeSpec, VPath } from '../types.js'

const KAPPA = 0.5522847498307936

function positive(...values: number[]): void {
  if (values.some((v) => !(v > 0) || !Number.isFinite(v))) throw new Error('Sizes must be positive numbers.')
}

export function rectangle(w: number, h: number): VPath {
  positive(w, h)
  const x = w / 2
  const y = h / 2
  return {
    start: [-x, -y],
    segs: [
      { t: 'line', to: [x, -y] },
      { t: 'line', to: [x, y] },
      { t: 'line', to: [-x, y] },
    ],
    closed: true,
  }
}

export function roundedRect(w: number, h: number, radius: number): VPath {
  positive(w, h)
  const r = Math.max(0, Math.min(radius, w / 2, h / 2))
  if (!(r > 0)) return rectangle(w, h)
  const x = w / 2
  const y = h / 2
  const k = r * (1 - KAPPA)
  const corner = (c1: Pt, c2: Pt, to: Pt): Seg => ({ t: 'cubic', c1, c2, to })
  return {
    start: [-x + r, -y],
    segs: [
      { t: 'line', to: [x - r, -y] },
      corner([x - k, -y], [x, -y + k], [x, -y + r]),
      { t: 'line', to: [x, y - r] },
      corner([x, y - k], [x - k, y], [x - r, y]),
      { t: 'line', to: [-x + r, y] },
      corner([-x + k, y], [-x, y - k], [-x, y - r]),
      { t: 'line', to: [-x, -y + r] },
      corner([-x, -y + k], [-x + k, -y], [-x + r, -y]),
    ],
    closed: true,
  }
}

/** Four curves, anticlockwise from the rightmost point. */
export function ellipse(w: number, h: number): VPath {
  positive(w, h)
  const rx = w / 2
  const ry = h / 2
  const kx = rx * KAPPA
  const ky = ry * KAPPA
  return {
    start: [rx, 0],
    segs: [
      { t: 'cubic', c1: [rx, ky], c2: [kx, ry], to: [0, ry] },
      { t: 'cubic', c1: [-kx, ry], c2: [-rx, ky], to: [-rx, 0] },
      { t: 'cubic', c1: [-rx, -ky], c2: [-kx, -ry], to: [0, -ry] },
      { t: 'cubic', c1: [kx, -ry], c2: [rx, -ky], to: [rx, 0] },
    ],
    closed: true,
  }
}

/** Points around the origin, first point at the top, going anticlockwise. */
function ring(count: number, radiusAt: (i: number) => number): VPath {
  const pts: Pt[] = []
  for (let i = 0; i < count; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / count
    const r = radiusAt(i)
    pts.push([r * Math.cos(a), r * Math.sin(a)])
  }
  const [start = [0, 0], ...rest] = pts
  return { start, segs: rest.map((to) => ({ t: 'line', to })), closed: true }
}

/** `diameter` is that of the circle through the corners. */
export function polygon(sides: number, diameter: number): VPath {
  positive(diameter)
  if (!Number.isInteger(sides) || sides < 3) throw new Error('A polygon needs at least 3 sides.')
  return ring(sides, () => diameter / 2)
}

/** `innerRatio` is the inner radius as a fraction of the outer one (0 to 1). */
export function star(points: number, diameter: number, innerRatio: number): VPath {
  positive(diameter)
  if (!Number.isInteger(points) || points < 3) throw new Error('A star needs at least 3 points.')
  const inner = Math.max(0.05, Math.min(0.95, innerRatio))
  return ring(points * 2, (i) => (i % 2 === 0 ? diameter / 2 : (diameter / 2) * inner))
}

/** A straight line through the origin covering `dx` by `dy`. */
export function line(dx: number, dy: number): VPath {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) {
    throw new Error('A line needs a length.')
  }
  return { start: [-dx / 2, -dy / 2], segs: [{ t: 'line', to: [dx / 2, dy / 2] }], closed: false }
}

/** Straight edges through the given points, moved so their box is centred on the origin. */
export function polyline(points: Pt[], closed: boolean): VPath {
  if (points.length < 2) throw new Error('A polyline needs at least 2 points.')
  if (points.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) {
    throw new Error('Points must be numbers.')
  }
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const [start, ...rest] = points.map((p): Pt => [p[0] - cx, p[1] - cy])
  return { start, segs: rest.map((to) => ({ t: 'line', to })), closed }
}

/** The outlines a stored shape spec stands for. */
export function shapePaths(spec: ShapeSpec): VPath[] {
  switch (spec.kind) {
    case 'rect':
      return [rectangle(spec.w_mm, spec.h_mm)]
    case 'rounded_rect':
      return [roundedRect(spec.w_mm, spec.h_mm, spec.radius_mm)]
    case 'ellipse':
      return [ellipse(spec.w_mm, spec.h_mm)]
    case 'polygon':
      return [polygon(spec.sides, spec.diameter_mm)]
    case 'star':
      return [star(spec.points, spec.diameter_mm, spec.inner_ratio)]
    case 'line':
      return [line(spec.dx_mm, spec.dy_mm)]
    case 'polyline':
      return [polyline(spec.points, spec.closed)]
  }
}
