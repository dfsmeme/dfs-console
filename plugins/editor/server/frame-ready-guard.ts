export const FRAME_READY_GUARD = `
  const inFrame = (element) => {
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 &&
      rect.left < innerWidth && rect.top < innerHeight && shownAt(element)
  }
  let frameRequest = null
  const checkFrame = (target) => {
    frameRequest = target
    const decoded = new Map()
    const decoding = new Map()
    let seeking = false
    const ready = () => {
      const time = (window.__dfsFilm ?? window.__player)?.getTime?.()
      if (!media.ready || !Number.isFinite(time) || Math.abs(time - target.time) > 0.5 / target.fps) return false
      let complete = true
      for (const el of document.querySelectorAll('video,img')) {
        if (!inFrame(el)) continue
        if (el instanceof HTMLVideoElement) {
          if (!el.error && el.seeking && el.readyState >= 1) seeking = true
          if (el.error || el.seeking || el.readyState < 2 || !el.videoWidth) return false
        } else {
          const src = el.currentSrc
          if (!el.complete || !el.naturalWidth) return false
          if (decoded.get(el) !== src) {
            if (decoding.get(el) !== src) {
              decoding.set(el, src)
              el.decode().then(() => decoded.set(el, src), () => {})
            }
            complete = false
          }
        }
      }
      return complete
    }
    let painted = false
    const check = () => {
      if (frameRequest !== target) return
      const wasSeeking = seeking
      seeking = false
      const ok = ready()
      if (seeking !== wasSeeking) post({ type: 'frame-seeking', id: target.id, seeking })
      if (ok && painted) {
        post({ type: 'frame-ready', id: target.id })
        return
      }
      painted = ok
      requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  }
  const checkPreview = () => {
    if (!media.ready || document.fonts.status === 'loading') return
    for (const img of document.images) {
      if (!img.complete && img.loading !== 'lazy') return
    }
    for (const el of document.querySelectorAll('video,audio')) {
      if (el.error || el.preload === 'none' || (!el.src && !el.querySelector('source'))) continue
      if (el.seeking || el.readyState < (el.preload === 'metadata' ? 1 : 3)) return
    }
    post({ type: 'preview-ready' })
  }
`
