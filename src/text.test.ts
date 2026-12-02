// @vitest-environment jsdom
import './testing/canvasStub.js'

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { pathBounds } from './bounds.js'
import type { Box, VPath } from './types.js'
import { FontLibrary, TEXT_FILL_RULE, buildText, parseFont, rawTextOutlines, textToPaths } from './text.js'
import type { TextOutlineSpec } from './text.js'

const bytes = readFileSync(join(import.meta.dirname, './fixtures/DejaVuSans-Bold.ttf'))
const font = parseFont(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)

const spec = (text: string, over: Partial<TextOutlineSpec> = {}): TextOutlineSpec => ({
  text,
  size_mm: 30,
  align: 'left',
  line_gap: 1,
  letter_gap_mm: 0,
  weld: false,
  ...over,
})
const paths = (text: string, over: Partial<TextOutlineSpec> = {}): VPath[] => textToPaths(font, spec(text, over))
const box = (list: VPath[]): Box => {
  const b = pathBounds(list)
  if (!b) throw new Error('no outlines')
  return b
}
const extent = (text: string, over: Partial<TextOutlineSpec> = {}): Box => box(paths(text, over))
/** The outlines of each line, top line first, told apart by height above the last baseline. */
const lines = (list: VPath[], count: number): VPath[][] => {
  const top = box(list).maxY
  const step = top / count
  return Array.from({ length: count }, (_, i) =>
    list.filter((p) => {
      const mid = (box([p]).minY + box([p]).maxY) / 2
      return mid <= top - i * step && mid > top - (i + 1) * step
    }),
  )
}

describe('one line', () => {
  test('a capital letter comes out at the requested height, sitting on the baseline at the origin', () => {
    const e = extent('H')
    expect(e.maxY - e.minY).toBeCloseTo(30, 1)
    expect(e.minX).toBeCloseTo(0, 5)
    expect(e.minY).toBeCloseTo(0, 5)
  })

  test('a letter with a tail hangs below the baseline', () => {
    expect(extent('g').minY).toBeLessThan(-2)
    expect(extent('Hg').maxY).toBeCloseTo(30, 0)
  })

  test('every outline is closed', () => {
    const out = paths('AB', { size_mm: 20 })
    expect(out.length).toBeGreaterThan(2)
    expect(out.every((p) => p.closed)).toBe(true)
  })

  test('a letter with a hole has an inner and an outer outline', () => {
    expect(paths('O')).toHaveLength(2)
  })

  test('upright: the bar of a T is at the top', () => {
    const out = paths('T')
    const e = box(out)
    const widthAt = (yLo: number, yHi: number) => {
      const xs = out
        .flatMap((p) => [p.start, ...p.segs.map((s) => s.to)])
        .filter((p) => p[1] >= yLo && p[1] <= yHi)
        .map((p) => p[0])
      return Math.max(...xs) - Math.min(...xs)
    }
    expect(widthAt(e.maxY - 1, e.maxY)).toBeGreaterThan(widthAt(e.minY, e.minY + 1) * 2)
  })

  test('more letters make it wider, not taller', () => {
    const one = extent('H')
    const two = extent('HH')
    expect(two.maxX - two.minX).toBeGreaterThan((one.maxX - one.minX) * 1.8)
    expect(two.maxY - two.minY).toBeCloseTo(one.maxY - one.minY, 1)
  })

  test('empty or blank text gives no outlines', () => {
    expect(paths('')).toEqual([])
    expect(paths('   ')).toEqual([])
    expect(paths(' \n ')).toEqual([])
  })

  test('the size must be positive', () => {
    expect(() => paths('A', { size_mm: 0 })).toThrow(/height/i)
    expect(() => paths('A', { line_gap: 0 })).toThrow(/line/i)
  })

  test('font outlines overlap, so they fill by the non-zero rule', () => {
    expect(TEXT_FILL_RULE).toBe('nonzero')
  })
})

describe('several lines', () => {
  test('two centred lines are both centred on x = 0', () => {
    const [first, second] = lines(paths('HHHH\nH', { align: 'center' }), 2)
    expect(first.length).toBe(4)
    expect(second.length).toBe(1)
    for (const line of [first, second]) expect(box(line).minX + box(line).maxX).toBeCloseTo(0, 6)
    expect(box(first).maxX - box(first).minX).toBeGreaterThan(box(second).maxX - box(second).minX)
  })

  test('the last line sits on y = 0 and earlier lines stack above it', () => {
    const [first, second] = lines(paths('H\nH'), 2)
    expect(box(second).minY).toBeCloseTo(0, 5)
    expect(box(first).minY).toBeGreaterThan(box(second).maxY)
  })

  test('left-aligned lines start at x = 0; right-aligned lines end there', () => {
    for (const line of lines(paths('HHH\nH'), 2)) expect(box(line).minX).toBeCloseTo(0, 6)
    for (const line of lines(paths('HHH\nH', { align: 'right' }), 2)) expect(box(line).maxX).toBeCloseTo(0, 6)
  })

  test('line spacing is a multiple of the font’s own', () => {
    const single = box(lines(paths('H\nH'), 2)[0]).minY
    const double = box(lines(paths('H\nH', { line_gap: 2 }), 2)[0]).minY
    expect(double).toBeCloseTo(single * 2, 6)
  })

  test('an empty line in the middle still takes its height', () => {
    const two = box(lines(paths('H\nH'), 2)[0]).minY
    expect(extent('H\n\nH').maxY - 30).toBeCloseTo(two * 2, 6)
  })

  test('Windows line ends count as one break', () => {
    expect(extent('H\r\nH')).toEqual(extent('H\nH'))
  })
})

