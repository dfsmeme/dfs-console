interface DropEvent {
  readonly defaultPrevented: boolean
  readonly dataTransfer: { readonly types: ReadonlyArray<string>; dropEffect: string } | null
  preventDefault(): void
}

export function isFileDrag(types: ReadonlyArray<string> | undefined | null) {
  return Boolean(types && Array.from(types).includes('Files'))
}

export function refuseStrayDrop(event: DropEvent) {
  if (event.defaultPrevented || !isFileDrag(event.dataTransfer?.types)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
}

export function installFileDropGuard(target: Pick<Window, 'addEventListener'> = window) {
  target.addEventListener('dragover', refuseStrayDrop)
  target.addEventListener('drop', refuseStrayDrop)
}

export function acceptsFile(accept: string, file: { name: string; type: string }) {
  const tokens = accept
    .split(',')
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
  if (!tokens.length) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return tokens.some((token) => {
    if (token.startsWith('.')) return name.endsWith(token)
    if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1))
    return type === token
  })
}
