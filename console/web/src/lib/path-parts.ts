export function pathParts(path: string) {
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path
  const index = trimmed.lastIndexOf('/')
  if (index < 0) return { head: '', tail: trimmed }
  return { head: trimmed.slice(0, index + 1), tail: trimmed.slice(index + 1) }
}

export function changedFilesHeading(paths: readonly string[]) {
  return { first: paths[0] ?? null, more: Math.max(0, paths.length - 1), full: paths.join('\n') }
}
