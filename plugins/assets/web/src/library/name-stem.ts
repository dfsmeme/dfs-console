export function stemLength(name: string) {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? dot : name.length
}
