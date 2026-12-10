export interface Connection {
  destroy(): unknown
  once(event: 'close', listener: () => void): unknown
}

export class Connections {
  readonly #byDevice = new Map<string, Set<Connection>>()

  track(deviceId: string, socket: Connection) {
    let sockets = this.#byDevice.get(deviceId)
    if (!sockets) {
      sockets = new Set()
      this.#byDevice.set(deviceId, sockets)
    }
    if (sockets.has(socket)) return
    sockets.add(socket)
    socket.once('close', () => {
      sockets.delete(socket)
      if (!sockets.size && this.#byDevice.get(deviceId) === sockets) this.#byDevice.delete(deviceId)
    })
  }

  count(deviceId: string) {
    return this.#byDevice.get(deviceId)?.size ?? 0
  }

  disconnect(deviceId: string) {
    const sockets = this.#byDevice.get(deviceId)
    if (!sockets) return 0
    this.#byDevice.delete(deviceId)
    for (const socket of sockets) socket.destroy()
    return sockets.size
  }
}
