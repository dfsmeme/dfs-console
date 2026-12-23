import { describe, expect, it } from 'vitest'
import { linkKey, parseFeed, plainText, titleKey } from './feed.ts'

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>站点</title>
<item><title><![CDATA[模型 A 发布 &amp; 降价]]></title><link>https://example.com/a?utm_source=rss</link>
<description>&lt;p&gt;更快&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;</description><pubDate>Wed, 23 Dec 2026 01:00:00 GMT</pubDate></item>
<item><title>没有网址</title></item>
<item><title>危险</title><link>javascript:alert(1)</link></item></channel></rss>`
const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">v1.2</title>
<link rel="self" href="/self"/><link rel="alternate" href="/releases/1.2"/><updated>2026-12-22T00:00:00Z</updated>
<content type="html">&lt;b&gt;修复&lt;/b&gt;</content></entry></feed>`

describe('读信息源', () => {
  it('RSS 去掉标签和脚本，没有可用网址的不要', () => {
    expect(parseFeed(RSS, 'https://example.com/feed')).toEqual([
      {
        title: '模型 A 发布 & 降价',
        url: 'https://example.com/a?utm_source=rss',
        summary: '更快',
        publishedAt: Date.UTC(2026, 11, 23, 1),
      },
    ])
  })

  it('Atom 取正文页的相对地址', () => {
    expect(parseFeed(ATOM, 'https://example.com/feed')?.[0]).toMatchObject({
      title: 'v1.2',
      url: 'https://example.com/releases/1.2',
      summary: '修复',
    })
  })

  it('网页不是信息源，空的信息源没有内容', () => {
    expect(parseFeed('<!doctype html><html></html>', 'https://example.com')).toBeNull()
    expect(parseFeed('<rss><channel/></rss>', 'https://example.com')).toEqual([])
  })

  it('同一篇的不同写法得到同一个键', () => {
    expect(linkKey('https://www.example.com/a/?utm_medium=x&b=2&a=1#top')).toBe(linkKey('http://example.com/a?a=1&b=2'))
    expect(linkKey('https://example.com/a?id=1')).not.toBe(linkKey('https://example.com/a?id=2'))
    expect(titleKey('GPT-5 发布！')).toBe(titleKey('gpt 5 发布'))
    expect(titleKey('Codex 1.2')).not.toBe(titleKey('Codex 12'))
    expect(plainText('<style>a{}</style>甲<br>乙')).toBe('甲 乙')
  })
})
