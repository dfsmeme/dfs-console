import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseRenderSettings, resolutionChoices } from '../../shared/render-settings.ts'
import { ENGINE_DEFAULTS } from '../../shared/renders.ts'
import { declaredCliVersion, hyperframesCommand, hyperframesRoot } from './engine.ts'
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
