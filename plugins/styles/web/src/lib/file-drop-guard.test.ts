import { describe, expect, it } from 'vitest'
import { acceptsFile, isFileDrag, refuseStrayDrop } from './file-drop-guard'

describe('acceptsFile', () => {
  it('matches extensions, wildcards and exact types like an input accept list', () => {
    expect(acceptsFile('.zip,application/zip', { name: '风格包.ZIP', type: '' })).toBe(true)
    expect(acceptsFile('.zip,application/zip', { name: 'a', type: 'application/zip' })).toBe(true)
    expect(acceptsFile('image/*,video/mp4', { name: 'a.webm', type: 'video/webm' })).toBe(false)
    expect(acceptsFile('image/*,video/mp4', { name: 'a.png', type: 'image/png' })).toBe(true)
    expect(acceptsFile('', { name: 'a', type: '' })).toBe(true)
  })
})

describe('refuseStrayDrop', () => {
  it('stops stray file drops and leaves text drags alone', () => {
    const stray = {
      defaultPrevented: false,
      dataTransfer: { types: ['Files'], dropEffect: 'copy' },
      hit: false,
      preventDefault() {
        this.hit = true
      },
    }
    refuseStrayDrop(stray)
    expect([stray.hit, stray.dataTransfer.dropEffect]).toEqual([true, 'none'])
    expect(isFileDrag(['text/plain'])).toBe(false)
  })
})
