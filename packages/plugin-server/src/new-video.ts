import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_FRAME_SIZE, WEB_ENTRY, WEB_VIDEO_META } from '@dfs/contracts'

export const NEW_VIDEO_FPS = 30
export const NEW_VIDEO_SECONDS = 5

export function newVideoPage() {
  const { width, height } = DEFAULT_FRAME_SIZE
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="${WEB_VIDEO_META}" content="width=${width}, height=${height}, fps=${NEW_VIDEO_FPS}, duration=${NEW_VIDEO_SECONDS}" />
    <style>
      html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #000; }
    </style>
  </head>
  <body>
    <script>
      window.dfsVideo = { media: [], marks: {}, seek(seconds) {} }
    </script>
  </body>
</html>
`
}

export function isNewVideoPage(text: string) {
  const plain = (page: string) => page.replace(/\bduration=[\d.]+/, '').replace(/\s+/g, '')
  return plain(text) === plain(newVideoPage())
}

export function writeNewVideo(dir: string) {
  mkdirSync(dir)
  writeFileSync(join(dir, WEB_ENTRY), newVideoPage(), { flag: 'wx' })
}
