import { describe, expect, test } from 'vitest'
import { comboOf, formatCombo, normalizeCombo, parseKeymap, resolveKeymap } from './keymap.js'

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing', boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
  ...mods,
})

describe('normalizeCombo', () => {
  test('puts modifiers in one order and names keys one way', () => {
    expect(normalizeCombo('shift+mod+g')).toBe('Mod+Shift+G')
    expect(normalizeCombo('Ctrl+Alt+Shift+x')).toBe('Mod+Shift+Alt+X')
    expect(normalizeCombo('cmd+]')).toBe('Mod+]')
    expect(normalizeCombo('p')).toBe('P')
    expect(normalizeCombo('Backspace')).toBe('Delete')
    expect(normalizeCombo('arrowleft')).toBe('ArrowLeft')
    expect(normalizeCombo(' Mod + D ')).toBe('Mod+D')
    expect(normalizeCombo('f2')).toBe('F2')
    expect(normalizeCombo('pagedown')).toBe('PageDown')
    expect(normalizeCombo('Space')).toBe('Space')
    expect(normalizeCombo('Mod+=')).toBe('Mod+=')
  })

  test('refuses what is not one key with modifiers', () => {
    for (const bad of ['', 'Mod+', 'Mod+Shift', 'P+Q', 'Hyper+P', 'Mod+Mod+P', 42 as unknown as string, 'NoSuchKey', 'constructor', 'Mod+toString', '__proto__']) {
      expect(normalizeCombo(bad)).toBeNull()
    }
  })
})

describe('comboOf', () => {
  test('names a key press the way keymaps do', () => {
    expect(comboOf(key('g', { ctrlKey: true, shiftKey: true }))).toBe('Mod+Shift+G')
    expect(comboOf(key('g', { metaKey: true }))).toBe('Mod+G')
    expect(comboOf(key('p'))).toBe('P')
    expect(comboOf(key('Backspace'))).toBe('Delete')
    expect(comboOf(key('}', { metaKey: true, shiftKey: true }))).toBe('Mod+Shift+]')
    expect(comboOf(key(' '))).toBe('Space')
  })

  test('says nothing while an input method is composing, or for a bare modifier', () => {
    expect(comboOf(key('p', { isComposing: true }))).toBeNull()
    expect(comboOf(key('Process'))).toBeNull()
    expect(comboOf(key('Shift', { shiftKey: true }))).toBeNull()
    expect(comboOf(key('Dead'))).toBeNull()
  })
})

describe('formatCombo', () => {
  test('shows Mod as the platform names it', () => {
    expect(formatCombo('Mod+Shift+G', { mac: true })).toBe('Cmd+Shift+G')
    expect(formatCombo('Mod+Shift+G', { mac: false })).toBe('Ctrl+Shift+G')
  })
})

describe('resolveKeymap', () => {
  const defaults = { select: 'V', pen: 'B', center: 'P', group: 'Mod+G', redo: ['Mod+Shift+Z', 'Mod+Y'] }

  test('looks a press up to its action, and an action up to its keys', () => {
    const km = resolveKeymap(defaults)
    expect(km.problems).toEqual([])
    expect(km.actionFor('P')).toBe('center')
    expect(km.actionFor('Mod+Y')).toBe('redo')
    expect(km.actionFor('Q')).toBeNull()
    expect(km.keysOf('redo')).toEqual(['Mod+Shift+Z', 'Mod+Y'])
    expect(km.keysOf('nothing')).toEqual([])
  })

  test('an override replaces the default; null unbinds; leaving it out keeps the default', () => {
    const km = resolveKeymap(defaults, { pen: 'P', center: null, group: 'mod+shift+g' })
    expect(km.actionFor('P')).toBe('pen')
    expect(km.actionFor('B')).toBeNull()
    expect(km.keysOf('center')).toEqual([])
    expect(km.actionFor('Mod+Shift+G')).toBe('group')
    expect(km.actionFor('V')).toBe('select')
    expect(km.problems).toEqual([])
  })

  test('two actions on one key: the override wins and the clash is reported', () => {
    const km = resolveKeymap(defaults, { pen: 'V' })
    expect(km.actionFor('V')).toBe('pen')
    expect(km.keysOf('select')).toEqual([])
    expect(km.problems).toEqual(['V was select; now pen'])
  })

  test('unknown actions, bad keys and reserved keys are reported and ignored', () => {
    const km = resolveKeymap(defaults, { teleport: 'T', pen: 'Mod+', select: 'Escape' }, { reserved: ['Escape'] })
    expect(km.actionFor('T')).toBeNull()
    expect(km.keysOf('pen')).toEqual(['B'])
    expect(km.keysOf('select')).toEqual(['V'])
    expect(km.problems).toEqual([
      'teleport: no such action',
      'pen: "Mod+" is not a key',
      'select: Escape is reserved',
    ])
  })

  test('an override naming a key that does not exist keeps the default', () => {
    const km = resolveKeymap(defaults, { pen: 'NoSuchKey' })
    expect(km.keysOf('pen')).toEqual(['B'])
    expect(km.problems).toEqual(['pen: "NoSuchKey" is not a key'])
  })

  test('ids that are names of object properties are only ids', () => {
    const km = resolveKeymap(defaults, { constructor: 'C', toString: 'S' } as Record<string, string>)
    expect(km.actionFor('C')).toBeNull()
    expect(km.problems).toEqual(['constructor: no such action', 'toString: no such action'])
    expect(km.actionFor('constructor')).toBeNull()
  })

  test('a clash inside the defaults is a mistake in the app, reported too', () => {
    const km = resolveKeymap({ a: 'X', b: 'X' })
    expect(km.problems).toEqual(['X was a; now b'])
  })
})

describe('parseKeymap', () => {
  test('reads a JSON keymap of action ids to a key, several keys or null', () => {
    expect(parseKeymap('{"center": "P", "redo": ["Mod+Y"], "pen": null}')).toEqual({
      center: 'P',
      redo: ['Mod+Y'],
      pen: null,
    })
  })

  test('refuses what is not such a map', () => {
    for (const bad of ['[]', '"P"', '{"a": 3}', '{"a": [1]}', 'not json']) expect(() => parseKeymap(bad)).toThrow()
  })
})
