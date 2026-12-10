import { describe, expect, it } from 'vitest'
import {
  alignCut,
  integratedLoudness,
  loudestMoment,
  loudnessArguments,
  parseBlocks,
  parseSilences,
  pickVoice,
  stemArguments,
  truePeak,
  volumeExpression,
} from './audio.ts'
import type { AudioClip } from './types.ts'

const LINES = [
  '[Parsed_ebur128_0 @ 0x1] EBU +9 scale',
  '[Parsed_ebur128_0 @ 0x1] t: 0.0999792  TARGET:-23 LUFS    M:-120.7 S:-120.7     I: -70.0 LUFS       LRA:   0.0 LU  FTPK:  -8.3 dBFS  TPK:  -8.3 dBFS',
  '[Parsed_ebur128_2 @ 0x1] t: 0.499979   TARGET:-23 LUFS    M: -14.2 S:-120.7     I: -14.2 LUFS       LRA:   0.0 LU  FTPK:  -3.1  -0.4 dBFS  TPK:  -0.4 dBFS',
  '[Parsed_ebur128_2 @ 0x1] t: 0.599979   TARGET:-23 LUFS    M: -inf S:-120.7     I: -14.2 LUFS       LRA:   0.0 LU  FTPK:  -inf -inf dBFS  TPK:  -0.4 dBFS',
  '[silencedetect @ 0x1] silence_start: 3.13',
].join('\n')

function clip(fields: Partial<AudioClip>): AudioClip {
  return {
    key: 'k',
    label: 'a.wav',
    file: '/p/a.wav',
    start: 0,
    end: 4,
    mediaStart: 0,
    rate: 1,
    volume: 1,
    ...fields,
  }
}

describe('响度', () => {
  it('从 ebur128 的逐块输出读瞬时响度和每块最高的真峰值，加上偏移', () => {
    const blocks = parseBlocks(LINES, 10)
    expect(blocks).toHaveLength(3)
    expect(blocks[0]).toEqual({ t: 10.0999792, m: -120.7, peak: -8.3 })
    expect(blocks[1]).toEqual({ t: 10.499979, m: -14.2, peak: -0.4 })
    expect(blocks[2]?.m).toBe(Number.NEGATIVE_INFINITY)
  })

  it('综合响度照 BS.1770 的两道门限：-70 以下和比平均低 10 LU 以上的块不算', () => {
    const steady = Array.from({ length: 20 }, (_, index) => ({ t: index * 0.1, m: -14, peak: -3 }))
    expect(integratedLoudness(steady)).toBeCloseTo(-14, 5)
    const withQuiet = [...steady, ...Array.from({ length: 20 }, () => ({ t: 0, m: -40, peak: -30 }))]
    expect(integratedLoudness(withQuiet)).toBeCloseTo(-14, 5)
    expect(integratedLoudness([{ t: 0, m: -80, peak: -60 }])).toBeNull()
  })

  it('真峰值取最高的一块，时刻往前推一块；最响的一段取瞬时响度最高的块的开头', () => {
    const blocks = parseBlocks(LINES, 0)
    expect(truePeak(blocks)).toEqual({ value: -0.4, at: expect.closeTo(0.4, 3) })
    expect(loudestMoment(blocks)).toEqual({ value: -14.2, at: expect.closeTo(0.1, 3) })
    expect(truePeak([])).toBeNull()
  })

  it('几个文件先接起来再量', () => {
    expect(loudnessArguments(['a.wav'])).toContain('[0:a:0]ebur128=peak=true:framelog=verbose[out]')
    const joined = loudnessArguments(['a.wav', 'b.mp4']).join(' ')
    expect(joined).toContain('concat=n=2:v=0:a=1,ebur128=peak=true:framelog=verbose[out]')
  })
})

