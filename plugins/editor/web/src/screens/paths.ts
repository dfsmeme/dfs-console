export function relativeDir(root: string, dir: string) {
  const base = root.replace(/\/+$/, '')
  const target = dir.replace(/\/+$/, '')
  if (target === base) return ''
  return target.startsWith(`${base}/`) ? target.slice(base.length + 1) : target
}
