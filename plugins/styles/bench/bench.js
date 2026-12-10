;(() => {
  const seeded = (value) => {
    let state = value >>> 0
    return () => {
      state = (state + 0x6d2b79f5) >>> 0
      let t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const root = document.getElementById('root')
  const seed = Number(root.dataset.seed) || 1
  Math.random = seeded(seed)
  let defined = null
  window.defineEffect = (definition) => {
    defined = definition
  }
  const paramValue = (spec) => (spec && typeof spec === 'object' && 'value' in spec ? spec.value : spec)
  window.BENCH = {
    start() {
      const duration = Number(root.dataset.duration)
      const stage = document.getElementById('stage')
      const tl = gsap.timeline({ paused: true })
      const params = {}
      for (const [key, spec] of Object.entries(defined?.params || {})) params[key] = paramValue(spec)
      if (!defined) throw new Error('effect/effect.js did not call defineEffect({ params, build })')
      defined.build({
        stage,
        tl,
        gsap,
        content: window.BENCH_CONTENT,
        params,
        random: seeded(seed + 1),
        width: Number(root.dataset.width),
        height: Number(root.dataset.height),
        duration,
      })
      if (tl.duration() < duration) tl.set({}, {}, duration)
      window.__timelines = window.__timelines || {}
      window.__timelines.main = tl
      tl.seek(0)
    },
  }
})()
