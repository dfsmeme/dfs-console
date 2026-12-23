import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { findRenderBrowser } from '@dfs/plugin-server/render-browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseRenderSettings, resolutionChoices } from '../../shared/render-settings.ts'
import { ENGINE_DEFAULTS } from '../../shared/renders.ts'
import {
  declaredCliVersion,
  hyperframesCommand,
  hyperframesRoot,
  installedHyperframes,
  remoteToolchain,
} from './engine.ts'
import { hyperframesUpdate, loudnessPasses, parseLoudnorm, remotionEncoding } from './engine-args.ts'

let dir: string

function write(rel: string, text: string, mode?: number) {
  const file = path.join(dir, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  if (mode) chmodSync(file, mode)
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'dfs-render-engine-'))
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('running HyperFrames', () => {
  it('takes the version the project pins in its dependencies first, then the newest one its scripts use', () => {
    expect(
      declaredCliVersion({ devDependencies: { hyperframes: '0.10.6' }, scripts: { a: 'npx hyperframes@0.9.0' } }),
    ).toBe('0.10.6')
    expect(
      declaredCliVersion({ scripts: { a: 'npx --yes hyperframes@0.10.4 render', b: 'npx hyperframes@0.10.10 check' } }),
    ).toBe('0.10.10')
    expect(declaredCliVersion({ dependencies: { '@hyperframes/core': '0.10.6' } })).toBeNull()
  })

  it('prefers the copy installed in the project, then npx with the pinned version, and says what to do otherwise', () => {
    write('bin/npx', '#!/bin/sh\n', 0o755)
    const env = { PATH: path.join(dir, 'bin') }
    expect(hyperframesCommand(path.join(dir, 'p'), env)).toMatchObject({
      ok: false,
      message: expect.stringContaining('npm i -D hyperframes'),
    })
    write('p/package.json', JSON.stringify({ scripts: { render: 'npx --yes hyperframes@0.10.4 render' } }))
    expect(hyperframesCommand(path.join(dir, 'p'), env)).toEqual({
      ok: true,
      command: [path.join(dir, 'bin', 'npx'), '--yes', 'hyperframes@0.10.4'],
      label: 'npx hyperframes@0.10.4（项目写的版本）',
      downloads: true,
    })
    expect(hyperframesCommand(path.join(dir, 'p'), { PATH: '' })).toMatchObject({
      ok: false,
      message: expect.stringContaining('未找到 npx'),
    })
    write('p/node_modules/.bin/hyperframes', '#!/bin/sh\n', 0o755)
    write('p/node_modules/hyperframes/package.json', '{"version":"0.10.6"}')
    expect(hyperframesCommand(path.join(dir, 'p'), env)).toMatchObject({
      ok: true,
      command: [path.join(dir, 'p', 'node_modules', '.bin', 'hyperframes')],
      downloads: false,
    })
  })

  it('远程出片只认已经装好的、版本和本机出片一样的那份：工程里的、npx 用过的同一版本、全局里版本一样的；没有就拒绝，不下载', () => {
    write('bin/npx', '#!/bin/sh\n', 0o755)
    write('p/package.json', JSON.stringify({ scripts: { render: 'npx --yes hyperframes@0.10.6 render' } }))
    const env = { PATH: path.join(dir, 'bin'), npm_config_cache: path.join(dir, 'cache'), HOME: path.join(dir, 'home') }
    expect(installedHyperframes(path.join(dir, 'p'), '剪辑电脑', env, 'linux')).toEqual({
      ok: false,
      message:
        '远程出片不联网，剪辑电脑 上缺少 hyperframes@0.10.6：先在 剪辑电脑 上本地出片一次，或安装 hyperframes 0.10.6',
    })
    write(
      'g/lib/node_modules/hyperframes/package.json',
      JSON.stringify({ name: 'hyperframes', version: '0.10.4', bin: 'cli.mjs' }),
    )
    write('g/lib/node_modules/hyperframes/cli.mjs', '', 0o755)
    mkdirSync(path.join(dir, 'gbin'))
    symlinkSync(path.join(dir, 'g/lib/node_modules/hyperframes/cli.mjs'), path.join(dir, 'gbin', 'hyperframes'))
    const withGlobal = { ...env, PATH: `${path.join(dir, 'gbin')}:${path.join(dir, 'bin')}` }
    expect(installedHyperframes(path.join(dir, 'p'), '剪辑电脑', withGlobal, 'linux')).toMatchObject({
      ok: false,
      message: expect.stringContaining('剪辑电脑 上已安装 0.10.4'),
    })
    write('cache/_npx/x1/node_modules/hyperframes/package.json', JSON.stringify({ version: '0.10.4', bin: 'a.mjs' }))
    write('cache/_npx/x1/node_modules/hyperframes/a.mjs', '')
    write(
      'cache/_npx/x2/node_modules/hyperframes/package.json',
      JSON.stringify({ version: '0.10.6', bin: { hyperframes: 'b.mjs' } }),
    )
    write('cache/_npx/x2/node_modules/hyperframes/b.mjs', '')
    expect(installedHyperframes(path.join(dir, 'p'), '剪辑电脑', withGlobal, 'linux')).toMatchObject({
      ok: true,
      bin: path.join(dir, 'cache/_npx/x2/node_modules/hyperframes/b.mjs'),
      version: '0.10.6',
    })
    write('p/node_modules/.bin/hyperframes', '', 0o755)
    write('p/node_modules/hyperframes/package.json', JSON.stringify({ version: '0.10.7', bin: 'local.mjs' }))
    write('p/node_modules/hyperframes/local.mjs', '')
    expect(installedHyperframes(path.join(dir, 'p'), '剪辑电脑', withGlobal, 'linux')).toMatchObject({
      ok: true,
      bin: path.join(dir, 'p/node_modules/hyperframes/local.mjs'),
      version: '0.10.7',
    })
  })

  it('远程出片的工具链：Node、hyperframes 锁定的那版 Chrome、FFmpeg 都用本机现成的，路径写进出片记录，环境里关掉更新检查和上报', () => {
    write('p/package.json', JSON.stringify({ scripts: { render: 'npx --yes hyperframes@0.10.6 render' } }))
    write('cache/_npx/x2/node_modules/hyperframes/package.json', JSON.stringify({ version: '0.10.6', bin: 'b.mjs' }))
    write('cache/_npx/x2/node_modules/hyperframes/b.mjs', '')
    write('cache/_npx/x2/node_modules/hyperframes/dist/chunk-a.js', 'var CHROME_VERSION = "158.0.8127.88";')
    const env = {
      PATH: path.join(dir, 'tools'),
      npm_config_cache: path.join(dir, 'cache'),
      HOME: path.join(dir, 'home'),
    }
    const browsers: (string | null)[] = []
    const find = (_env: NodeJS.ProcessEnv, _platform: NodeJS.Platform, pinned: string | null) => {
      browsers.push(pinned)
      return pinned ? path.join(dir, 'chrome') : null
    }
    expect(remoteToolchain(path.join(dir, 'p'), '剪辑电脑', env, 'linux', find)).toMatchObject({
      ok: false,
      message: expect.stringContaining('剪辑电脑 的 PATH 中未找到 Node.js'),
    })
    write('tools/node', '', 0o755)
    expect(remoteToolchain(path.join(dir, 'p'), '剪辑电脑', env, 'linux', () => null)).toMatchObject({
      ok: false,
      message: expect.stringContaining(
        '缺少 hyperframes 所需的 Chrome 158.0.8127.88：先在 剪辑电脑 上本地出片一次，或安装 Chrome',
      ),
    })
    expect(remoteToolchain(path.join(dir, 'p'), '剪辑电脑', env, 'linux', find)).toMatchObject({
      ok: false,
      message: expect.stringContaining('剪辑电脑 上未找到 FFmpeg'),
    })
    write('tools/ffmpeg', '', 0o755)
    write('tools/ffprobe', '', 0o755)
    const ready = remoteToolchain(path.join(dir, 'p'), '剪辑电脑', env, 'linux', find)
    expect(ready).toMatchObject({
      ok: true,
      command: [path.join(dir, 'tools/node'), path.join(dir, 'cache/_npx/x2/node_modules/hyperframes/b.mjs')],
      env: {
        HYPERFRAMES_BROWSER_PATH: path.join(dir, 'chrome'),
        HYPERFRAMES_FFMPEG_PATH: path.join(dir, 'tools/ffmpeg'),
        HYPERFRAMES_FFPROBE_PATH: path.join(dir, 'tools/ffprobe'),
        HYPERFRAMES_NO_UPDATE_CHECK: '1',
        HYPERFRAMES_NO_TELEMETRY: '1',
        npm_config_offline: 'true',
      },
    })
    expect(browsers.at(-1)).toBe('158.0.8127.88')
    const notes = (ready as { notes: string }).notes
    for (const part of [
      '0.10.6',
      'b.mjs',
      path.join(dir, 'tools/node'),
      '158.0.8127.88',
      path.join(dir, 'chrome'),
      path.join(dir, 'tools/ffmpeg'),
    ])
      expect(notes).toContain(part)
  })

  it('远程出片找本机的 Chrome：环境变量、HyperFrames 缓存里锁定的那版、系统的，都没有就回空', () => {
    const env = { PATH: path.join(dir, 'nothing'), HOME: path.join(dir, 'home') }
    expect(findRenderBrowser(env, 'freebsd' as NodeJS.Platform)).toBeNull()
    const shell = (version: string) =>
      `home/.cache/hyperframes/chrome/chrome-headless-shell/linux-${version}/chrome-headless-shell-linux64/chrome-headless-shell`
    write(shell('1.0'), '', 0o755)
    expect(findRenderBrowser(env, 'linux')).toBe(path.join(dir, shell('1.0')))
    expect(findRenderBrowser(env, 'freebsd' as NodeJS.Platform, '2.0')).toBeNull()
    write(shell('2.0'), '', 0o755)
    write(shell('3.0'), '', 0o755)
    expect(findRenderBrowser(env, 'linux', '2.0')).toBe(path.join(dir, shell('2.0')))
    write('chrome', '', 0o755)
    expect(findRenderBrowser({ ...env, HYPERFRAMES_BROWSER_PATH: path.join(dir, 'chrome') }, 'linux', '2.0')).toBe(
      path.join(dir, 'chrome'),
    )
  })

  it('reads the root composition’s size and frame rate from index.html', () => {
    write(
      'p/index.html',
      '<div id="root" data-composition-id="main" data-width="1080" data-height="1920" data-fps="30" data-duration="21.7333">',
    )
    expect(hyperframesRoot(path.join(dir, 'p'))).toEqual({
      id: 'index.html',
      width: 1080,
      height: 1920,
      fps: 30,
      durationInFrames: 652,
    })
    write('p/index.html', '<div></div>')
    expect(hyperframesRoot(path.join(dir, 'p'))).toBeNull()
  })

  it('maps its machine progress lines to the stages', () => {
    const line = (body: object) => `@hf-progress ${JSON.stringify(body)}`
    expect(hyperframesUpdate(line({ code: 'compile', pct: 5 }), false)).toEqual({ stage: 'prepare' })
    expect(hyperframesUpdate(line({ code: 'process_audio', pct: 20 }), false)).toEqual({ stage: 'prepare' })
    expect(hyperframesUpdate(line({ code: 'capture', done: 120, total: 652, pct: 40 }), false)).toEqual({
      stage: 'video',
      frames: 120,
      total: 652,
    })
    expect(hyperframesUpdate(line({ code: 'encode', done: 10, total: 652 }), true)).toEqual({ stage: 'video' })
    expect(hyperframesUpdate(line({ code: 'assemble', done: 1, total: 21 }), true)).toEqual({ stage: 'audio' })
    expect(hyperframesUpdate(line({ code: 'process_audio' }), true)).toEqual({ stage: 'audio' })
    expect(hyperframesUpdate('  ████░░  40%  Streaming frame 1/2', true)).toBeNull()
    expect(hyperframesUpdate('@hf-progress {broken', true)).toBeNull()
  })
})

