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

describe('isFileDrag', () => {
  it('takes over only drags that carry files', () => {
    expect(isFileDrag(['Files'])).toBe(true)
    expect(isFileDrag(['text/uri-list', 'Files'])).toBe(true)
    expect(isFileDrag(['text/plain'])).toBe(false)
    expect(isFileDrag(undefined)).toBe(false)
  })
})

describe('refuseStrayDrop', () => {
  function event(types: string[], prevented = false) {
    return {
      defaultPrevented: prevented,
      dataTransfer: { types, dropEffect: 'copy' },
      prevented: false,
      preventDefault() {
        this.prevented = true
      },
    }
  }

  it('stops a file dropped outside the chat from opening', () => {
    const stray = event(['Files'])
    refuseStrayDrop(stray)
    expect(stray.prevented).toBe(true)
    expect(stray.dataTransfer.dropEffect).toBe('none')
  })

  it('leaves text drags and drops someone already took', () => {
    const text = event(['text/plain'])
    refuseStrayDrop(text)
    expect(text.prevented).toBe(false)
    const taken = event(['Files'], true)
    refuseStrayDrop(taken)
    expect(taken.dataTransfer.dropEffect).toBe('copy')
  })
})
