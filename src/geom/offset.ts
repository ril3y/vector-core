/**
 * Growing and shrinking closed outlines by a distance: a cut line moved out from the artwork, a
 * border, a part made a little smaller so it hides behind another.
 *
 * The outlines are taken together as one shape, filled by `rule`. A positive distance grows it and
 * narrows its holes; a negative one shrinks it and widens them. Shapes that grow into each other
 * merge, and one shrunk to nothing is left out. Shrinking then growing by the same distance drops
 * whatever was thinner than twice that distance; growing then shrinking closes gaps that narrow.
 *
 * The geometry is done by clipper2-ts (Boost licence), which works on straight edges. Curves are
 * flattened first, so the result is made of straight segments that stay within `tolMm` of the
 * true offset; the tolerance cannot be finer than 0.001 mm, and outlines and distances are limited
 * to a kilometre. Outer edges and holes come back wound opposite ways, so they fill the same by
 * either fill rule. Open paths cannot enclose anything: they are handed back unchanged, after the
 * result.
 */
import { EndType, FillRule as ClipperFill, JoinType, inflatePaths, union, type Path64 } from 'clipper2-ts'
import type { FillRule, VPath } from '../types.js'
import { flatten } from './flatten.js'

export interface OffsetOptions {
  /** Outside corners: `round` (the default) keeps the edge at the distance all the way round. */
  join?: 'round' | 'miter'
  /** With `miter`, how far a sharp corner may reach, in distances, before it is cut off. Default 2. */
  miterLimit?: number
  /** How closely curves and rounded corners are followed, in millimetres. Default 0.01, at least 0.001. */
  tolMm?: number
  /** How the outlines fill before they are offset. Default `nonzero`, as the boolean operations. */
  rule?: FillRule
}

// Clipper works in whole numbers. A ten-thousandth of a millimetre is far finer than any tool, and
// leaves room for artwork many metres across.
const UNITS_PER_MM = 10_000
// The grid above cannot follow a tolerance finer than a few of its own steps.
const MIN_TOL_MM = 0.001
// A kilometre: beyond this the whole numbers stop being exact once they are multiplied together.
const MAX_MM = 1_000_000

const encloses = (p: VPath): boolean => p.closed && p.segs.length > 0

function toUnits(mm: number): number {
  if (!Number.isFinite(mm)) throw new Error('An outline has a point that is not a number.')
  if (Math.abs(mm) > MAX_MM) throw new Error('An outline is too large to offset.')
  return Math.round(mm * UNITS_PER_MM)
}

export function offset(paths: VPath[], deltaMm: number, opts: OffsetOptions = {}): VPath[] {
  const { join = 'round', miterLimit = 2, tolMm = 0.01, rule = 'nonzero' } = opts
  if (!Number.isFinite(deltaMm)) throw new Error('The offset distance must be a number.')
  if (!(tolMm > 0) || !Number.isFinite(tolMm)) throw new Error('The offset tolerance must be a positive number.')
  if (tolMm < MIN_TOL_MM) throw new Error(`The offset tolerance cannot be finer than ${MIN_TOL_MM} mm.`)
  if (!(miterLimit >= 1)) throw new Error('The miter limit must be 1 or more.')
  if (Math.abs(deltaMm) > MAX_MM) throw new Error('The offset distance is too large.')
  if (deltaMm === 0) return [...paths]

  const open = paths.filter((p) => !encloses(p))
  // Half the tolerance goes to flattening the curves and half to rounding the corners.
  const rings: Path64[] = paths
    .filter(encloses)
    .map((p) => flatten(p, tolMm / 2).map(([x, y]) => ({ x: toUnits(x), y: toUnits(y) })))
  if (rings.length === 0) return open

  // Uniting first applies the fill rule and winds outer edges and holes the way the offset expects.
  const shape = union(rings, rule === 'evenodd' ? ClipperFill.EvenOdd : ClipperFill.NonZero)
  const grown = inflatePaths(
    shape,
    deltaMm * UNITS_PER_MM,
    join === 'miter' ? JoinType.Miter : JoinType.Round,
    EndType.Polygon,
    miterLimit,
    (tolMm / 2) * UNITS_PER_MM,
  )

  const out: VPath[] = []
  for (const ring of grown) {
    if (ring.length < 3) continue
    const [first, ...rest] = ring.map((q): [number, number] => [q.x / UNITS_PER_MM, q.y / UNITS_PER_MM])
    out.push({ start: first, segs: rest.map((to) => ({ t: 'line', to })), closed: true })
  }
  return [...out, ...open]
}

/**
 * The shape a line of a given width covers: what is engraved when an outline is drawn thick
 * instead of cut along. Open paths get round ends, closed ones a band all the way round, and
 * corners are round. Everything is united, so lines that cross or double back are covered once;
 * outer edges and holes come back wound opposite ways, as from `offset`.
 */
export function strokeOutline(paths: VPath[], widthMm: number, opts: { tolMm?: number } = {}): VPath[] {
  const { tolMm = 0.01 } = opts
  if (!(widthMm > 0) || !Number.isFinite(widthMm)) throw new Error('The line width must be a number above zero.')
  if (!(tolMm > 0) || !Number.isFinite(tolMm)) throw new Error('The tolerance must be a positive number.')
  if (tolMm < MIN_TOL_MM) throw new Error(`The tolerance cannot be finer than ${MIN_TOL_MM} mm.`)
  if (widthMm > MAX_MM) throw new Error('The line width is too large.')
  const ring = (p: VPath): Path64 => flatten(p, tolMm / 2).map(([x, y]) => ({ x: toUnits(x), y: toUnits(y) }))
  const grow = (rings: Path64[], end: EndType): Path64[] =>
    rings.length ? inflatePaths(rings, (widthMm / 2) * UNITS_PER_MM, JoinType.Round, end, 2, (tolMm / 2) * UNITS_PER_MM) : []
  const drawn = paths.filter((p) => p.segs.length > 0)
  const covered = [
    ...grow(drawn.filter((p) => p.closed).map(ring), EndType.Joined),
    ...grow(drawn.filter((p) => !p.closed).map(ring), EndType.Round),
  ]
  const out: VPath[] = []
  for (const r of union(covered, ClipperFill.NonZero)) {
    if (r.length < 3) continue
    const [first, ...rest] = r.map((q): [number, number] => [q.x / UNITS_PER_MM, q.y / UNITS_PER_MM])
    out.push({ start: first, segs: rest.map((to) => ({ t: 'line', to })), closed: true })
  }
  return out
}
