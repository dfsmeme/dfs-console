import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { shrinkWithFfmpeg } from './media.ts'
import { cleanTempDirs, tempDir } from './testing.ts'

afterEach(cleanTempDirs)

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

describe.runIf(hasFfmpeg)('用真的 ffmpeg 缩图', () => {
  it('读出宽高，按长边缩成 WebP，带透明的不丢', { timeout: 60_000 }, async () => {
    const dir = tempDir('sb-ff-')
    const src = path.join(dir, 'wide.png')
    spawnSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=red@0.5:s=3000x1500,format=rgba',
      '-frames:v',
      '1',
      src,
    ])
    expect(await shrinkWithFfmpeg.size(src)).toEqual({ width: 3000, height: 1500 })
    const out = path.join(dir, 'out.webp')
    expect(await shrinkWithFfmpeg.shrink(src, 1920, out)).toBe(true)
    expect(existsSync(out)).toBe(true)
    expect(await shrinkWithFfmpeg.size(out)).toEqual({ width: 1920, height: 960 })
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', out])
    expect(probe.stdout.toString()).toContain('yuva')
  })
})
