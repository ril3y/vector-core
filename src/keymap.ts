/**
 * Keyboard shortcuts kept as data: a keymap maps action ids to keys, and an app ships its defaults
 * as JSON with its own action ids. A user's overrides use the same shape: a key (or several)
 * replaces the default, `null` unbinds the action, and an action left out keeps its default.
 *
 * Keys are written as combos: modifiers in the order `Mod+Shift+Alt`, then one key. `Mod` is Cmd on
 * a Mac and Ctrl elsewhere. Printable keys are one character, letters upper case (`P`, `]`, `=`);
 * named keys as the browser names them (`Delete`, `ArrowLeft`, `PageDown`, `F2`, `Space`), and
 * Backspace counts as Delete. Any other name is not a key, so a typo in an override never takes a
 * key away from its default. Pure: no DOM, no storage. Deciding when
 * keys go to the editor at all (not while typing in a field, Escape first) stays with the app.
 */

/** A normalized key combination, such as `Mod+Shift+G` or `P`. */
export type Combo = string

/** Action id to its key, its keys, or `null` (unbound, in overrides). */
export type Keymap = Record<string, Combo | Combo[] | null>

/** What a keyboard event carries that a combo needs (a DOM `KeyboardEvent` is one). */
export interface KeyPress {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
  isComposing?: boolean
}

const MODIFIERS = ['Mod', 'Shift', 'Alt'] as const
type Modifier = (typeof MODIFIERS)[number]

// Maps, not objects: an id or a key name such as 'constructor' must never find something by accident
const ALIASES = new Map<string, Modifier>([
  ['mod', 'Mod'],
  ['cmd', 'Mod'],
  ['command', 'Mod'],
  ['meta', 'Mod'],
  ['ctrl', 'Mod'],
  ['control', 'Mod'],
  ['shift', 'Shift'],
  ['alt', 'Alt'],
  ['option', 'Alt'],
])

/** The named keys a shortcut may use, as the browser names them; lower case to that name. */
const NAMED = new Map<string, string>(
  [
    'Enter',
    'Tab',
    'Space',
    'Delete',
    'Escape',
    'Insert',
    'Home',
    'End',
    'PageUp',
    'PageDown',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
  ].map((name) => [name.toLowerCase(), name]),
)
/** Second names for keys that have one */
const SAME_AS = new Map<string, string>([
  ['backspace', 'Delete'],
  ['del', 'Delete'],
  ['esc', 'Escape'],
  ['return', 'Enter'],
  [' ', 'Space'],
  ['spacebar', 'Space'],
  ['}', ']'],
  ['{', '['],
])

/** A key as keymaps name it, or null when it is not a key a shortcut can use. */
function keyName(raw: string): string | null {
  const same = SAME_AS.get(raw.toLowerCase())
  if (same !== undefined) return same
  if ([...raw].length === 1) return raw.toUpperCase() // a printable character
  return NAMED.get(raw.toLowerCase()) ?? null
}

/** `shift+mod+g` -> `Mod+Shift+G`; null when it is not modifiers and exactly one key. */
export function normalizeCombo(text: string): Combo | null {
  if (typeof text !== 'string') return null
  // `Mod++` is the plus key: keep a trailing '+' as the key
  const parts = text.trim().endsWith('++')
    ? [...text.trim().slice(0, -2).split('+').map((p) => p.trim()), '+']
    : text.split('+').map((p) => p.trim())
  if (parts.some((p) => p === '')) return null
  const mods = new Set<string>()
  let key: string | null = null
  for (const part of parts) {
    const mod = ALIASES.get(part.toLowerCase())
    if (mod !== undefined) {
      if (mods.has(mod)) return null
      mods.add(mod)
      continue
    }
    if (key !== null) return null
    key = keyName(part)
    if (key === null) return null
  }
  if (key === null) return null
  return [...MODIFIERS.filter((m) => mods.has(m)), key].join('+')
}

