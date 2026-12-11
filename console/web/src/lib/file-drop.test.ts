import { describe, expect, it } from 'vitest'
import { isFileDrag, planFiles, refuseStrayDrop, splitTransfer, type TransferItem } from './file-drop'

function file(name: string) {
  return new File(['x'], name)
}

function item(entry: File, directory = false): TransferItem {
  return { kind: 'file', getAsFile: () => entry, webkitGetAsEntry: () => ({ isDirectory: directory }) }
}

describe('isFileDrag', () => {
  it('takes over only drags that carry files', () => {
    expect(isFileDrag(['Files'])).toBe(true)
    expect(isFileDrag(['text/uri-list', 'Files'])).toBe(true)
    expect(isFileDrag(['text/plain'])).toBe(false)
    expect(isFileDrag(undefined)).toBe(false)
  })
})

describe('splitTransfer', () => {
  it('separates folders from files and skips strings', () => {
    const clip = file('录屏 01.mp4')
    const folder = file('录屏')
    const text: TransferItem = { kind: 'string', getAsFile: () => null }
    expect(splitTransfer({ files: [clip, folder], items: [item(clip), item(folder, true), text] })).toEqual({
      files: [clip],
      folders: [folder],
    })
  })

  it('reads files when items are missing, as on paste in some browsers', () => {
    const shot = file('image.png')
    expect(splitTransfer({ files: [shot] })).toEqual({ files: [shot], folders: [] })
  })
})

describe('planFiles', () => {
  it('uses local paths when the desktop app gives them, uploads the rest', () => {
    const clip = file('a.mp4')
    const shot = file('image.png')
    const folder = file('录屏')
    const paths = new Map([
      [clip, '/home/a/a.mp4'],
      [folder, '/home/a/录屏'],
    ])
    expect(planFiles({ files: [clip, shot], folders: [folder] }, (entry) => paths.get(entry) ?? null)).toEqual({
      paths: ['/home/a/a.mp4', '/home/a/录屏'],
      uploads: [shot],
      folders: 0,
    })
  })

  it('uploads everything in a browser and counts folders it cannot take', () => {
    const clip = file('a.mp4')
    expect(planFiles({ files: [clip], folders: [file('录屏')] }, null)).toEqual({
      paths: [],
      uploads: [clip],
      folders: 1,
    })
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