describe('停顿和切点', () => {
  it('silencedetect 的起止对成停顿，最后没结束的算到这一段末尾', () => {
    const text =
      'silence_start: 0\nsilence_end: 0.31 | silence_duration: 0.31\nsilence_start: 3.13\nsilence_end: 3.75\nsilence_start: 9.5\n'
    expect(parseSilences(text, 2, 10)).toEqual([
      { from: 2, to: 2.31 },
      { from: 5.13, to: 5.75 },
      { from: 11.5, to: 12 },
    ])
  })

  it('切点在停顿里算 0 帧，在外面时算离最近一边差几帧和早晚', () => {
    const pauses = [
      { from: 3.13, to: 3.76 },
      { from: 10.91, to: 11.51 },
    ]
    expect(alignCut(3.47, pauses, 30)).toMatchObject({ frames: 0, side: 'inside' })
    expect(alignCut(11.8, pauses, 30)).toMatchObject({ frames: 9, side: 'after', pause: pauses[1] })
    expect(alignCut(10.8, pauses, 30)).toMatchObject({ frames: 3, side: 'before' })
    expect(alignCut(5, [], 30)).toMatchObject({ pause: null, side: 'none' })
  })
})

describe('配音', () => {
  const voice = clip({ key: 'voice', label: '#voice（assets/vo_1.wav）', file: '/p/assets/vo_1.wav' })
  const music = clip({ key: 'music', label: '#music（assets/bgm.mp3）', file: '/p/assets/bgm.mp3' })

  it('没给 voice 时按名字认，其余都是背景声', () => {
    const picked = pickVoice([voice, music], null)
    expect(picked).toMatchObject({ ok: true, how: 'name', voice: [voice], background: [music] })
  })

  it('给了 voice 按元素 ID、文件名或相对路径认', () => {
    expect(pickVoice([voice, music], ['bgm.mp3'])).toMatchObject({ ok: true, how: 'given', voice: [music] })
    expect(pickVoice([voice, music], ['#music'])).toMatchObject({ ok: true, voice: [music] })
    expect(pickVoice([voice, music], ['assets/vo_1.wav'])).toMatchObject({ ok: true, voice: [voice] })
  })

  it('认不出时写明片子里有哪几条', () => {
    const plain = clip({ key: 'a', label: 'take3.wav', file: '/p/take3.wav' })
    const picked = pickVoice([plain, music], null)
    expect(picked.ok).toBe(false)
    if (!picked.ok) expect(picked.reason).toContain('take3.wav、#music（assets/bgm.mp3）')
    const wrong = pickVoice([plain], ['nope.wav'])
    if (!wrong.ok) expect(wrong.reason).toContain('nope.wav')
  })
})

describe('单独合一条声音', () => {
  it('按片子里的起止、从文件第几秒起、速率、音量裁好再对齐到这一段的开头', () => {
    const args = stemArguments(
      [clip({ start: 2, end: 6, mediaStart: 1, rate: 1.5, volume: 0.5 }), clip({ file: null })],
      3,
      8,
      'out.wav',
    )
    const joined = args?.join(' ') ?? ''
    expect(joined).toContain('-ss 2.5 -t 4.5 -i /p/a.wav')
    expect(joined).toContain('atempo=1.5')
    expect(joined).toContain('volume=0.5')
    expect(joined).toContain('adelay=0:all=1')
    expect(joined).toContain('apad=whole_dur=5,atrim=0:5')
    expect(stemArguments([clip({ start: 10, end: 12 })], 0, 5, 'out.wav')).toBeNull()
  })

  it('音量变化写成按时间插值的表达式', () => {
    const expression = volumeExpression(
      [
        { t: 1, v: 0 },
        { t: 2, v: 1 },
        { t: 3, v: 1 },
      ],
      1,
    )
    expect(expression).toBe('if(lt(t,0),0,if(lt(t,1),lerp(0,1,(t-0)/1),if(lt(t,2),lerp(1,1,(t-1)/1),1)))')
  })
})
