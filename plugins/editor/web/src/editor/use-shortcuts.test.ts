import { describe, expect, it } from 'vitest'
import { actionFor, type ShortcutHandlers } from './use-shortcuts'

function handlers(calls: unknown[][]): ShortcutHandlers {
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args])
    }
  return {
    toggle: record('toggle'),
    step: record('step'),
    stepSeconds: record('stepSeconds'),
    toStart: record('toStart'),
    toEnd: record('toEnd'),
    faster: record('faster'),
    slower: record('slower'),
    previousPanel: record('previousPanel'),
    nextPanel: record('nextPanel'),
  }
}

describe('actionFor', () => {
  it('空格把按键交给播放切换', () => {
    const calls: unknown[][] = []
    const key = { key: ' ' } as KeyboardEvent
    actionFor(' ', false, handlers(calls))?.(key)
    expect(calls).toEqual([['toggle', key]])
  })

  it('Shift + 方向键按秒走', () => {
    const calls: unknown[][] = []
    actionFor('ArrowLeft', true, handlers(calls))?.({} as KeyboardEvent)
    expect(calls).toEqual([['stepSeconds', -1]])
  })
})