/** The combo a key press makes, or null (an input method composing, a modifier on its own). */
export function comboOf(e: KeyPress): Combo | null {
  if (e.isComposing) return null
  const key = keyName(e.key)
  if (key === null) return null
  return [e.ctrlKey || e.metaKey ? 'Mod' : '', e.shiftKey ? 'Shift' : '', e.altKey ? 'Alt' : '', key]
    .filter(Boolean)
    .join('+')
}

/** A combo as people read it: `Cmd+Shift+G` on a Mac, `Ctrl+Shift+G` elsewhere. */
export function formatCombo(combo: Combo, opts: { mac: boolean }): string {
  return combo.replace(/^Mod(?=\+|$)/, opts.mac ? 'Cmd' : 'Ctrl')
}

export interface ResolvedKeymap {
  /** The action a combo runs, or null. */
  actionFor(combo: Combo): string | null
  /** The combos that run an action, in the order given (empty when unbound or unknown). */
  keysOf(action: string): Combo[]
  /** What was wrong or overridden, in plain words; the keymap still works without those entries. */
  problems: string[]
}

const asList = (v: Combo | Combo[]): Combo[] => (Array.isArray(v) ? v : [v])

/**
 * Defaults with overrides on top. An override's key taken from another action moves to the
 * override (reported). Unknown action ids, keys that do not parse and `reserved` keys (Escape,
 * say, when it is always STOP) are reported and left out.
 */
export function resolveKeymap(
  defaults: Record<string, Combo | Combo[]>,
  overrides: Keymap = {},
  opts: { reserved?: Combo[] } = {},
): ResolvedKeymap {
  const problems: string[] = []
  const reserved = new Set((opts.reserved ?? []).map((c) => normalizeCombo(c)).filter((c): c is Combo => c !== null))
  const byAction = new Map<string, Combo[]>()
  const owner = new Map<Combo, string>()

  const bind = (action: string, given: Combo | Combo[] | null, fallback: Combo[] | null) => {
    if (given === null) {
      byAction.set(action, [])
      return
    }
    const keys: Combo[] = []
    for (const raw of asList(given)) {
      const combo = normalizeCombo(raw)
      if (combo === null) problems.push(`${action}: "${raw}" is not a key`)
      else if (reserved.has(combo)) problems.push(`${action}: ${combo} is reserved`)
      else keys.push(combo)
    }
    // An override that was all mistakes leaves the default in place
    byAction.set(action, keys.length > 0 || fallback === null ? keys : fallback)
  }

  for (const [action, keys] of Object.entries(defaults)) bind(action, keys, null)
  const known = (action: string) => Object.hasOwn(defaults, action)
  for (const [action, keys] of Object.entries(overrides)) {
    if (!known(action)) {
      problems.push(`${action}: no such action`)
      continue
    }
    bind(action, keys, byAction.get(action) ?? [])
  }

  // Claim keys: defaults first in their order, then overridden actions, so an override wins a clash
  const order = [
    ...Object.keys(defaults).filter((a) => !Object.hasOwn(overrides, a)),
    ...Object.keys(overrides).filter(known),
  ]
  for (const action of order) {
    for (const combo of byAction.get(action) ?? []) {
      const was = owner.get(combo)
      if (was !== undefined && was !== action) {
        problems.push(`${combo} was ${was}; now ${action}`)
        byAction.set(was, (byAction.get(was) ?? []).filter((c) => c !== combo))
      }
      owner.set(combo, action)
    }
  }

  return {
    actionFor: (combo) => owner.get(combo) ?? null,
    keysOf: (action) => [...(byAction.get(action) ?? [])],
    problems,
  }
}

/** A keymap from JSON text: an object of action id to a combo, a list of combos, or null. */
export function parseKeymap(json: string): Keymap {
  const data: unknown = JSON.parse(json)
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('A keymap is a JSON object')
  const out: Keymap = {}
  for (const [action, value] of Object.entries(data as Record<string, unknown>)) {
    const ok =
      value === null ||
      typeof value === 'string' ||
      (Array.isArray(value) && value.every((v): v is string => typeof v === 'string'))
    if (!ok) throw new Error(`${action}: a key, a list of keys or null`)
    out[action] = value as Combo | Combo[] | null
  }
  return out
}
