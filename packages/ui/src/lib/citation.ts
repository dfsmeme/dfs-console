export function citationReceiver(registration: string, invoke: () => void) {
  let last = 0
  return (request: { registration: string; sequence: number }) => {
    if (request.registration !== registration || request.sequence <= last) return
    last = request.sequence
    invoke()
  }
}
