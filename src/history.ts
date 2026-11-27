/**
 * Undo and redo for any value that is replaced, never changed in place.
 * Ported from graphtec `src/app/history.ts`.
 */
export type HistoryOptions = {
  /** How many steps back are kept. */
  limit?: number
  /** Changes with the same tag closer together than this count as one step. */
  mergeWindowMs?: number
  now?: () => number
}

export class History<T> {
  private past: T[] = []
  private future: T[] = []
  private current: T
  private lastTag: string | null = null
  private lastTime = 0
  private readonly limit: number
  private readonly mergeWindowMs: number
  private readonly now: () => number

  constructor(initial: T, opts: HistoryOptions = {}) {
    this.current = initial
    this.limit = opts.limit ?? 100
    this.mergeWindowMs = opts.mergeWindowMs ?? 700
    this.now = opts.now ?? (() => Date.now())
  }

  get present(): T {
    return this.current
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  /**
   * Records a new value. Give a `tag` to continuous edits (a drag, typing in one field) so the
   * whole run undoes in one step.
   */
  commit(next: T, tag?: string): void {
    if (next === this.current) return
    const t = this.now()
    const continues = tag !== undefined && tag === this.lastTag && t - this.lastTime <= this.mergeWindowMs
    if (!continues) {
      this.past.push(this.current)
      if (this.past.length > this.limit) this.past.shift()
    }
    this.current = next
    this.future = []
    this.lastTag = tag ?? null
    this.lastTime = t
  }

  /** Starts over from `value`: nothing before it can be undone to. */
  reset(value: T): void {
    this.past = []
    this.future = []
    this.current = value
    this.lastTag = null
  }

  /** Steps back; returns the value now current, or null if there was nothing to undo. */
  undo(): T | null {
    const previous = this.past.pop()
    if (previous === undefined) return null
    this.future.push(this.current)
    this.current = previous
    this.lastTag = null
    return previous
  }

  redo(): T | null {
    const next = this.future.pop()
    if (next === undefined) return null
    this.past.push(this.current)
    this.current = next
    this.lastTag = null
    return next
  }
}