describe('render settings', () => {
  it('offers the resolutions each engine can render for the composition', () => {
    const portrait = { width: 1080, height: 1920 }
    expect(
      resolutionChoices('remotion', portrait).map((choice) => [choice.value, choice.width, choice.height]),
    ).toEqual([
      [720, 720, 1280],
      [1440, 1440, 2560],
      [2160, 2160, 3840],
    ])
    expect(resolutionChoices('hyperframes', portrait)).toEqual([
      { value: 2160, width: 2160, height: 3840, preset: 'portrait-4k' },
    ])
    expect(resolutionChoices('hyperframes', { width: 3840, height: 2160 }).map((choice) => choice.preset)).toEqual([
      'landscape',
      'landscape-1440p',
    ])
    expect(resolutionChoices('hyperframes', { width: 1000, height: 1000 })).toEqual([])
  })

  it('checks the settings and keeps what was not given', () => {
    const base = { resolution: 1080, fps: 30, quality: 'high' as const, loudness: -14 }
    expect(parseRenderSettings(undefined, base)).toEqual(base)
    expect(parseRenderSettings({ loudness: null, quality: null }, base)).toEqual({
      ...base,
      loudness: null,
      quality: null,
    })
    expect(parseRenderSettings({ loudness: -16.04 }, ENGINE_DEFAULTS)).toEqual({ ...ENGINE_DEFAULTS, loudness: -16 })
    expect(parseRenderSettings({ fps: 29.97 }, base)).toContain('帧率')
    expect(parseRenderSettings({ resolution: 1000 }, base)).toContain('分辨率')
    expect(parseRenderSettings({ quality: 'best' }, base)).toContain('画质')
    expect(parseRenderSettings({ loudness: 0 }, base)).toContain('响度')
  })

  it('gives Remotion the same CRF and preset as the HyperFrames quality of that name', () => {
    expect(remotionEncoding(ENGINE_DEFAULTS)).toEqual({})
    expect(remotionEncoding({ ...ENGINE_DEFAULTS, quality: 'draft' })).toEqual({ crf: 28, x264Preset: 'ultrafast' })
    expect(remotionEncoding({ ...ENGINE_DEFAULTS, quality: 'high' })).toEqual({ crf: 15, x264Preset: 'fast' })
  })
})

describe('loudness', () => {
  it('measures first, then normalizes with what it measured, copying the video', () => {
    const stderr = `[Parsed_loudnorm_0 @ 0x1]
{
	"input_i" : "-21.54",
	"input_tp" : "-1.92",
	"input_lra" : "2.80",
	"input_thresh" : "-31.67",
	"output_i" : "-14.4",
	"target_offset" : "0.12"
}`
    const measured = parseLoudnorm(stderr)
    expect(measured).toMatchObject({ input_i: '-21.54', target_offset: '0.12' })
    expect(parseLoudnorm('no json')).toBeNull()
    expect(loudnessPasses('in.mp4', 'out.mp4', -14).join(' ')).toContain(
      'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json',
    )
    const second = loudnessPasses('in.mp4', 'out.mp4', -14, measured ?? undefined).join(' ')
    expect(second).toContain('measured_I=-21.54')
    expect(second).toContain('linear=true')
    expect(second).toContain('-c:v copy')
    expect(second.endsWith('out.mp4')).toBe(true)
  })
})
