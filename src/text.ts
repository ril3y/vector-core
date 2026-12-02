/**
 * Text to outlines.
 *
 * Ported from graphtec `src/shapes/text.ts` and `src/app/text-item.ts`. Kept: the size is the
 * height of a capital letter, which is how lettering is normally specified. Added: several lines
 * (split on line breaks), alignment, line spacing and letter spacing.
 *
 * The outlines are in the item's own millimetres with y up. The baseline of the last line is
 * y = 0 and earlier lines stack above it. Left-aligned lines start at x = 0, centred lines are
 * centred on it and right-aligned lines end there, each measured on its own ink. Fonts are read
 * by opentype.js (MIT).
 */
import opentype from 'opentype.js'
import { pathBounds } from './bounds.js'
import type { FillRule, Pt, TextSpec, VPath } from './types.js'
import { weld } from './geom/boolean.js'

export type Font = opentype.Font

/** What the outlines depend on, besides the font: a stored `TextSpec` can be passed as it is. */
export type TextOutlineSpec = Pick<TextSpec, 'text' | 'size_mm' | 'align' | 'line_gap' | 'letter_gap_mm' | 'weld'>

/** Glyph outlines overlap and wind both ways, so a text item must fill by this rule. */
export const TEXT_FILL_RULE: FillRule = 'nonzero'

export const NEED_TEXT = 'Type some text first.'
export const NO_OUTLINES = 'This text has no outlines in this font.'

/** Reads TrueType or OpenType font data. Throws a readable error for anything else. */
export function parseFont(data: ArrayBuffer): Font {
  try {
    return opentype.parse(data)
  } catch (e) {
    throw new Error(`This file could not be read as a font (${e instanceof Error ? e.message : String(e)}).`, {
      cause: e,
    })
  }
}

/** Height of a flat capital letter in font units; falls back to the ascender for symbol fonts. */
function capHeightUnits(font: Font): number {
  const os2 = font.tables['os2'] as { sCapHeight?: number } | undefined
  if (os2?.sCapHeight && os2.sCapHeight > 0) return os2.sCapHeight
  const top = font.charToGlyph('H')?.getMetrics().yMax
  return top && top > 0 ? top : font.ascender
}

/** Distance between baselines in font units, as the font itself asks for. */
function lineHeightUnits(font: Font): number {
  const hhea = font.tables['hhea'] as { lineGap?: number } | undefined
  const height = font.ascender - font.descender + (hhea?.lineGap ?? 0)
  return height > 0 ? height : font.unitsPerEm * 1.2
}

/** One line set from x = 0 on the baseline y = 0, with y up. */
function lineOutlines(font: Font, line: string, fontSize: number, letterGapMm: number): VPath[] {
  // opentype.js measures letter spacing in ems and gives y pointing down; both are turned round.
  return outlines(font, line, fontSize, { letterSpacing: letterGapMm / fontSize } as opentype.RenderOptions)
}

/** opentype.js's path for `text` (with `options`, or its own defaults when none), y up. */
function outlines(font: Font, text: string, fontSize: number, options?: opentype.RenderOptions): VPath[] {
  const at = (x: number, y: number): Pt => [x, -y + 0]
  const paths: VPath[] = []
  let cur: VPath | null = null
  let pos: Pt = [0, 0]
  for (const c of font.getPath(text, 0, 0, fontSize, options).commands) {
    switch (c.type) {
      case 'M':
        pos = at(c.x, c.y)
        cur = { start: pos, segs: [], closed: false }
        paths.push(cur)
        break
      case 'L':
        pos = at(c.x, c.y)
        cur?.segs.push({ t: 'line', to: pos })
        break
      case 'C':
        pos = at(c.x, c.y)
        cur?.segs.push({ t: 'cubic', c1: at(c.x1, c.y1), c2: at(c.x2, c.y2), to: pos })
        break
      case 'Q': {
        const q = at(c.x1, c.y1)
        const to = at(c.x, c.y)
        cur?.segs.push({
          t: 'cubic',
          c1: [pos[0] + (2 / 3) * (q[0] - pos[0]), pos[1] + (2 / 3) * (q[1] - pos[1])],
          c2: [to[0] + (2 / 3) * (q[0] - to[0]), to[1] + (2 / 3) * (q[1] - to[1])],
          to,
        })
        pos = to
        break
      }
      case 'Z':
        if (cur) cur.closed = true
        cur = null
        break
    }
  }
  return paths.filter((p) => p.segs.length > 0)
}

