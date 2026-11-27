/** Ported from graphtec tests/app/history.test.ts. */
import { describe, expect, test } from 'vitest'
import { History } from './history.js'

const make = (opts: { limit?: number } = {}) => {
  let t = 0
  const h = new History<string>('a', { now: () => t, mergeWindowMs: 500, ...opts })
  return {
    h,
    tick: (ms: number) => {
      t += ms
    },
  }
}

describe('History', () => {
  test('starts with nothing to undo or redo', () => {
    const { h } = make()
    expect(h.present).toBe('a')
    expect(h.canUndo).toBe(false)
    expect(h.canRedo).toBe(false)
    expect(h.undo()).toBeNull()
    expect(h.redo()).toBeNull()
  })
  test('undo steps back and redo steps forward again', () => {
    const { h } = make()
    h.commit('b')
    h.commit('c')
    expect(h.undo()).toBe('b')
    expect(h.undo()).toBe('a')
    expect(h.redo()).toBe('b')
    expect(h.present).toBe('b')
  })
  test('a new change after undoing discards what could have been redone', () => {
    const { h } = make()
    h.commit('b')
    h.undo()
    h.commit('z')
    expect(h.canRedo).toBe(false)
    expect(h.undo()).toBe('a')
  })
  test('a run of changes with the same tag is one step (a drag, typing in one field)', () => {
    const { h, tick } = make()
    h.commit('b', 'move:1')
    tick(100)
    h.commit('c', 'move:1')
    tick(100)
    h.commit('d', 'move:1')
    expect(h.present).toBe('d')
    expect(h.undo()).toBe('a')
  })
  test('the same tag after a pause is a new step', () => {
    const { h, tick } = make()
    h.commit('b', 'move:1')
    tick(2000)
    h.commit('c', 'move:1')
    expect(h.undo()).toBe('b')
  })
  test('different tags, or no tag, never merge', () => {
    const { h } = make()
    h.commit('b', 'move:1')
    h.commit('c', 'move:2')
    h.commit('d')
    h.commit('e')
    expect(h.undo()).toBe('d')
    expect(h.undo()).toBe('c')
    expect(h.undo()).toBe('b')
  })
  test('a change after undo does not merge into the step before it', () => {
    const { h } = make()
    h.commit('b', 'move:1')
    h.commit('c', 'move:1')
    h.undo()
    h.commit('d', 'move:1')
    expect(h.undo()).toBe('a')
    expect(h.redo()).toBe('d')
  })
  test('committing the very same value does nothing', () => {
    const { h } = make()
    h.commit('a')
    expect(h.canUndo).toBe(false)
  })
  test('only the most recent steps are kept', () => {
    const { h } = make({ limit: 3 })
    for (const s of ['b', 'c', 'd', 'e', 'f']) h.commit(s)
    expect(h.undo()).toBe('e')
    expect(h.undo()).toBe('d')
    expect(h.undo()).toBe('c')
    expect(h.undo()).toBeNull()
  })
  test('reset starts over: nothing before it can be undone to', () => {
    const { h } = make()
    h.commit('b')
    h.reset('z')
    expect(h.present).toBe('z')
    expect(h.canUndo).toBe(false)
  })
})
