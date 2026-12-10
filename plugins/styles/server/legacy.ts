import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { STYLE_NAME_LIMIT, STYLE_SECTION_LIMIT } from '@dfs/contracts'

export const LEGACY_LIBRARY_DIR = 'library'
const STYLES_DIR = 'styles'
const STYLE_FILE = 'style.json'

type Json = Record<string, unknown>

export interface LegacyStyle {
  name: string
  look: string
}

const COLORS: [string, string][] = [
  ['BG', '底色'],
  ['INK', '正文'],
  ['INK2', '次要的字'],
  ['INK3', '很淡的字和线'],
  ['SCREEN', '录屏的底'],
  ['ACC', '强调色'],
  ['ACC_ON', '强调色上的字'],
  ['ACC2', '第二强调色'],
  ['ACC2_ON', '第二强调色上的字'],
  ['ACC2_SOFT', '深底上的第二强调色'],
  ['MASK_COLOR', '遮挡块'],
]
const FONTS: [string, string][] = [
  ['SANS', '中文'],
  ['LATIN', '西文和数字'],
  ['MONO', '等宽'],
]
const RADII: [string, string][] = [
  ['card', '卡片圆角'],
  ['tag', '标签圆角'],
  ['mask', '遮挡块圆角'],
]
const SUBTITLE: [string, string][] = [
  ['size', '字号'],
  ['color', '字色'],
  ['bg', '底色'],
  ['radius', '圆角'],
]
const HILITE: [string, string][] = [
  ['frameW', '框线粗细'],
  ['frameFill', '框里底色的浓度'],
  ['radius', '圆角'],
  ['spotDim', '聚光时周围压暗'],
  ['faceDim', '人脸聚光压暗'],
  ['bandRadius', '笔带圆角'],
  ['bandAlpha', '笔带浓度'],
  ['tagSize', '小标签字号'],
  ['pinSize', '编号圆的大小'],
  ['rippleW', '点击圆环粗细'],
]
function isObject(value: unknown): value is Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function group(style: Json, name: string): Json {
  const value = style[name]
  return isObject(value) ? value : {}
}

function valueText(value: unknown): string | null {
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value.trim() || null
  return null
}

function items(values: Json, labels: readonly [string, string][]) {
  return labels.flatMap(([key, label]) => {
    const text = valueText(values[key])
    return text === null ? [] : [`${label} ${text}`]
  })
}

const INKS: Record<string, string> = { band: '墨字加荧光笔带', color: '字换成强调色' }

function highlights(hilite: Json) {
  const ink = typeof hilite.ink === 'string' ? INKS[hilite.ink] : undefined
  return [...(ink ? [`强调的字 ${ink}`] : []), ...items(hilite, HILITE)]
}

function shapes(shape: Json) {
  const shadows = [
    ['SHADOW', '投影'],
    ['SHADOW_SM', '小投影'],
  ] as const
  return [
    ...items(group(shape, 'RADIUS'), RADII),
    ...shadows.flatMap(([key, label]) => {
      const text = valueText(shape[key])
      return text === null ? [] : [`${label} ${text}`]
    }),
  ]
}

export function valuesText(style: Json) {
  const lines: [string, string[]][] = [
    ['颜色', items(group(style, 'color'), COLORS)],
    ['字体', items(group(style, 'font'), FONTS)],
    ['形状', shapes(group(style, 'shape'))],
    ['字幕', items(group(style, 'subtitle'), SUBTITLE)],
    ['高亮', highlights(group(style, 'hilite'))],
  ]
  return lines.flatMap(([label, list]) => (list.length ? [`- ${label}：${list.join('；')}`] : [])).join('\n')
}

function sentence(text: unknown) {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  return trimmed && !/[。.！!？?]$/.test(trimmed) ? `${trimmed}。` : trimmed
}

export function legacyLook(id: string, style: Json | null): LegacyStyle | null {
  const name = (typeof style?.name === 'string' && style.name.trim()) || id
  const values = style ? valuesText(style) : ''
  const description = sentence(style?.description)
  if (!values && !description) return null
  const suits = sentence(style?.suits)
  const head = [`照「${name}」这种风格定画面长什么样。`, description, suits ? `适合：${suits}` : '']
    .filter(Boolean)
    .join('\n')
  const parts = values ? [head, `配色、字体和质感（数值单位是像素）：\n\n${values}`] : [head]
  return {
    name: name.slice(0, STYLE_NAME_LIMIT),
    look: parts.join('\n\n').slice(0, STYLE_SECTION_LIMIT).trim(),
  }
}

function readText(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  }
}

function parseStyle(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text)
    return isObject(value) ? value : null
  } catch {
    return null
  }
}

function styleDirs(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export function importLegacy(libraryDir: string): LegacyStyle[] {
  const root = path.join(libraryDir, STYLES_DIR)
  return styleDirs(root).flatMap((id) => {
    const look = legacyLook(id, parseStyle(readText(path.join(root, id, STYLE_FILE))))
    return look ? [look] : []
  })
}
