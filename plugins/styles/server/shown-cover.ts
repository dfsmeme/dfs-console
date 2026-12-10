import { createHash } from 'node:crypto'
import type { ShownCover } from '@dfs/contracts'
import type { ExampleKind } from '../shared/api.ts'

const HEX_COLOR = /#([0-9a-f]{6})(?![0-9a-f])/gi
const SWATCH_WIDTH = 640
const SWATCH_HEIGHT = 360
const STRIPE_HEIGHT = 72
const STRIPES_LIMIT = 12
const DARK_TEXT = '#111111'
const LIGHT_TEXT = '#FFFFFF'

export function swatchColors(look: string) {
  const seen = new Set<string>()
  for (const match of look.matchAll(HEX_COLOR)) seen.add(`#${(match[1] as string).toUpperCase()}`)
  return [...seen]
}

function luminance(hex: string) {
  const channel = (at: number) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

export function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

export function textColorOn(background: string) {
  return contrast(background, LIGHT_TEXT) >= contrast(background, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT
}

function escapeXml(text: string) {
  return text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

export function swatchSvg(name: string, colors: readonly string[]) {
  const [ground, ...rest] = colors as [string, ...string[]]
  const stripes = rest.slice(0, STRIPES_LIMIT)
  const width = stripes.length ? SWATCH_WIDTH / stripes.length : 0
  const bars = stripes
    .map(
      (color, at) =>
        `<rect x="${(at * width).toFixed(2)}" y="${SWATCH_HEIGHT - STRIPE_HEIGHT}" width="${(width + 0.5).toFixed(2)}" height="${STRIPE_HEIGHT}" fill="${color}"/>`,
    )
    .join('')
  const middle = stripes.length ? (SWATCH_HEIGHT - STRIPE_HEIGHT) / 2 : SWATCH_HEIGHT / 2
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SWATCH_WIDTH} ${SWATCH_HEIGHT}" width="${SWATCH_WIDTH}" height="${SWATCH_HEIGHT}">`,
    `<rect width="${SWATCH_WIDTH}" height="${SWATCH_HEIGHT}" fill="${ground}"/>`,
    bars,
    `<text x="${SWATCH_WIDTH / 2}" y="${middle}" fill="${textColorOn(ground)}" font-family="system-ui, -apple-system, 'PingFang SC', 'Noto Sans CJK SC', sans-serif" font-size="40" font-weight="600" text-anchor="middle" dominant-baseline="central">${escapeXml(name)}</text>`,
    '</svg>',
  ].join('')
}

export function swatchOf(name: string, look: string) {
  const colors = swatchColors(look)
  if (!colors.length) return null
  const svg = swatchSvg(name, colors)
  return { svg, etag: `swatch-${createHash('sha256').update(svg).digest('hex').slice(0, 32)}` }
}

export function shownCoverKind(style: {
  cover: boolean
  look: string
  exampleKinds: readonly ExampleKind[]
}): ShownCover {
  if (style.cover) return 'cover'
  if (style.exampleKinds.some((kind) => kind !== 'audio')) return 'example'
  return swatchColors(style.look).length ? 'swatch' : null
}
