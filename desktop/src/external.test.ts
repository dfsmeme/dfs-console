import { describe, expect, it } from 'vitest'
import { opensExternally } from './external.ts'

describe('opensExternally', () => {
  it('opens web and mail links', () => {
    expect(opensExternally('https://example.com/a')).toBe(true)
    expect(opensExternally('http://127.0.0.1:9010/')).toBe(true)
    expect(opensExternally('mailto:a@example.com')).toBe(true)
  })

  it('never hands dropped files or other schemes to the system', () => {
    expect(opensExternally('file:///C:/Users/a/%E5%BD%95%E5%B1%8F.mp4')).toBe(false)
    expect(opensExternally('file:///home/a/clip.mp4')).toBe(false)
    expect(opensExternally('javascript:alert(1)')).toBe(false)
    expect(opensExternally('not a url')).toBe(false)
  })
})
