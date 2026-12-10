import { describe, expect, it } from 'vitest'
import { matchUse, parseUseKey } from './use-key'

const item = (key: string, from: number, sound = false) => ({ key, from, sound })

describe('按块的 key 找回同一处', () => {
  it('拆出种类、名字和起点；视频的声音按视频算', () => {
    expect(parseUseKey('audio|cue:room/|配乐_一.wav|0|235@0')).toEqual({ kind: 'audio', name: '配乐_一.wav', start: 0 })
    expect(parseUseKey('video|a/b|clip.mp4|151|235@151#sound')).toEqual({ kind: 'video', name: 'clip.mp4', start: 151 })
    expect(parseUseKey('nonsense')).toBeNull()
  })

  it('key 一样就是它；父级路径变了（运行时晚挂上一层 Sequence）按种类、文件和起点找', () => {
    const items = [item('audio|cue:room|a.wav|0|235@0', 0), item('audio|cue:room|a.wav|300|400@300', 300)]
    expect(matchUse(items, 'audio|cue:room|a.wav|300|400@300')?.from).toBe(300)
    expect(matchUse(items, 'audio|cue:room/|a.wav|0|235@0')?.from).toBe(0)
    expect(matchUse(items, 'audio|cue:room/|a.wav|290|380@290')?.from).toBe(300)
    expect(matchUse(items, 'audio|x|b.wav|0|1@0')).toBeNull()
  })

  it('点的是视频的声音时找到视频那一块', () => {
    const items = [item('video|p|v.mp4|0|9@0', 0), item('video|p|v.mp4|0|9@0#sound', 0, true)]
    expect(matchUse(items, 'video|q|v.mp4|0|9@0#sound')?.sound).toBe(false)
    expect(matchUse(items, 'video|p|v.mp4|0|9@0#sound')?.sound).toBe(true)
  })
})
