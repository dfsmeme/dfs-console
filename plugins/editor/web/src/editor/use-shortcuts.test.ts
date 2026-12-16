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

  it('[ ] 跳上一个、下一个分镜，全屏里也是这一套', () => {
    const calls: unknown[][] = []
    actionFor('[', false, handlers(calls))?.({} as KeyboardEvent)
    actionFor(']', false, handlers(calls))?.({} as KeyboardEvent)
    expect(calls.map(([name]) => name)).toEqual(['previousPanel', 'nextPanel'])
  })

  it('F 和 Esc 不归播放快捷键，留给全屏', () => {
    const calls: unknown[][] = []
    for (const key of ['f', 'F', 'Escape']) expect(actionFor(key, false, handlers(calls))).toBeNull()
  })
})
