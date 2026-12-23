import { copyOf } from '@dfs/contracts'
import { webCopy } from '../copy/web.ts'
import { WEB_LAYERS } from './layers.ts'

export const FILM_WAIT_MS = 10_000
export const FRAME_WAIT_MS = 20_000
const SLOT = '{}'

function phrases() {
  const copy = copyOf(webCopy)
  return {
    noFilm: copy.noFilm,
    badMedia: copy.badMedia(SLOT),
    mediaFailed: copy.mediaFailed(SLOT),
    imageFailed: copy.imageFailed(SLOT),
    layerFailed: copy.layerFailed(SLOT),
    noRender: copy.noRender(SLOT),
    frameSlow: copy.frameSlow(String(FRAME_WAIT_MS / 1000)),
  }
}

export function webDriverScript() {
  return `(() => {
  const SAY = ${JSON.stringify(phrases())}
  const say = (name, value) => SAY[name].replace('${SLOT}', () => value)
${WEB_LAYERS}${WEB_DRIVER}})()
`
}

const WEB_DRIVER = String.raw`
  const spec = JSON.parse(document.currentScript.dataset.video)
  const { fps } = spec
  const scene = JSON.parse(document.currentScript.dataset.edit ?? '[]')
  const total = Math.max(1, Math.round(spec.duration * fps))
  const length = total / fps
  const VIDEO_FILE = /\.(?:mp4|mov|m4v|webm|mkv|avi)(?:[?#]|$)/i
  const SOUND_DRIFT = 0.12
  const VIDEO_DRIFT = 0.12
  const post = (detail) => parent.postMessage({ source: 'dfs-video', ...detail }, '*')
  const after = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const painted = () => new Promise((resolve) => requestAnimationFrame(() => resolve()))
  const once = (target, names) => new Promise((resolve) => {
    const done = () => {
      for (const name of names) target.removeEventListener(name, done)
      resolve()
    }
    for (const name of names) target.addEventListener(name, done)
  })
  const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')
  const seeking = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'seeking')
  const nativePlay = HTMLMediaElement.prototype.play
  const nativePause = HTMLMediaElement.prototype.pause
  const asked = new WeakMap()
  const steered = new Map()
  const touched = new Set()
  let playing = false
  let rate = 1
  let muted = false
  let range = { start: null, end: null, loop: false }
  let frame = 0
  let round = 0
  let clock = { at: 0, now: 0 }
  let sounds = []
  let ready = false
  let assets = false
  let shooting = false

  const steer = (video, target) => {
    const known = steered.get(video)
    const film = frame / fps
    const speed = known && film > known.film ? (target - known.target) / (film - known.film) : known?.speed ?? 1
    steered.set(video, { target, film, speed, round })
    asked.set(video, target)
    video.muted = true
    const drift = time.get.call(video) - target
    if (Math.abs(drift) > VIDEO_DRIFT || !(speed > 0)) time.set.call(video, target)
    if (!(speed > 0)) nativePause.call(video)
    else {
      video.playbackRate = Math.min(16, Math.max(0.0625, speed * rate * (1 - Math.max(-0.1, Math.min(0.1, drift)))))
      if (video.paused) nativePlay.call(video).catch(() => {})
    }
    queueMicrotask(() => video.dispatchEvent(new Event('seeked')))
  }
  Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
    ...time,
    get() {
      return this instanceof HTMLVideoElement && asked.has(this) ? asked.get(this) : time.get.call(this)
    },
    set(value) {
      const target = Number(value)
      if (!(this instanceof HTMLVideoElement) || !Number.isFinite(target)) return time.set.call(this, value)
      if (!touched.has(this)) this.addEventListener('emptied', () => asked.delete(this))
      touched.add(this)
      if (playing && this.readyState >= 1) return steer(this, target)
      asked.set(this, target)
      time.set.call(this, target + 0.0005)
    },
  })
  Object.defineProperty(HTMLMediaElement.prototype, 'seeking', {
    ...seeking,
    get() {
      return !steered.has(this) && seeking.get.call(this)
    },
  })
  const releaseVideos = (all) => {
    for (const [video, state] of steered) {
      if (!all && state.round >= round - 2) continue
      nativePause.call(video)
      steered.delete(video)
    }
  }

  const inUse = (video) => video.networkState !== HTMLMediaElement.NETWORK_EMPTY && Boolean(video.src || video.currentSrc)
  const videosInUse = () => [...new Set([...touched, ...document.querySelectorAll('video')])].filter(inUse)
  const videoReady = async (video) => {
    if (video.preload === 'none' && !touched.has(video)) return
    while (inUse(video) && !video.error && (seeking.get.call(video) || video.readyState < 2)) {
      await Promise.race([once(video, ['seeked', 'loadeddata', 'canplay', 'error']), after(100)])
    }
    if (video.error) throw new Error(say('mediaFailed', video.getAttribute('src') ?? video.currentSrc))
  }
  const imageReady = async (image) => {
    if (!image.getAttribute('src') && !image.currentSrc) return
    if (image.loading === 'lazy' && !image.complete) return
    if (!image.complete) await once(image, ['load', 'error'])
    if (!image.naturalWidth) throw new Error(say('imageFailed', image.getAttribute('src') ?? image.currentSrc))
    await image.decode().catch(() => {})
  }
  const settle = async () => {
    for (const video of videosInUse()) if (!video.paused) nativePause.call(video)
    const work = Promise.all([
      ...videosInUse().map(videoReady),
      ...[...document.images].map(imageReady),
      document.fonts.status === 'loading' ? document.fonts.ready : null,
    ])
    await Promise.race([work, after(${FRAME_WAIT_MS}).then(() => { throw new Error(say('frameSlow', '')) })])
    await painted()
    await painted()
  }

  const layers = createLayers(scene, { fps, report: (error) => reportError(error), say })
  const film = () => window.dfsVideo
  const draw = (index) => {
    round += 1
    frame = index
    const base = film().seek(index / fps)
    const over = layers.draw(index / fps, shooting)
    return over ? Promise.all([base, over]) : base
  }
  let wanted = null
  let drawing = null
  const paint = (index) => {
    frame = index
    wanted = index
    drawing ??= (async () => {
      let failure = null
      while (wanted !== null) {
        const next = wanted
        wanted = null
        failure = null
        try {
          await draw(next)
        } catch (error) {
          failure = { error }
        }
      }
      drawing = null
      if (failure) throw failure.error
    })()
    return drawing
  }
  const show = (index) => paint(index).then(noteAssets, reportError)

  const wantOf = (sound, at) => (at >= sound.start && at < sound.start + sound.duration ? sound.from + (at - sound.start) * sound.rate : null)
  const loudOf = (sound, at) => {
    const left = sound.start + sound.duration - at
    const fade = Math.min(sound.fadeIn > 0 ? (at - sound.start) / sound.fadeIn : 1, sound.fadeOut > 0 ? left / sound.fadeOut : 1)
    return Math.min(1, sound.volume * Math.max(0, Math.min(1, fade)))
  }
  const playSound = (sound) => {
    if (sound.starting) return
    sound.starting = true
    nativePlay.call(sound.element).catch((error) => {
      if (error?.name === 'NotAllowedError') {
        pause()
        post({ type: 'playbackerror' })
      }
    }).finally(() => { sound.starting = false })
  }
  const syncSounds = (at) => {
    for (const sound of sounds) {
      const { element } = sound
      const want = wantOf(sound, at)
      const over = want === null || (Number.isFinite(element.duration) && want >= element.duration)
      if (over || !playing) {
        if (!element.paused) nativePause.call(element)
        const cue = playing ? (at < sound.start ? sound.from : null) : want
        if (!over || cue !== null) {
          if (cue !== null && element.readyState >= 1 && Math.abs(element.currentTime - cue) > 0.02) element.currentTime = cue
        }
        continue
      }
      element.muted = muted
      element.volume = loudOf(sound, at)
      element.playbackRate = Math.min(16, rate * sound.rate)
      if (element.readyState >= 1 && Math.abs(element.currentTime - want) > SOUND_DRIFT * Math.max(1, rate * sound.rate)) element.currentTime = want
      if (element.paused) playSound(sound)
    }
  }

  const filmTime = () => clock.at + ((performance.now() - clock.now) / 1000) * rate
  const setClock = (at) => { clock = { at, now: performance.now() } }
  const endAt = () => (range.end === null ? length : Math.min(length, Math.max(1 / fps, range.end)))
  const startAt = () => (range.start === null ? 0 : Math.min(length, Math.max(0, range.start)))
  let busy = false
  const advance = () => {
    if (!playing) return
    let at = filmTime()
    if (at >= endAt() - 1e-6) {
      if (!range.loop) return finish()
      at = startAt()
      setClock(at)
    }
    const next = Math.min(total - 1, Math.floor(at * fps + 1e-6))
    if (next !== frame && !busy) {
      busy = true
      Promise.resolve().then(() => draw(next)).catch(reportError).finally(() => { busy = false })
      releaseVideos(false)
      post({ type: 'state', frame: next, isPlaying: true })
    }
    syncSounds(at)
  }
  const loop = () => {
    if (!playing) return
    advance()
    requestAnimationFrame(loop)
  }
  const stop = () => {
    playing = false
    releaseVideos(true)
  }
  const finish = () => {
    stop()
    const last = Math.min(total - 1, Math.max(0, Math.ceil(endAt() * fps - 1e-6) - 1))
    syncSounds(last / fps)
    void show(last)
    post({ type: 'ended' })
  }
  const pause = () => {
    if (!playing) return
    stop()
    syncSounds(frame / fps)
    void show(frame)
  }
  const play = () => {
    if (playing || !ready) return
    if (frame / fps >= endAt() - 1e-6 || frame >= total - 1) frame = Math.floor(startAt() * fps + 1e-6)
    setClock(frame / fps)
    playing = true
    syncSounds(frame / fps)
    requestAnimationFrame(loop)
  }
  const seek = (seconds, keepPlaying) => {
    const index = Math.min(total - 1, Math.max(0, Math.round(seconds * fps)))
    if (playing && !keepPlaying) stop()
    setClock(index / fps)
    syncSounds(index / fps)
    if (!playing) return show(index)
    void Promise.resolve().then(() => draw(index)).catch(reportError)
    post({ type: 'state', frame: index, isPlaying: true })
  }
  setInterval(() => { if (document.hidden) advance() }, 250)

  const soundReady = (sound) => {
    const at = frame / fps
    if (sound.element.error || at >= sound.start + sound.duration || at < sound.start - 1) return true
    return sound.element.readyState >= 3 || (Number.isFinite(sound.element.duration) && sound.from + (at - sound.start) * sound.rate >= sound.element.duration)
  }
  const noteAssets = () => {
    const now = ready && sounds.every(soundReady) &&
      videosInUse().every((video) => video.error || (!seeking.get.call(video) && video.readyState >= 2) || (video.preload === 'none' && !touched.has(video)))
    if (now === assets) return
    assets = now
    post({ type: 'assets', ready: now })
  }
  setInterval(() => { if (!playing) noteAssets() }, 200)

  const readMedia = () => {
    const list = film().media
    const read = []
    const given = [...Array.from(Array.isArray(list) ? list : []), ...layers.media()]
    given.forEach((item, index) => {
      const src = typeof item?.src === 'string' ? item.src : ''
      const start = Number(item?.start ?? 0)
      const from = Number(item?.from ?? 0)
      const span = item?.duration === undefined ? length - start : Number(item.duration)
      const kind = item?.kind === 'audio' || item?.kind === 'video' ? item.kind : VIDEO_FILE.test(src) ? 'video' : 'audio'
      const speed = Number(item?.rate ?? 1)
      const fadeIn = Math.max(0, Number(item?.fadeIn) || 0)
      const fadeOut = Math.max(0, Number(item?.fadeOut) || 0)
      const volume = Number(item?.volume ?? (kind === 'video' ? 0 : 1))
      if (!src || !(start >= 0) || !(from >= 0) || !Number.isFinite(span) || !(volume >= 0) || !(speed > 0)) {
        reportError(new Error(say('badMedia', String(index + 1))))
        return
      }
      const duration = Math.min(span, length - start)
      if (duration > 0) read.push({ src, start, from, duration, volume, kind, rate: speed, fadeIn, fadeOut, label: String(item?.label ?? ''), layer: item?.layer ?? null })
    })
    return read
  }
  const readMarks = () => Object.entries(film().marks ?? {})
    .filter(([, at]) => typeof at === 'number' && Number.isFinite(at))
    .slice(0, 2000)
    .map(([name, at]) => ({ name: String(name).slice(0, 200), time: at }))

  let announced = ''
  const announce = () => {
    const media = readMedia()
    const timeline = {
      type: 'timeline',
      fps: { numerator: fps, denominator: 1 },
      compositionWidth: spec.width,
      compositionHeight: spec.height,
      durationInFrames: total,
      clips: media.map((item) => ({
        id: null,
        label: item.label || item.src.split('/').at(-1),
        kind: item.kind,
        start: item.start,
        duration: item.duration,
        assetUrl: new URL(item.src, document.baseURI).href,
        tagName: item.kind,
        playbackStart: item.from,
        playbackRate: item.rate,
        muted: item.volume === 0,
      })),
      scenes: [],
    }
    const text = JSON.stringify([timeline, readMarks()])
    if (text === announced) return
    announced = text
    const spare = sounds
    sounds = shooting ? [] : media.filter((item) => item.volume > 0).map((item) => {
      const at = spare.findIndex((sound) => sound.src === item.src && sound.start === item.start)
      const known = at >= 0 ? at : spare.findIndex((sound) => sound.src === item.src)
      if (known >= 0) return { ...spare.splice(known, 1)[0], ...item }
      const element = new Audio()
      element.preload = 'auto'
      element.src = item.src
      element.addEventListener('error', () => reportError(new Error(say('mediaFailed', item.src))))
      return { ...item, element, starting: false }
    })
    for (const { element } of spare) {
      nativePause.call(element)
      element.removeAttribute('src')
    }
    post(timeline)
  }

  const prepare = async () => {
    if (document.readyState !== 'complete') await once(window, ['load'])
    await window.__dfsMedia
    const limit = performance.now() + ${FILM_WAIT_MS}
    while (typeof film()?.seek !== 'function') {
      if (performance.now() > limit) throw new Error(SAY.noFilm)
      await after(20)
    }
    announce()
    await Promise.all([film().ready, layers.ready()])
    await document.fonts.ready
    announce()
  }
  const prepared = prepare()
  window.__dfsFilm = {
    marks: readMarks,
    getTime: () => (drawing ? Number.NaN : frame / fps),
    open: async () => {
      shooting = true
      await prepared
      return { media: readMedia().map((item) => ({ ...item, url: new URL(item.src, document.baseURI).href })), marks: readMarks() }
    },
    only: (...given) => layers.only(...given),
    shoot: async (index) => {
      await paint(index)
      await settle()
    },
  }
  prepared.then(() => {
    if (shooting) return
    ready = true
    return show(frame).then(() => post({ type: 'ready' }))
  }, (error) => {
    if (shooting) return
    post({ type: 'failed', message: String(error?.message ?? error) })
  })
  addEventListener('message', (event) => {
    const data = event.data
    if (event.source !== parent || data?.source !== 'dfs-host' || data.type !== 'film') return
    if (data.action === 'play') play()
    else if (data.action === 'pause') pause()
    else if (data.action === 'seek') void seek(Number(data.time) || 0, data.keepPlaying === true)
    else if (data.action === 'edit') {
      layers.set(Array.isArray(data.layers) ? data.layers : [])
      announce()
      if (!playing && ready) void show(frame)
    } else if (data.action === 'set') {
      if (playing) setClock(filmTime())
      muted = data.muted === true
      rate = data.rate > 0 ? data.rate : 1
      range = { start: data.start ?? null, end: data.end ?? null, loop: data.loop === true }
      for (const { element } of sounds) element.muted = muted
    }
  })
  post({ type: 'hello', width: spec.width, height: spec.height })
`
