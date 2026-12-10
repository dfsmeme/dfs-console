import { describe, expect, it } from 'vitest'
import { scriptSentences, unplacedSentences } from './script.ts'

const lines = (...texts: string[]) => ({ lines: texts.map((text) => ({ text })) })

describe('文案的句子', () => {
  it('按句号、问号、叹号、分号和换行分句，逗号不分，空的和只有标点的不算', () => {
    expect(scriptSentences('难怪都说人类对手机的开发不足1%\n\n你看，我这个文件夹里。真的吗？好！……\n# \n')).toEqual([
      '难怪都说人类对手机的开发不足1%',
      '你看，我这个文件夹里。',
      '真的吗？',
      '好！',
    ])
  })

  it('不看空白、标点、大小写，一句拆在几句口播、几条分镜里也算落进去了；没落进的按文案的顺序列出', () => {
    const script =
      '这背后的秘密就是手机助手现在把相册的能力给集成了进来\n也就是说，现在不管是Photogen5.5\n全都可以直接调用\nok，直接添加'
    const panels = [
      lines('这背后的秘密', '就是手机助手现在把相册的能力给集成了进来'),
      lines('也就是说'),
      lines('现在不管是 photogen 5.5'),
    ]
    expect(unplacedSentences(script, panels)).toEqual(['全都可以直接调用', 'ok，直接添加'])
    expect(unplacedSentences('', panels)).toEqual([])
    expect(unplacedSentences(script, [])).toHaveLength(4)
  })
})
