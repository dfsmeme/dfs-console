import http from 'node:http'
import net, { type ListenOptions } from 'node:net'

const HOST = '127.0.0.1'
const LOOPBACK = new Set([HOST, '::1', 'localhost'])

const local = (host: unknown) => (typeof host === 'string' && LOOPBACK.has(host) ? host : HOST)

export function serveOnLoopback() {
  const listen = net.Server.prototype.listen
  http.Server.prototype.listen = function (this: http.Server, ...args: unknown[]) {
    const [target, host] = args
    if (typeof target === 'number') args.splice(1, typeof host === 'string' ? 1 : 0, local(host))
    else if (typeof target === 'object' && target !== null && 'port' in target)
      args[0] = { ...target, host: local((target as ListenOptions).host) }
    return Reflect.apply(listen, this, args)
  } as http.Server['listen']
}
