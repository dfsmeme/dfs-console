const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa000, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1faff],
  [0x20000, 0x3fffd],
]

export function isWideChar(char: string) {
  const code = char.codePointAt(0) ?? 0
  return WIDE_RANGES.some(([start, end]) => code >= start && code <= end)
}

export function textWidth(text: string) {
  let width = 0
  for (const char of text) width += isWideChar(char) ? 2 : 1
  return width
}
