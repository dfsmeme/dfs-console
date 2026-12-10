export function withDetail(message: string, detail: string | null | undefined) {
  const raw = detail?.trim()
  return raw ? `${message}\n${raw}` : message
}

export function errorParts(text: string): { message: string; detail: string | null } {
  const at = text.indexOf('\n')
  if (at < 0) return { message: text, detail: null }
  return { message: text.slice(0, at), detail: text.slice(at + 1).trim() || null }
}
