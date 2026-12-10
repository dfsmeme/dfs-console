import { describe, expect, it } from 'vitest'
import {
  frameKeyOf,
  type KeyValueStore,
  OWNED_FRAMES_KEY,
  OWNED_FRAMES_LIMIT,
  rememberOwnedFrame,
} from './frame-memory'

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
}

describe('播放位置按对话记', () => {
  it('嵌在工作台里时按视图的归属（对话）分开记，单独打开时按工程和合成记', () => {
    expect(frameKeyOf('prj_a', 'Main', 'thr_1')).toBe('dfs-editor:prj_a:frame:Main:thr_1')
    expect(frameKeyOf('prj_a', 'Main', 'thr_2')).not.toBe(frameKeyOf('prj_a', 'Main', 'thr_1'))
    expect(frameKeyOf('prj_a', 'Main', null)).toBe('dfs-editor:prj_a:frame:Main')
  })

  it('只留最近用过的几个对话的，更早的删掉，本机存储不越攒越多', () => {
    const store = memoryStore()
    for (let index = 0; index < OWNED_FRAMES_LIMIT + 3; index++) {
      const key = frameKeyOf('prj_a', 'Main', `thr_${index}`)
      store.setItem(key, String(index))
      rememberOwnedFrame(store, key)
    }
    expect(store.getItem(frameKeyOf('prj_a', 'Main', 'thr_0'))).toBeNull()
    expect(store.getItem(frameKeyOf('prj_a', 'Main', 'thr_2'))).toBeNull()
    expect(store.getItem(frameKeyOf('prj_a', 'Main', 'thr_3'))).toBe('3')
    expect(JSON.parse(store.getItem(OWNED_FRAMES_KEY) ?? '[]')).toHaveLength(OWNED_FRAMES_LIMIT)
  })

  it('又用到的提到最前面，坏了的记录当没有', () => {
    const store = memoryStore()
    store.setItem(OWNED_FRAMES_KEY, '{ 坏了')
    rememberOwnedFrame(store, 'a')
    rememberOwnedFrame(store, 'b')
    rememberOwnedFrame(store, 'a')
    expect(JSON.parse(store.getItem(OWNED_FRAMES_KEY) ?? '[]')).toEqual(['a', 'b'])
  })
})
