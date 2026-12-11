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
