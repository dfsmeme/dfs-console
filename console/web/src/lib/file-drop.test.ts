import { DESKTOP_UPLOADS_KEY } from '@dfs/contracts/uploads'
import { describe, expect, it, vi } from 'vitest'
import {
  dropMediaOf,
  isInside,
  isMediaFile,
  planFiles,
  routeFiles,
  splitTransfer,
  type TransferItem,
} from './file-drop'

function file(name: string) {
  return new File(['x'], name)
}

function item(entry: File, directory = false): TransferItem {
  return { kind: 'file', getAsFile: () => entry, webkitGetAsEntry: () => ({ isDirectory: directory }) }
}

describe('splitTransfer', () => {
  it('separates folders from files and skips strings', () => {
    const clip = file('录屏 01.mp4')
    const folder = file('录屏')
    const text: TransferItem = { kind: 'string', getAsFile: () => null }
    expect(splitTransfer({ files: [clip, folder], items: [item(clip), item(folder, true), text] })).toMatchObject({
      files: [clip],
      folders: [folder],
    })
  })

  it('keeps the file handle of a dropped file so the upload can resume after a reload', async () => {
    const clip = file('录屏 01.mp4')
    const handle = { kind: 'file', name: clip.name } as FileSystemHandle
    const dropped = splitTransfer({
      files: [clip],
      items: [{ ...item(clip), getAsFileSystemHandle: async () => handle }],
    })
    expect(await dropped.handles?.get(clip)).toBe(handle)
  })

  it('桌面接手原文件，不申请也不等浏览器的续传句柄', () => {
    const clip = file('录音(1).wav')
    const getAsFileSystemHandle = vi.fn(() => new Promise<null>(() => {}))
    vi.stubGlobal(DESKTOP_UPLOADS_KEY, {})
    try {
      const dropped = splitTransfer({ files: [clip], items: [{ ...item(clip), getAsFileSystemHandle }] })
      expect(dropped.files).toEqual([clip])
      expect(getAsFileSystemHandle).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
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
      [clip, '/work/video/a.mp4'],
      [folder, '/home/a/录屏'],
    ])
    expect(
      planFiles({ files: [clip, shot], folders: [folder] }, (entry) => paths.get(entry) ?? null, ['/work/video']),
    ).toEqual({
      paths: ['/work/video/a.mp4', '/home/a/录屏'],
      uploads: [shot],
      media: [],
      folders: 0,
    })
  })

  it('in the host window, recordings and videos outside the project go to the library, the rest stay paths', () => {
    const voice = file('12月14日(1).mp3')
    const clip = new File(['x'], '演示（2）', { type: 'video/mp4' })
    const doc = file('notes.pdf')
    const inside = file('take.mov')
    const paths = new Map([
      [voice, 'C:\\Users\\me\\Desktop\\12月14日(1).mp3'],
      [clip, '/home/me/演示（2）'],
      [doc, '/home/me/notes.pdf'],
      [inside, 'c:\\work\\Video\\take.mov'],
    ])
    const plan = planFiles({ files: [voice, clip, doc, inside], folders: [] }, (entry) => paths.get(entry) ?? null, [
      'C:/Work/video',
    ])
    expect(plan.media.map((entry) => entry.file)).toEqual([voice, clip])
    expect(plan.paths).toEqual(['/home/me/notes.pdf', 'c:\\work\\Video\\take.mov'])
    expect(plan.uploads).toEqual([])
  })

  it('tells from the dragged types whether recordings or videos are coming', () => {
    const f = (type: string) => ({ kind: 'file', type })
    expect(dropMediaOf([f('audio/mpeg'), f('video/mp4')])).toBe('all')
    expect(dropMediaOf([f('audio/mpeg'), f('application/pdf')])).toBe('some')
    expect(dropMediaOf([f('image/png'), { kind: 'string', type: 'text/plain' }])).toBe('none')
  })

  it('a path counts as inside the project only under its folder', () => {
    expect(isInside('/work/video/a.mp3', ['/work/video'])).toBe(true)
    expect(isInside('/work/video2/a.mp3', ['/work/video'])).toBe(false)
    expect(isInside('/Work/video/a.mp3', ['/work/video'])).toBe(false)
  })

  it('goes by the extension first and only reads the type when the extension says nothing', () => {
    const typed = (name: string, type: string) => ({ name, type })
    expect(isMediaFile(typed('main.ts', 'video/mp2t'))).toBe(false)
    expect(isMediaFile(typed('list.m3u', 'audio/x-mpegurl'))).toBe(false)
    expect(isMediaFile(typed('take.mkv', ''))).toBe(true)
    expect(isMediaFile(typed('录音', 'audio/mp4'))).toBe(true)
    expect(isMediaFile(typed('cover.png', 'video/mp4'))).toBe(false)
    expect(dropMediaOf([{ kind: 'file', type: 'video/mp2t' }])).toBe('none')
  })

  it('compares Windows paths whatever the case or slashes, including shares and trailing slashes', () => {
    expect(isInside('C:/Work/Video/a.mp3', ['c:\\work\\video\\'])).toBe(true)
    expect(isInside('\\\\nas\\proj\\a.mp3', ['\\\\NAS\\Proj'])).toBe(true)
    expect(isInside('/work/video/a.mp3', ['/work/video/'])).toBe(true)
    expect(isInside('/work/video/a.mp3', [])).toBe(false)
  })

  it('uploads everything in a browser and counts folders it cannot take', () => {
    const clip = file('a.mp4')
    expect(planFiles({ files: [clip], folders: [file('录屏')] }, null)).toEqual({
      paths: [],
      uploads: [clip],
      media: [],
      folders: 1,
    })
  })
})

describe('routeFiles', () => {
  const voice = file('a.mp3')
  const clip = file('b.mp4')
  const shot = file('shot.png')
  const plan = {
    paths: ['/home/me/notes.pdf'],
    uploads: [shot],
    media: [
      { file: voice, path: '/home/me/a.mp3' },
      { file: clip, path: '/home/me/b.mp4' },
    ],
    folders: 0,
  }

  it('sends recordings and videos to the library and keeps every path in one insert', () => {
    expect(routeFiles(plan, true, 5)).toMatchObject({
      insert: ['/home/me/notes.pdf'],
      taken: [shot, voice, clip],
      cardsFull: [],
      dropped: 0,
    })
  })

  it('puts the media back as paths next to the other paths when the library is missing', () => {
    const routed = routeFiles(plan, false, 5)
    expect(routed.insert).toEqual(['/home/me/notes.pdf', '/home/me/a.mp3', '/home/me/b.mp4'])
    expect(routed.taken).toEqual([shot])
    expect(routed.noLibrary.map((entry) => entry.file)).toEqual([voice, clip])
  })

  it('puts the media that do not fit as paths and counts the other files that were dropped', () => {
    const routed = routeFiles(plan, true, 2)
    expect(routed.insert).toEqual(['/home/me/notes.pdf', '/home/me/b.mp4'])
    expect(routed.takenMedia.map((entry) => entry.file)).toEqual([voice])
    expect(routeFiles(plan, true, 0)).toMatchObject({ dropped: 1, taken: [] })
  })
})
