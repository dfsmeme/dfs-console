import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { filmMediaTags, mediaSrcOf, mediaTagsOf } from './hyperframes-media-tags.ts'

const INDEX = [
  '<!doctype html>',
  '<html><head><script>const fake = "<video id=\\"x\\" src=\\"y.mp4\\">"</script></head>',
  '<body>',
  '  <div id="root" data-composition-id="main">',
  '    <!-- <audio id="old" src="assets/old.wav"></audio> -->',
  '    <video id="screen" src="assets/screen%201.mp4" muted data-start="0"></video>',
  '    <audio src="./assets/bgm.mp3" data-start="0"></audio>',
  '    <audio data-hf-id="vo"><source src="assets/vo.wav"></audio>',
  '    <img id="logo" src="https://example.com/logo.png">',
  '    <video id="broll" src="assets/b.mp4" data-has-audio="false"></video>',
  '    <div data-composition-src="compositions/outro.html"></div>',
  '  </div>',
  '</body></html>',
].join('\n')

const OUTRO = [
  '<template>',
  '  <div data-composition-id="outro">',
  '    <img id="end" src="../assets/end.png">',
  '  </div>',
  '</template>',
].join('\n')

describe('HyperFrames 媒体标签', () => {
  it('列出视频、声音、图片的位置、ID、文件和静音（muted 或声明没有声音），跳过注释和脚本里的字', () => {
    expect(mediaTagsOf('index.html', INDEX, 'video')).toEqual([
      {
        file: 'video/index.html',
        line: 6,
        column: 5,
        tag: 'video',
        id: 'screen',
        src: 'assets/screen 1.mp4',
        muted: true,
      },
      { file: 'video/index.html', line: 7, column: 5, tag: 'audio', id: null, src: 'assets/bgm.mp3', muted: false },
      { file: 'video/index.html', line: 8, column: 5, tag: 'audio', id: 'vo', src: 'assets/vo.wav', muted: false },
      { file: 'video/index.html', line: 9, column: 5, tag: 'img', id: 'logo', src: null, muted: false },
      { file: 'video/index.html', line: 10, column: 5, tag: 'video', id: 'broll', src: 'assets/b.mp4', muted: true },
    ])
  })

  it('子合成里的地址按它自己的文件解析', () => {
    expect(mediaTagsOf('compositions/outro.html', OUTRO, '.')).toEqual([
      {
        file: 'compositions/outro.html',
        line: 3,
        column: 5,
        tag: 'img',
        id: 'end',
        src: 'assets/end.png',
        muted: false,
      },
    ])
  })

  it('工程外、外网、data 地址不算文件', () => {
    expect(mediaSrcOf('index.html', '../outside.mp4')).toBeNull()
    expect(mediaSrcOf('index.html', 'data:image/png;base64,AA')).toBeNull()
    expect(mediaSrcOf('index.html', '/abs.mp4')).toBeNull()
    expect(mediaSrcOf('index.html', 'a.mp4?v=2#t')).toBe('a.mp4')
  })

  it('读根合成和它引用的子合成', async () => {
    const repo = await mkdtemp(path.join(tmpdir(), 'hf-media-'))
    try {
      await mkdir(path.join(repo, 'video', 'compositions'), { recursive: true })
      await writeFile(path.join(repo, 'video', 'index.html'), INDEX)
      await writeFile(path.join(repo, 'video', 'compositions', 'outro.html'), OUTRO)
      const tags = await filmMediaTags(repo, { engine: 'hyperframes', dir: 'video' })
      expect(tags.map(({ file, id }) => `${file}#${id}`)).toEqual([
        'video/index.html#screen',
        'video/index.html#null',
        'video/index.html#vo',
        'video/index.html#logo',
        'video/index.html#broll',
        'video/compositions/outro.html#end',
      ])
    } finally {
      await rm(repo, { recursive: true, force: true })
    }
  })
})