/**
 * The whole of `text` as opentype.js sets it with its own defaults (kerning on), in one call:
 * line breaks are not split, nothing is aligned. From x = 0 on the baseline y = 0, y up, sized so
 * a capital letter is `capHeightMm` tall. For an app that places lettering itself (graphtec);
 * textToPaths is the one with lines, alignment and spacing.
 */
export function rawTextOutlines(font: Font, text: string, capHeightMm: number): VPath[] {
  if (!(capHeightMm > 0)) throw new Error('Letter height must be a positive number.')
  if (text.trim() === '') return []
  return outlines(font, text, (capHeightMm * font.unitsPerEm) / capHeightUnits(font))
}

function moved(p: VPath, dx: number, dy: number): VPath {
  const mv = (q: Pt): Pt => [q[0] + dx, q[1] + dy]
  return {
    start: mv(p.start),
    segs: p.segs.map((s) =>
      s.t === 'line' ? { t: 'line', to: mv(s.to) } : { t: 'cubic', c1: mv(s.c1), c2: mv(s.c2), to: mv(s.to) },
    ),
    closed: p.closed,
  }
}

/** The outlines of `spec.text` in `font`. Blank text gives none. */
export function textToPaths(font: Font, spec: TextOutlineSpec): VPath[] {
  if (!(spec.size_mm > 0) || !Number.isFinite(spec.size_mm)) throw new Error('Letter height must be a positive number.')
  if (!(spec.line_gap > 0) || !Number.isFinite(spec.line_gap)) {
    throw new Error('Line spacing must be a positive number.')
  }
  if (!Number.isFinite(spec.letter_gap_mm)) throw new Error('Letter spacing must be a number.')
  const fontSize = (spec.size_mm * font.unitsPerEm) / capHeightUnits(font)
  const step = (lineHeightUnits(font) * fontSize * spec.line_gap) / font.unitsPerEm
  const lines = spec.text.split(/\r?\n/)

  const out: VPath[] = []
  lines.forEach((line, i) => {
    if (line.trim() === '') return
    const drawn = lineOutlines(font, line, fontSize, spec.letter_gap_mm)
    const box = pathBounds(drawn)
    if (!box) return
    const dx = spec.align === 'left' ? -box.minX : spec.align === 'right' ? -box.maxX : -(box.minX + box.maxX) / 2
    const dy = (lines.length - 1 - i) * step
    out.push(...drawn.map((p) => moved(p, dx, dy)))
  })
  return spec.weld ? weld(out) : out
}

/** Where `buildText` gets fonts from; `io/fonts.ts` `FontLibrary` is one. */
export interface FontSource {
  get(name: string): Promise<Font>
  /** Connected lettering, which is always welded so that it marks as one piece. */
  isScript(name: string): boolean
}

/** Outlines for a text item's settings. Rejects with a sentence the user can act on. */
export async function buildText(fonts: FontSource, spec: TextSpec): Promise<VPath[]> {
  if (spec.text.trim() === '') throw new Error(NEED_TEXT)
  const font = await fonts.get(spec.font)
  const paths = textToPaths(font, { ...spec, weld: spec.weld || fonts.isScript(spec.font) })
  if (paths.length === 0) throw new Error(NO_OUTLINES)
  return paths
}

/** One font a `FontLibrary` can hand out: its name as shown, and how its file is read. */
export interface FontEntry {
  name: string
  /** Connected lettering, where neighbouring letters overlap and must be welded to mark as one. */
  script: boolean
  /** The TrueType or OpenType file. Called once, the first time the font is wanted. */
  load(): Promise<ArrayBuffer>
}

/** Fonts by name, each read when first asked for and kept. A `FontSource` for `buildText`. */
export class FontLibrary implements FontSource {
  private readonly entries = new Map<string, FontEntry>()
  private readonly read = new Map<string, Promise<Font>>()

  constructor(entries: FontEntry[]) {
    for (const e of entries) this.entries.set(e.name, e)
  }

  /** The names, in the order the fonts were given. */
  names(): string[] {
    return [...this.entries.keys()]
  }

  isScript(name: string): boolean {
    return this.entries.get(name)?.script ?? false
  }

  get(name: string): Promise<Font> {
    const entry = this.entries.get(name)
    if (!entry) return Promise.reject(new Error(`There is no font called "${name}".`))
    let font = this.read.get(name)
    if (!font) {
      // Started inside a promise, so a loader that throws at once fails the same way as one that rejects.
      font = Promise.resolve()
        .then(() => entry.load())
        .then(parseFont)
      this.read.set(name, font)
      // A font that could not be read is not remembered as broken: the next request tries again.
      font.catch(() => this.read.delete(name))
    }
    return font
  }
}
