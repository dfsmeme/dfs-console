const pending = new Set<string>()
const channel = new BroadcastChannel(self.name)
const ready = () => channel.postMessage('ready')

self.addEventListener('connect', ready)
channel.onmessage = ({ data }) => {
  if (data === 'connect') ready()
  else if (typeof data?.request === 'string') channel.postMessage({ response: data.request, keys: [...pending] })
  else if (typeof data?.key === 'string') {
    if (data.pending) pending.add(data.key)
    else pending.delete(data.key)
  }
}