describe('letter spacing', () => {
  test('widens the text by one gap between each pair of letters', () => {
    const plain = extent('HHH')
    const spaced = extent('HHH', { letter_gap_mm: 2 })
    expect(spaced.maxX - spaced.minX).toBeCloseTo(plain.maxX - plain.minX + 4, 6)
    expect(spaced.maxY).toBeCloseTo(plain.maxY, 6)
  })

  test('a negative gap pulls letters together', () => {
    expect(extent('HH', { letter_gap_mm: -1 }).maxX).toBeCloseTo(extent('HH').maxX - 1, 6)
  })
})

describe('weld', () => {
  test('letters pushed into each other become one outline', () => {
    expect(paths('ll', { letter_gap_mm: -8 })).toHaveLength(2)
    expect(paths('ll', { letter_gap_mm: -8, weld: true })).toHaveLength(1)
  })

  test('letters that do not touch are left as they are, holes included', () => {
    expect(paths('HO', { weld: true })).toHaveLength(3)
  })
})

describe('parseFont', () => {
  test('rejects data that is not a font with a clear message', () => {
    expect(() => parseFont(new ArrayBuffer(10))).toThrow(/font/i)
  })
})

describe('rawTextOutlines (graphtec places text itself)', () => {
  test('the whole run in one call, unaligned, capital height as asked, y up from the baseline', () => {
    const raw = rawTextOutlines(font, 'AV', 10)
    const box = pathBounds(raw)!
    expect(box.minX).toBeGreaterThanOrEqual(-0.5) // starts at x = 0, not centred
    const h = pathBounds(rawTextOutlines(font, 'H', 10))!
    expect(h.maxY - h.minY).toBeCloseTo(10, 1)
    expect(h.minY).toBeCloseTo(0, 1) // on the baseline
  })

  test('uses the font as opentype sets it by default (kerning on), like a plain getPath', () => {
    const os2 = font.tables['os2'] as unknown as { sCapHeight?: number }
    const cap = os2.sCapHeight || font.charToGlyph('H').getMetrics().yMax
    const fontSize = (10 * font.unitsPerEm) / cap
    const plain = font.getPath('AV', 0, 0, fontSize).commands.filter((c) => c.type === 'M').map((c) => (c as { x: number }).x)
    const ours = rawTextOutlines(font, 'AV', 10).map((p) => p.start[0])
    ours.forEach((x, i) => expect(x).toBeCloseTo(plain[i], 9))
  })

  test('blank text has no outlines; a non-positive height is refused', () => {
    expect(rawTextOutlines(font, '   ', 10)).toEqual([])
    expect(() => rawTextOutlines(font, 'A', 0)).toThrow()
  })
})

describe('FontLibrary', () => {
  const data = (): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

  test('fonts are listed in the order given and read once, when first asked for', async () => {
    let loads = 0
    const lib = new FontLibrary([
      { name: 'Plain', script: false, load: async () => (loads++, data()) },
      { name: 'Joined', script: true, load: async () => data() },
    ])
    expect(lib.names()).toEqual(['Plain', 'Joined'])
    expect(loads).toBe(0)
    const [a, b] = await Promise.all([lib.get('Plain'), lib.get('Plain')])
    expect(a).toBe(b)
    expect(loads).toBe(1)
    expect(lib.isScript('Joined')).toBe(true)
    expect(lib.isScript('Plain')).toBe(false)
    expect(lib.isScript('Nobody')).toBe(false)
  })

  test('it is a font source for buildText', async () => {
    const lib = new FontLibrary([{ name: 'Plain', script: false, load: async () => data() }])
    const paths = await buildText(lib, { text: 'A', font: 'Plain', size_mm: 10, align: 'left', line_gap: 1, letter_gap_mm: 0, weld: false })
    expect(paths.length).toBeGreaterThan(0)
  })

  test('an unknown font is refused by name, and a font that failed to load can be tried again', async () => {
    let tries = 0
    const lib = new FontLibrary([{ name: 'Flaky', script: false, load: async () => { if (tries++ === 0) throw new Error('offline'); return data() } }])
    await expect(lib.get('Nobody')).rejects.toThrow('There is no font called "Nobody".')
    await expect(lib.get('Flaky')).rejects.toThrow('offline')
    expect((await lib.get('Flaky')).unitsPerEm).toBeGreaterThan(0)
  })

  test('a loader that throws at once is a failed promise like any other failure', async () => {
    const lib = new FontLibrary([{ name: 'Broken', script: false, load: () => { throw new Error('no such file') } }])
    const got = lib.get('Broken')
    await expect(got).rejects.toThrow('no such file')
  })
})
