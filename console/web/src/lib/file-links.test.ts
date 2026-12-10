import { describe, expect, it } from 'vitest'
import type { PluginStatus } from '../../../shared/api'
import {
  copiedPath,
  fileLinkHint,
  fileLinkKind,
  fileLinkLabel,
  fileLinkOf,
  fileOpenRequest,
  mediaFileIcon,
} from './file-links'

describe('助手回复里指向本机文件的链接', () => {
  it('认出相对路径、绝对路径和 file:// 地址，去掉行号另记', () => {
    expect(fileLinkOf('example.tsx:50')).toEqual({ path: 'example.tsx', line: '50' })
    expect(fileLinkOf('remotion/src/chapters/example.tsx')).toEqual({
      path: 'remotion/src/chapters/example.tsx',
      line: null,
    })
    expect(fileLinkOf('./remotion/src/a.tsx:12:3')).toEqual({ path: 'remotion/src/a.tsx', line: '12:3' })
    expect(fileLinkOf('/home/me/work/001_a/remotion/src/a.tsx#L5-L9')).toEqual({
      path: '/home/me/work/001_a/remotion/src/a.tsx',
      line: '5-9',
    })
    expect(fileLinkOf('file:///home/me/%E5%BD%95%E5%B1%8F.mp4')).toEqual({ path: '/home/me/录屏.mp4', line: null })
    expect(fileLinkOf('remotion/public/%E9%85%8D%E4%B9%90%20%E4%B8%80.mp3')).toEqual({
      path: 'remotion/public/配乐 一.mp3',
      line: null,
    })
  })

  it('网页、邮件、页内锚点和工作台自己的地址不算', () => {
    for (const href of [
      'https://remotion.dev/docs',
      'http://127.0.0.1:9010/t/thr_1',
      'mailto:a@b.c',
      '#section',
      '?tab=editor',
      '//cdn.example.com/x.js',
      '/t/thr_1?tab=editor',
      '/new/prj_1',
      '/p/prj_1?tab=assets',
      '/g/assets',
      '/settings/claude',
      '/',
      '',
      undefined,
    ]) {
      expect(fileLinkOf(href)).toBeNull()
    }
  })

  it('链接的字写成文件名：字就是路径时换成文件名，别的照写', () => {
    const link = { path: 'remotion/src/chapters/example.tsx', line: '50' }
    expect(fileLinkLabel('remotion/src/chapters/example.tsx:50', 'x', link)).toBe('example.tsx:50')
    expect(fileLinkLabel('example.tsx:50', 'example.tsx:50', link)).toBe('example.tsx:50')
    expect(fileLinkLabel('example.tsx', '/abs/example.tsx:50', link)).toBe('example.tsx')
    expect(fileLinkLabel('', 'x', { path: 'a/b.mp4', line: null })).toBe('b.mp4')
  })
})

const editor: Pick<PluginStatus, 'pluginId' | 'windows'> = {
  pluginId: 'editor',
  windows: [
    { id: 'editor', name: '剪辑', icon: null, viewUrl: '/', key: null, newTab: true, files: null },
    {
      id: 'editor.viewer',
      name: '查看文件',
      icon: 'file-search',
      viewUrl: '/viewer',
      key: 'file',
      newTab: false,
      files: { extensions: ['mp4', 'wav', 'png'], dirs: ['remotion/public/', 'resources/'] },
    },
  ],
}

describe('在哪种窗口里打开', () => {
  it('工程里的文件按清单声明找能开它的窗口，键值是工程里的路径', () => {
    expect(fileOpenRequest([editor], 'prj_1', { state: 'file', path: 'remotion/public/example/clip.mp4' })).toEqual({
      plugin: 'editor',
      window: 'viewer',
      project: 'prj_1',
      key: 'remotion/public/example/clip.mp4',
      title: 'clip.mp4',
    })
  })

  it('没有窗口声明能开、不是文件、找不到、工程外的都不开', () => {
    expect(fileOpenRequest([editor], 'prj_1', { state: 'file', path: 'remotion/src/chapters/example.tsx' })).toBeNull()
    expect(fileOpenRequest([editor], 'prj_1', { state: 'dir', path: 'remotion/public' })).toBeNull()
    expect(fileOpenRequest([editor], 'prj_1', { state: 'missing', path: 'remotion/public/gone.mp4' })).toBeNull()
    expect(fileOpenRequest([editor], 'prj_1', { state: 'outside', path: '/tmp/a.mp4' })).toBeNull()
    expect(fileOpenRequest(null, 'prj_1', { state: 'file', path: 'remotion/public/a.mp4' })).toBeNull()
  })
})

describe('悬停和复制', () => {
  const link = { path: 'example.tsx', line: '50' }

  it('悬停写工程里的路径，复制的也是它（带行号）', () => {
    const located = { state: 'file' as const, path: 'remotion/src/chapters/example.tsx' }
    expect(fileLinkHint(located, link)).toBe('工程中的路径：remotion/src/chapters/example.tsx:50')
    expect(copiedPath(located, link)).toBe('remotion/src/chapters/example.tsx:50')
  })

  it('工程外的写完整路径，找不到的写原样', () => {
    expect(fileLinkHint({ state: 'outside', path: '/tmp/a.md' }, { path: '/tmp/a.md', line: null })).toBe(
      '工程外的文件：/tmp/a.md',
    )
    expect(fileLinkHint({ state: 'missing', path: 'example.tsx' }, link)).toBe('工程中未找到 example.tsx:50')
    expect(copiedPath({ state: 'missing', path: 'x' }, link)).toBe('example.tsx:50')
    expect(fileLinkHint(null, link)).toBe('example.tsx:50')
  })
})

describe('fileLinkKind', () => {
  it('按扩展名分出视频、音频、图片、代码，大小写不论', () => {
    expect(fileLinkKind('remotion/public/example/clip.MP4', null)).toBe('video')
    expect(fileLinkKind('remotion/public/sfx/tap.wav', null)).toBe('audio')
    expect(fileLinkKind('resources/cover.webp', null)).toBe('image')
    expect(fileLinkKind('remotion/src/chapters/example.tsx', null)).toBe('code')
    expect(fileLinkKind('remotion/src/cues.json', null)).toBe('code')
  })

  it('目录和认不出的文件', () => {
    expect(fileLinkKind('remotion/src', { state: 'dir', path: 'remotion/src' })).toBe('folder')
    expect(fileLinkKind('remotion/public/', null)).toBe('folder')
    expect(fileLinkKind('remotion/public/fonts/NotoSansSC.ttf', null)).toBe('file')
    expect(fileLinkKind('Makefile', null)).toBe('file')
  })
})

describe('mediaFileIcon', () => {
  it('视频、音频、图片给和文件链接同一套的图标名，别的没有', () => {
    expect(mediaFileIcon('remotion/public/example/clip.mp4')).toBe('file-play')
    expect(mediaFileIcon('remotion/public/sfx/tap.WAV')).toBe('file-volume')
    expect(mediaFileIcon('resources/cover.webp')).toBe('file-image')
    expect(mediaFileIcon('remotion/src/Root.tsx')).toBeNull()
    expect(mediaFileIcon('remotion/public/')).toBeNull()
  })
})
