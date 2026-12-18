import type { Server } from 'node:http'
import type { Socket } from 'node:net'
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os'
import { copyOf } from '@dfs/contracts'
import { directAddressKind, isClientUserAgent } from '@dfs/contracts/desktop'
import { listenerCopy } from './copy/listener.ts'

export const LOCAL_HOST = '127.0.0.1'
export const LAN_HOST = '0.0.0.0'

export type LanState = { kind: 'off' } | { kind: 'on' } | { kind: 'problem'; message: string }

type Interfaces = () => NodeJS.Dict<NetworkInterfaceInfo[]>

const VIRTUAL_INTERFACE = /^(docker|br-|veth|virbr|cni|flannel|vmnet|vboxnet|podman|lxc|lxd)/

export function directOrigins(port: number, interfaces: Interfaces = networkInterfaces) {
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
  return { lan, tailnet }
}

export function acceptsDirect(socket: Pick<Socket, 'remoteAddress'>) {
  return directAddressKind(socket.remoteAddress) !== null
}

export function isLoopbackRequest(socket: Pick<Socket, 'remoteAddress'>) {
  return directAddressKind(socket.remoteAddress) === 'loopback'
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])
const FORWARDED_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'tailscale-user-login']

export function isHostRequest(req: {
  socket: Pick<Socket, 'remoteAddress' | 'localAddress'>
  headers: NodeJS.Dict<string | string[]>
}) {
  if (!isLoopbackRequest(req.socket)) return false
  const agent = req.headers['user-agent']
  if (isClientUserAgent(Array.isArray(agent) ? agent.join(' ') : agent)) return false
  if (FORWARDED_HEADERS.some((name) => req.headers[name] !== undefined)) return false
  const host = typeof req.headers.host === 'string' ? req.headers.host.toLowerCase() : ''
  const name = host.replace(/:\d+$/, '')
  return LOOPBACK_HOSTS.has(name) || (name === req.socket.localAddress && directAddressKind(name) === 'loopback')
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
  localHost?: string
}

export class ConsoleListener {
  readonly #server: Server
  readonly #port: number
  readonly #interfaces: Interfaces
  readonly #localHost: string
  #host: string
  #state: LanState = { kind: 'off' }
  #queue: Promise<void> = Promise.resolve()
  readonly #listeners = new Set<() => void>()

  constructor({ server, port, interfaces = networkInterfaces, localHost = LOCAL_HOST }: ConsoleListenerOptions) {
    this.#localHost = localHost
    this.#host = localHost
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

  directOrigins() {
    return directOrigins(this.#port, this.#interfaces)
  }

  onChange(listener: () => void) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async start(lan: boolean) {
    if (!lan) {
      await listenOn(this.#server, this.#port, this.#localHost)
      return
    }
    try {
      await listenOn(this.#server, this.#port, LAN_HOST)
      this.#host = LAN_HOST
      this.#set({ kind: 'on' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw error
      await listenOn(this.#server, this.#port, this.#localHost)
      this.#set({ kind: 'problem', message: this.#failure(error as Error) })
    }
  }

  apply(lan: boolean) {
    this.#queue = this.#queue.then(() => this.#switch(lan))
    return this.#queue
  }

  async #switch(lan: boolean) {
    const target = lan ? LAN_HOST : this.#localHost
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
      await listenOn(this.#server, this.#port, this.#localHost).catch((again: Error) => {
        console.error(copyOf(listenerCopy).relistenFailed(this.#localHost, this.#port, again.message))
      })
      this.#host = this.#localHost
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
