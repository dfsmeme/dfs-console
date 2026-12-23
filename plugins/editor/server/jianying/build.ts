import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { copyOf, type EditScene, editScene, listSeparator, WEB_ENTRY } from '@dfs/contracts'
import { isNewVideoPage } from '@dfs/plugin-server/new-video'
import type { JianyingStep } from '../../shared/jianying.ts'
import { jianyingCopy } from '../copy/jianying.ts'
import type { EditSnapshot } from '../edit/service.ts'
import { loadEdit } from '../edit/store.ts'
import { type MediaProber, probeMedia } from '../media-info.ts'
import { statPublicFile } from '../static.ts'
import { WebFilm } from '../web/film.ts'
import {
  DRAFT_CONTENT,
  DRAFT_COVER,
  DRAFT_MATERIALS,
  DRAFT_META,
  type Draft,
  type DraftFile,
  draftContent,
  draftMeta,
  type MediaPiece,
  type TextPiece,
} from './draft.ts'
import { conversion, placeFile, runFfmpeg, safeName, type Use } from './files.ts'
import { centerOf, type Frame, pictureIn, textSize, tracksOf } from './place.ts'

const say = () => copyOf(jianyingCopy)
const PAGES = 3
const BASE_ENCODING = { crf: 14, x264Preset: 'veryfast' }
const SLACK = 0.05
const MOTION_EXT = '.mov'
const WHOLE_IMAGE = /\.(?:svg|gif|apng)$/i

type Layer = EditScene[number]
type Seen = Exclude<Layer, { kind: 'audio' }>

export class JianyingProblem extends Error {}

export interface BuildOptions {
  edit: EditSnapshot
  name: string
  stage: string
  folder: { root: string; path: string }
  tempDir: string
  signal: AbortSignal
  now: number
  probe?: MediaProber
  onProgress(step: JianyingStep, done: number, total: number): void
}

const nameOf = (layer: Layer) => layer.name || layer.id
const tenth = (seconds: number) => Math.round(seconds * 10) / 10

export async function buildDraft(options: BuildOptions): Promise<string[]> {
  const { edit, stage, signal, onProgress } = options
  const { engineDir } = edit.place
  const scene = editScene(edit.doc, edit.video).filter((layer) => layer.start < edit.video.duration)
  if (!scene.length) throw new JianyingProblem(say().noLayers)
  const materials = path.join(stage, DRAFT_MATERIALS)
  await mkdir(materials, { recursive: true })
  onProgress('prepare', 0, 1)
  const film = await WebFilm.open({ engineDir, tempDir: options.tempDir, pages: PAGES, signal })
  try {
    const now = await loadEdit(engineDir)
    if (!now.ok || now.revision !== edit.revision) throw new JianyingProblem(say().changed)
    return await new Builder(options, film, scene, materials).run()
  } finally {
    await film.close()
  }
}

class Builder {
  readonly #options: BuildOptions
  readonly #film: WebFilm
  readonly #scene: EditScene
  readonly #materials: string
  readonly #canvas: Frame
  readonly #files = new Map<string, Promise<DraftFile>>()
  readonly #notes: string[] = []
  #numbered = 0

  constructor(options: BuildOptions, film: WebFilm, scene: EditScene, materials: string) {
    this.#options = options
    this.#film = film
    this.#scene = scene
    this.#materials = materials
    this.#canvas = { width: film.video.width, height: film.video.height }
  }

  async run() {
    const { onProgress, signal } = this.#options
    const film = this.#film
    const sounds = await film.sounds()
    const layers = new Map<string, MediaPiece | TextPiece>()
    const whole = this.#scene.filter((layer) => layer.kind === 'motion' || this.#isWhole(layer))
    const plain = this.#scene.filter((layer) => !whole.includes(layer))
    let done = 0
    for (const layer of plain) {
      signal.throwIfAborted()
      onProgress('files', done++, plain.length)
      const piece =
        layer.kind === 'motion' ? null : layer.kind === 'text' ? await this.#text(layer) : await this.#media(layer)
      if (piece) layers.set(layer.id, piece)
    }
    const frames = whole.map((layer) => this.#frames(layer))
    const total = frames.reduce((sum, { from, to }) => sum + to - from, 0)
    let shot = 0
    for (const [index, layer] of whole.entries()) {
      signal.throwIfAborted()
      const { from, to } = frames[index] as { from: number; to: number }
      if (to <= from) continue
      const before = shot
      layers.set(
        layer.id,
        await this.#drawn(layer as Seen, from, to, (count) => onProgress('motion', before + count, total)),
      )
      shot += to - from
    }
    const base = await this.#base()
    onProgress('save', 0, 1)
    const own: MediaPiece[] = []
    for (const sound of sounds) {
      if (sound.layer) continue
      const label = sound.label || path.basename(sound.src)
      const piece = await this.#sound(label, sound.file, {
        start: sound.start,
        duration: sound.duration,
        from: sound.from,
        speed: sound.rate ?? 1,
        volume: sound.volume,
        fadeIn: sound.fadeIn ?? 0,
        fadeOut: sound.fadeOut ?? 0,
      })
      if (piece) own.push(piece)
    }
    await this.#cover()
    this.#remark(whole)
    const pieces = [base, ...this.#scene.flatMap((layer) => layers.get(layer.id) ?? []), ...own]
    await this.#write(pieces)
    return this.#notes
  }

