const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

export function opensExternally(url: string) {
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol)
  } catch {
    return false
  }
}
