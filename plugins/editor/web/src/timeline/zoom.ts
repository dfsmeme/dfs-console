export const MAX_PIXELS_PER_FRAME = 24
export const WHEEL_ZOOM_SPEED = 0.002

export function fitPixelsPerFrame(viewWidth: number, durationInFrames: number) {
  return durationInFrames > 0 && viewWidth > 0 ? viewWidth / durationInFrames : 1
}

export function clampZoom(pixelsPerFrame: number, fit: number) {
  return Math.min(Math.max(pixelsPerFrame, fit), Math.max(fit, MAX_PIXELS_PER_FRAME))
}

export function zoomAround(options: {
  pixelsPerFrame: number
  nextPixelsPerFrame: number
  fit: number
  scrollLeft: number
  anchorX: number
}) {
  const next = clampZoom(options.nextPixelsPerFrame, options.fit)
  const frame = (options.scrollLeft + options.anchorX) / options.pixelsPerFrame
  return { pixelsPerFrame: next, scrollLeft: Math.max(0, frame * next - options.anchorX) }
}

export function wheelZoomFactor(deltaY: number) {
  return Math.exp(-deltaY * WHEEL_ZOOM_SPEED)
}

export function fitRange(from: number, to: number, viewWidth: number, fit: number) {
  const span = Math.max(1, to - from)
  const pixelsPerFrame = clampZoom((viewWidth * 0.94) / span, fit)
  const margin = (viewWidth - span * pixelsPerFrame) / 2
  return { pixelsPerFrame, scrollLeft: Math.max(0, from * pixelsPerFrame - Math.max(0, margin)) }
}

export function followScroll(options: { x: number; scrollLeft: number; viewWidth: number }) {
  const { x, scrollLeft, viewWidth } = options
  if (x >= scrollLeft + viewWidth * 0.05 && x <= scrollLeft + viewWidth * 0.9) return null
  return Math.max(0, x - viewWidth * 0.25)
}

const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]

export function rulerStep(pixelsPerFrame: number, fps: number, minPixels = 64) {
  const pixelsPerSecond = fps * pixelsPerFrame
  if (pixelsPerSecond <= 0) return 600
  const minimum = minPixels / pixelsPerSecond
  return RULER_STEPS.find((seconds) => seconds >= minimum) ?? Math.ceil(minimum / 600) * 600
}