  #isWhole(layer: Layer) {
    return layer.kind === 'image' && WHOLE_IMAGE.test(layer.src)
  }

  #remark(whole: readonly Layer[]) {
    const names = (kind: Layer['kind']) =>
      whole
        .filter((layer) => layer.kind === kind)
        .map(nameOf)
        .join(listSeparator())
    const [motions, images] = [names('motion'), names('image')]
    if (motions) this.#notes.push(say().motionWhole(motions))
    if (images) this.#notes.push(say().pictureWhole(images))
    if (this.#scene.some((layer) => layer.kind === 'text')) this.#notes.push(say().font)
  }

  #frames(layer: Pick<Layer, 'start' | 'duration'>) {
    const { fps } = this.#film.video
    const at = (seconds: number) => Math.min(this.#film.frames, Math.ceil(seconds * fps - 0.01))
    return { from: at(layer.start), to: at(layer.start + layer.duration) }
  }

  #clip(layer: Pick<Layer, 'start' | 'duration'>) {
    return Math.min(layer.duration, this.#film.duration - layer.start)
  }

  #middle(layer: Pick<Layer, 'start' | 'duration'>) {
    const { from, to } = this.#frames(layer)
    return Math.min(this.#film.frames - 1, Math.max(from, Math.floor((from + to) / 2)))
  }

  #newFile(name: string, ext: string) {
    this.#numbered += 1
    return `${String(this.#numbered).padStart(2, '0')}-${safeName(name)}${ext}`
  }

  #file(label: string, file: string | null, use: Use) {
    const key = `${use}|${file}`
    const known = this.#files.get(key)
    if (known) return known
    const made = this.#makeFile(label, file, use)
    this.#files.set(key, made)
    return made
  }

  async #makeFile(label: string, file: string | null, use: Use): Promise<DraftFile> {
    if (!file) throw new JianyingProblem(say().fileGone(label))
    const { signal, probe = probeMedia } = this.#options
    const found = await probe(file)
    if (use === 'video' ? !found.hasVideo : use === 'audio' && !found.hasAudio)
      throw new JianyingProblem(say().unreadable(label))
    const convert = conversion(file, use, found.hasVideo)
    const stem = path.basename(file, path.extname(file))
    const name = this.#newFile(stem, convert?.ext ?? path.extname(file).toLowerCase())
    const target = path.join(this.#materials, name)
    if (convert)
      await runFfmpeg(file, convert.args, target, signal).catch((error) => {
        signal.throwIfAborted()
        throw new JianyingProblem(say().convertFailed(label, (error as Error).message))
      })
    else await placeFile(file, target)
    const media = convert && use !== 'photo' ? await probe(target) : found
    if (use !== 'photo' && !media.duration) throw new JianyingProblem(say().unreadable(label))
    return {
      kind: use,
      file: `${DRAFT_MATERIALS}/${name}`,
      name: path.basename(file),
      seconds: use === 'photo' ? null : media.duration,
      width: media.width ?? 0,
      height: media.height ?? 0,
    }
  }

  #within(label: string, file: DraftFile, wanted: { duration: number; from: number; speed: number }) {
    if (file.seconds === null) return wanted.duration
    const left = (file.seconds - wanted.from) / wanted.speed
    if (left <= 0.01) {
      this.#notes.push(say().ended(label))
      return null
    }
    if (left < wanted.duration - SLACK) this.#notes.push(say().shorter(label, tenth(wanted.duration - left)))
    return Math.min(wanted.duration, left)
  }

  async #sound(
    label: string,
    source: string | null,
    play: Pick<MediaPiece, 'start' | 'duration' | 'from' | 'speed' | 'volume' | 'fadeIn' | 'fadeOut'>,
  ): Promise<MediaPiece | null> {
    const file = await this.#file(label, source, 'audio')
    const duration = this.#within(label, file, play)
    return duration === null ? null : { ...play, kind: 'media', file, duration, picture: null }
  }

  async #media(layer: Extract<Layer, { kind: 'video' | 'image' | 'audio' }>): Promise<MediaPiece | null> {
    const found = await statPublicFile(this.#options.edit.place.engineDir, encodeURI(layer.src))
    const source = found.ok ? found.source.file : null
    const label = nameOf(layer)
    const play = {
      start: layer.start,
      duration: this.#clip(layer),
      from: 'from' in layer ? layer.from : 0,
      speed: 'speed' in layer ? layer.speed : 1,
      volume: 'volume' in layer ? layer.volume : 0,
      fadeIn: layer.fadeIn,
      fadeOut: layer.fadeOut,
    }
    if (layer.kind === 'audio') return this.#sound(label, source, play)
    const file = await this.#file(label, source, layer.kind === 'image' ? 'photo' : 'video')
    const size = await this.#film.naturalSize(layer.src, layer.kind)
    if (!size) throw new JianyingProblem(say().unreadable(label))
    Object.assign(file, size)
    const duration = this.#within(label, file, play)
    if (duration === null) return null
    const picture = { opacity: layer.opacity, ...pictureIn(size, layer.box, layer.fit, this.#canvas, layer.crop) }
    return { ...play, kind: 'media', file, duration, picture }
  }

  async #text(layer: Extract<Layer, { kind: 'text' }>): Promise<TextPiece> {
    const film = this.#film
    await film.show([layer.id])
    await film.pose(this.#middle(layer))
    const box = (await film.textBox(layer.id)) ?? layer.box
    return {
      kind: 'text',
      start: layer.start,
      duration: this.#clip(layer),
      fadeIn: layer.fadeIn,
      fadeOut: layer.fadeOut,
      text: layer.text,
      size: textSize(layer.size, this.#canvas),
      color: layer.color,
      bold: layer.bold,
      align: layer.align === 'left' ? 0 : layer.align === 'center' ? 1 : 2,
      outline: layer.outline,
      background: layer.background,
      opacity: layer.opacity,
      lineWidth: Math.min(1, Math.round((layer.box.width / this.#canvas.width) * 1000) / 1000),
      ...centerOf(box, this.#canvas),
    }
  }

  #fullFrame(file: DraftFile, start: number, duration: number): MediaPiece {
    return {
      kind: 'media',
      file,
      start,
      duration,
      from: 0,
      speed: 1,
      volume: 0,
      fadeIn: 0,
      fadeOut: 0,
      picture: { opacity: 1, scale: 1, x: 0, y: 0, crop: null },
    }
  }

  #drawnFile(kind: 'video' | 'photo', name: string, label: string, seconds: number | null): DraftFile {
    return { kind, file: `${DRAFT_MATERIALS}/${name}`, name: label, seconds, ...this.#canvas }
  }

  async #drawn(layer: Seen, from: number, to: number, onFrame: (count: number) => void): Promise<MediaPiece> {
    const film = this.#film
    const label = nameOf(layer)
    const { fps } = film.video
    await film.show([layer.id], { plain: true })
    const still = layer.kind === 'image'
    const name = this.#newFile(label, still ? '.png' : MOTION_EXT)
    const output = path.join(this.#materials, name)
    if (still) await writeFile(output, await film.shoot(this.#middle(layer)))
    else await film.record({ output, encoding: BASE_ENCODING, from, to, alpha: true, onFrame })
    onFrame(to - from)
    const [start, duration] = [from / fps, (to - from) / fps]
    const file = this.#drawnFile(still ? 'photo' : 'video', name, label, still ? null : duration)
    const piece = this.#fullFrame(file, start, duration)
    const { opacity, fadeIn, fadeOut } = layer
    return { ...piece, fadeIn, fadeOut, picture: piece.picture && { ...piece.picture, opacity } }
  }

  async #base(): Promise<MediaPiece> {
    const film = this.#film
    const { onProgress, edit } = this.#options
    await film.show([], { page: true })
    const page = await readFile(path.join(edit.place.engineDir, WEB_ENTRY), 'utf8')
    const label = say().base
    if (!isNewVideoPage(page)) {
      const name = this.#newFile(label, '.mp4')
      const output = path.join(this.#materials, name)
      let first: Buffer | null = null
      let moves = false
      await film.record({
        output,
        encoding: BASE_ENCODING,
        onPng: (png) => {
          first ??= png
          if (!moves) moves = !png.equals(first)
        },
        onFrame: (done, total) => onProgress('page', done, total),
      })
      if (moves) {
        this.#notes.push(say().baseWhole)
        return this.#fullFrame(this.#drawnFile('video', name, label, film.duration), 0, film.duration)
      }
      await rm(output, { force: true })
    }
    const name = this.#newFile(label, '.png')
    await writeFile(path.join(this.#materials, name), await film.shoot(0))
    return this.#fullFrame(this.#drawnFile('photo', name, label, null), 0, film.duration)
  }

  async #cover() {
    const film = this.#film
    const { stage, tempDir, signal } = this.#options
    await film.show(null)
    const png = path.join(tempDir, 'cover.png')
    await writeFile(png, await film.shoot(Math.floor(film.frames / 3)))
    await runFfmpeg(png, ['-vf', 'scale=-2:480', '-q:v', '3'], path.join(stage, DRAFT_COVER), signal)
  }

  async #write(pieces: readonly (MediaPiece | TextPiece)[]) {
    const { name, folder, stage, now } = this.#options
    const { width, height, fps } = this.#film.video
    const { video, audio, text } = say()
    const draft: Draft = {
      name,
      width,
      height,
      fps,
      duration: this.#film.duration,
      tracks: tracksOf(pieces, { video, audio, text }),
    }
    const json = JSON.stringify(draftContent(draft, (file) => `${folder.path}/${file}`))
    await writeFile(path.join(stage, DRAFT_CONTENT), json)
    const meta = draftMeta(draft, { root: folder.root, folder: folder.path }, now)
    await writeFile(path.join(stage, DRAFT_META), JSON.stringify(meta))
  }
}
