import { describe, expect, it } from 'vitest'
import type { StyleExample } from '../../../shared/api'
import { railOrder } from './example-rail'

const example = (id: string, kind: StyleExample['kind'], section: string | null): StyleExample => ({
  id,
  kind,
  source: 'added',
  name: `${id}.bin`,
  size: 1,
  caption: '',
  section,
  counter: false,
})

describe('右栏的示例', () => {
  const examples = [
    example('a', 'image', 'look'),
    example('b', 'audio', 'design'),
    example('c', 'video', 'design'),
    example('d', 'image', null),
  ]
  const sectionOf = (item: StyleExample) => item.section

  it('不放音频，照原来的先后', () => {
    expect(railOrder(examples, sectionOf, null).map((item) => item.id)).toEqual(['a', 'c', 'd'])
  })

  it('正在改的那节挂着的排最前', () => {
    expect(railOrder(examples, sectionOf, 'design').map((item) => item.id)).toEqual(['c', 'a', 'd'])
    expect(railOrder(examples, sectionOf, 'render').map((item) => item.id)).toEqual(['a', 'c', 'd'])
  })
})
