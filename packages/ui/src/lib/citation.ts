import type { CiteRef } from '@dfs/contracts'

export function citationReceiver(registration: string, invoke: (cite: CiteRef) => void) {
  let last = 0
  return (request: CiteRef) => {
    if (request.registration !== registration || request.sequence <= last) return
    last = request.sequence
    invoke(request)
  }
}
