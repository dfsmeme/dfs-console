export const WEB_LAYERS = `
  const createLayers = (given, { fps, report, say }) => {
    const EARLY = 1.5
    const NEAR = 0.001
    const RESET = 'all:initial;display:block;box-sizing:border-box;'
    const MEDIA = RESET + 'visibility:inherit;overflow:clip;width:100%;height:100%;'
    const FRAME = RESET + 'visibility:inherit;position:absolute;overflow:clip;'
    const FONTS = 'system-ui,"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif'
    const live = new Map()
    const modules = new Map()
    const broken = new Set()
    let scene = given
    let only = null
    let plain = false
    let root = null

    const mount = () => {
      if (!root) {
        root = document.createElement('div')
        root.dataset.dfsLayers = ''
        root.style.cssText = RESET + 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483647;'
      }
      if (root.parentNode !== document.documentElement) document.documentElement.append(root)
    }
    const moduleOf = (path) => {
      const url = new URL(path, document.baseURI).href
      let known = modules.get(url)
      if (!known) {
        known = { value: null }
        known.loading = import(url).then((loaded) => {
          if (typeof loaded.render !== 'function') throw new Error(say('noRender', path))
          known.value = loaded
          return loaded
        })
        known.loading.catch(() => {})
        modules.set(url, known)
      }
      return known
    }
    const fail = (layer, error, strict) => {
      const failure = new Error(say('layerFailed', (layer.name || layer.id) + ': ' + String(error?.message ?? error)))
      if (strict) throw failure
      if (broken.has(failure.message)) return
      broken.add(failure.message)
      report(failure)
    }
    const identity = (layer) => [layer.kind, layer.src ?? layer.module ?? ''].join('|')
    const crop = (node, layer) => {
      const { media, box } = node
      const full = { width: node.video ? media.videoWidth : media.naturalWidth, height: node.video ? media.videoHeight : media.naturalHeight }
      const part = layer.crop
      const size = part && full.width && full.height ? full : null
      const key = size ? JSON.stringify([part, size, layer.fit, layer.box.width, layer.box.height]) : part ? 'waiting' : layer.fit
      if (node.laid === key) return
      node.laid = key
      if (!part) {
        media.style.cssText = MEDIA + 'object-fit:' + layer.fit + ';'
        node.frame.style.cssText = FRAME + 'inset:0;'
        return
      }
      if (!size) {
        node.frame.style.cssText = FRAME + 'inset:0;opacity:0;'
        return
      }
      const seen = { width: size.width * part.width, height: size.height * part.height }
      const ratios = [layer.box.width / seen.width, layer.box.height / seen.height]
      const zoom = layer.fit === 'cover' ? Math.max(...ratios) : Math.min(...ratios)
      const width = seen.width * zoom
      const height = seen.height * zoom
      node.frame.style.cssText = FRAME + 'left:' + (layer.box.width - width) / 2 + 'px;top:' + (layer.box.height - height) / 2 + 'px;width:' + width + 'px;height:' + height + 'px;'
      media.style.cssText = RESET + 'visibility:inherit;position:absolute;max-width:none;object-fit:fill;width:' + size.width * zoom + 'px;height:' + size.height * zoom +
        'px;left:' + -part.x * size.width * zoom + 'px;top:' + -part.y * size.height * zoom + 'px;'
    }
    const drop = (id) => {
      const node = live.get(id)
      if (!node) return
      live.delete(id)
      if (node.video) {
        node.video.pause()
        node.video.removeAttribute('src')
        node.video.load()
      }
      node.box.remove()
    }
    const create = (layer) => {
      const box = document.createElement('div')
      box.dataset.name = layer.name || layer.id
      box.dataset.dfsLayer = layer.id
      const node = { box, identity: identity(layer), video: null, image: null, text: null, media: null, frame: null, layer, laid: '', drawn: '' }
      if (layer.kind === 'video') {
        node.video = document.createElement('video')
        node.video.muted = true
        node.video.playsInline = true
        node.video.preload = 'auto'
        node.video.src = layer.src + (layer.from > 0 ? '#t=' + layer.from : '')
        node.media = node.video
        node.video.addEventListener('loadedmetadata', () => crop(node, node.layer))
      } else if (layer.kind === 'image') {
        node.image = document.createElement('img')
        node.image.alt = ''
        node.image.src = layer.src
        node.media = node.image
        node.loaded = node.image.decode().then(() => crop(node, node.layer))
        node.loaded.catch(() => {})
      } else if (layer.kind === 'text') {
        node.text = document.createElement('span')
        box.append(node.text)
      }
      if (node.media) {
        node.frame = document.createElement('div')
        node.frame.append(node.media)
        box.append(node.frame)
      }
      root.append(box)
      live.set(layer.id, node)
      return node
    }
    const fadeOf = (layer, at) => {
      const past = at - layer.start
      const left = layer.start + layer.duration - at
      return Math.max(0, Math.min(1, layer.fadeIn > 0 ? past / layer.fadeIn : 1, layer.fadeOut > 0 ? left / layer.fadeOut : 1))
    }
    const place = (node, layer, index, at, shown) => {
      const { x, y, width, height } = layer.box
      const style = RESET + 'position:absolute;pointer-events:auto;left:' + x + 'px;top:' + y + 'px;width:' + width + 'px;height:' + height +
        'px;overflow:' + (node.media ? 'clip' : 'visible') + ';z-index:' + index + ';opacity:' + (plain ? 1 : layer.opacity * fadeOf(layer, at)) + ';visibility:' + (shown ? 'visible' : 'hidden') + ';'
      if (node.style !== style) {
        node.style = style
        node.box.style.cssText = style
      }
      node.layer = layer
      if (node.media) crop(node, layer)
    }
    const write = (node, layer) => {
      const { text, size, color, bold, align, outline, background } = layer
      const drawn = JSON.stringify([text, size, color, bold, align, outline, background])
      if (node.drawn !== drawn) {
        node.drawn = drawn
        node.text.textContent = text
        node.text.style.cssText = 'all:initial;visibility:inherit;white-space:pre-wrap;overflow-wrap:anywhere;font:' + (bold ? 700 : 400) + ' ' + size + 'px/1.35 ' + FONTS +
          ';color:' + color + ';' + (outline ? '-webkit-text-stroke:' + size * 0.16 + 'px ' + outline + ';paint-order:stroke fill;stroke-linejoin:round;' : '') +
          (background ? 'background:' + background + ';padding:0.12em 0.35em;border-radius:0.2em;-webkit-box-decoration-break:clone;box-decoration-break:clone;' : '')
      }
      node.box.style.display = 'grid'
      node.box.style.alignContent = 'center'
      node.box.style.textAlign = align
      node.box.style.justifyItems = align === 'left' ? 'start' : align === 'right' ? 'end' : 'center'
    }
    const run = (node, layer, at, strict) => {
      const known = moduleOf(layer.module)
      const paintMotion = (loaded) => {
        const time = Math.max(0, at - layer.start)
        return loaded.render({
          el: node.box,
          time,
          duration: layer.duration,
          progress: Math.min(1, time / layer.duration),
          params: { ...layer.params },
          width: layer.box.width,
          height: layer.box.height,
          fps,
        })
      }
      const settle = (work) => Promise.resolve(work).catch((error) => fail(layer, error, strict))
      if (!known.value) return settle(known.loading.then(paintMotion))
      try {
        const work = paintMotion(known.value)
        return typeof work?.then === 'function' ? settle(work) : null
      } catch (error) {
        return fail(layer, error, strict)
      }
    }
    const shows = (layer) => layer.kind !== 'audio' && (!only || only.includes(layer.id))

    return {
      set(next) {
        scene = next
        broken.clear()
        const known = new Map(scene.map((layer) => [layer.id, identity(layer)]))
        for (const [id, node] of [...live]) if (known.get(id) !== node.identity) drop(id)
      },
      only(ids, page = false, whole = false) {
        only = ids
        plain = whole
        const alone = ids && !page
        for (const id of [...live.keys()]) drop(id)
        for (const element of [document.documentElement, document.body]) {
          if (alone) element.style.setProperty('background', 'transparent', 'important')
          else element.style.removeProperty('background')
        }
        if (alone) document.body.style.setProperty('opacity', '0', 'important')
        else document.body.style.removeProperty('opacity')
      },
      ready: () => Promise.allSettled(scene.filter((layer) => layer.kind === 'motion').map((layer) => moduleOf(layer.module).loading)),
      media: () => scene.filter((layer) => layer.kind === 'video' || layer.kind === 'audio').map((layer) => ({
        layer: layer.id,
        src: layer.src,
        kind: layer.kind,
        label: layer.name,
        start: layer.start,
        duration: layer.duration,
        from: layer.from,
        volume: layer.volume,
        rate: layer.speed,
        fadeIn: layer.fadeIn,
        fadeOut: layer.fadeOut,
      })),
      draw(at, strict) {
        if (!scene.length && !live.size) return null
        mount()
        const work = []
        scene.forEach((layer, index) => {
          if (!shows(layer)) return drop(layer.id)
          const end = layer.start + layer.duration
          const active = at >= layer.start - NEAR && at < end - NEAR
          if (!active && (at > end + EARLY || at < layer.start - EARLY)) return drop(layer.id)
          const node = live.get(layer.id) ?? create(layer)
          place(node, layer, index, at, active)
          if (layer.kind === 'text') write(node, layer)
          if (!active) return
          if (node.video) {
            const wanted = layer.from + Math.max(0, at - layer.start) * layer.speed
            const last = Number.isFinite(node.video.duration) ? Math.max(0, node.video.duration - 0.5 / fps) : wanted
            node.video.currentTime = Math.min(wanted, last)
          }
          if (node.image) work.push(node.loaded.catch(() => fail(layer, say('imageFailed', layer.src), strict)))
          if (layer.kind === 'motion') work.push(run(node, layer, at, strict))
        })
        const known = new Set(scene.map((layer) => layer.id))
        for (const id of [...live.keys()]) if (!known.has(id)) drop(id)
        const waiting = work.filter(Boolean)
        return waiting.length ? Promise.all(waiting) : null
      },
    }
  }
`
