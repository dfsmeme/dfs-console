const PAGE_EXCLUDED = /^\/(api|plugins|projects|host|agent|pair)(\/|$)/

function threadPath(threadId) {
  return threadId ? `/t/${encodeURIComponent(threadId)}` : '/'
}

function consolePage(client) {
  if (client.frameType !== 'top-level') return false
  const url = new URL(client.url)
  return url.origin === self.location.origin && !PAGE_EXCLUDED.test(url.pathname)
}

async function openThread(threadId) {
  const path = threadPath(threadId)
  const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(consolePage)
  const target = windows.find((client) => new URL(client.url).pathname === path) ?? windows[0]
  if (!target) {
    await self.clients.openWindow(path)
    return
  }
  const focused = target.focus()
  target.postMessage({ type: 'dfs-open-thread', threadId })
  await focused
}

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(openThread(event.notification.data?.threadId ?? null))
})
