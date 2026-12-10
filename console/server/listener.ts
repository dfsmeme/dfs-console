import type { Server } from 'node:http'
import type { Socket } from 'node:net'
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os'
import { copyOf } from '@dfs/contracts'
import { directAddressKind } from '@dfs/contracts/desktop'
import type { SettingNote } from '../shared/api.ts'
import { listenerCopy } from './copy/listener.ts'

export const LOCAL_HOST = '127.0.0.1'
export const LAN_HOST = '0.0.0.0'

export type LanState = { kind: 'off' } | { kind: 'on' } | { kind: 'problem'; message: string }

type Interfaces = () => NodeJS.Dict<NetworkInterfaceInfo[]>

const VIRTUAL_INTERFACE = /^(docker|br-|veth|virbr|cni|flannel|vmnet|vboxnet|podman|lxc|lxd)/

export function lanOrigins(port: number, interfaces: Interfaces = networkInterfaces) {
  const lan: string[] = []
  const tailnet: string[] = []
  for (const [name, infos] of Object.entries(interfaces())) {
    if (VIRTUAL_INTERFACE.test(name)) continue
    for (const info of infos ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue
      const kind = directAddressKind(info.address)
      if (kind === 'lan') lan.push(`http://${info.address}:${port}`)
      else if (kind === 'tailnet') tailnet.push(`http://${info.address}:${port}`)
    }
  }
  return [...lan, ...tailnet]
}

export function acceptsDirect(socket: Pick<Socket, 'remoteAddress'>) {
  return directAddressKind(socket.remoteAddress) !== null
}

export function isLoopbackRequest(socket: Pick<Socket, 'remoteAddress'>) {
  return directAddressKind(socket.remoteAddress) === 'loopback'
}

export function lanNote(state: LanState, origins: string[]): SettingNote | null {
  if (state.kind === 'off') return null
  if (state.kind === 'problem') return { tone: 'warning', text: state.message, link: null }
  const where = origins.length ? origins.join(copyOf(listenerCopy).separator) : copyOf(listenerCopy).noLan
  return {
    tone: 'info',
    text: copyOf(listenerCopy).lanAddresses(where),
    link: null,
  }
}

function listenOn(server: Server, port: number, host: string) {
  return new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error) => {
      server.off('listening', onListening)
      rejectListen(error)
    }
    const onListening = () => {
      server.off('error', onError)
      resolveListen()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}

export interface ConsoleListenerOptions {
  server: Server
  port: number
  interfaces?: Interfaces
}

export class ConsoleListener {
  readonly #server: Server
  readonly #port: number
  readonly #interfaces: Interfaces
  #host = LOCAL_HOST
  #state: LanState = { kind: 'off' }
  #queue: Promise<void> = Promise.resolve()
  readonly #listeners = new Set<() => void>()

  constructor({ server, port, interfaces = networkInterfaces }: ConsoleListenerOptions) {
    this.#server = server
    this.#port = port
    this.#interfaces = interfaces
    server.prependListener('connection', (socket: Socket) => {
      if (this.#host === LAN_HOST && !acceptsDirect(socket)) socket.destroy()
    })
  }

  get state() {
    return this.#state
  }

  get host() {
    return this.#host
  }

  origins() {
    return this.#state.kind === 'on' ? lanOrigins(this.#port, this.#interfaces) : []
  }

  note() {
    return lanNote(this.#state, this.origins())
  }

  onChange(listener: () => void) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async start(lan: boolean) {
    if (!lan) {
      await listenOn(this.#server, this.#port, LOCAL_HOST)
      return
    }
    try {
      await listenOn(this.#server, this.#port, LAN_HOST)
      this.#host = LAN_HOST
      this.#set({ kind: 'on' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw error
      await listenOn(this.#server, this.#port, LOCAL_HOST)
      this.#set({ kind: 'problem', message: this.#failure(error as Error) })
    }
  }

  apply(lan: boolean) {
    this.#queue = this.#queue.then(() => this.#switch(lan))
    return this.#queue
  }

  async #switch(lan: boolean) {
    const target = lan ? LAN_HOST : LOCAL_HOST
    if (target === this.#host) {
      if (lan) this.#set({ kind: 'on' })
      return
    }
    this.#server.close()
    try {
      await listenOn(this.#server, this.#port, target)
      this.#host = target
      this.#set(lan ? { kind: 'on' } : { kind: 'off' })
    } catch (error) {
      await listenOn(this.#server, this.#port, LOCAL_HOST).catch((again: Error) => {
        console.error(copyOf(listenerCopy).relistenFailed(LOCAL_HOST, this.#port, again.message))
      })
      this.#host = LOCAL_HOST
      this.#set(lan ? { kind: 'problem', message: this.#failure(error as Error) } : { kind: 'off' })
    }
  }

  #failure(error: Error) {
    const code = (error as NodeJS.ErrnoException).code
    const why = code === 'EADDRINUSE' ? copyOf(listenerCopy).portTaken(this.#port) : error.message
    return copyOf(listenerCopy).notOn(why)
  }

  #set(state: LanState) {
    this.#state = state
    for (const listener of this.#listeners) listener()
  }
}
