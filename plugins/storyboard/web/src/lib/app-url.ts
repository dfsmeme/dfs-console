import { isViewOwner, PLUGIN_OWNER_QUERY } from '@dfs/contracts'

export function appUrl(path: string) {
  const base = import.meta.env.BASE_URL === './' ? new URL(document.baseURI).pathname : import.meta.env.BASE_URL
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}${path.replace(/^\/+/, '')}`
}

export function ownerOfSearch(search: string) {
  const owner = new URLSearchParams(search).get(PLUGIN_OWNER_QUERY)
  return isViewOwner(owner) ? owner : null
}

const owner = typeof location === 'undefined' ? null : ownerOfSearch(location.search)

export function withOwner(url: string, value: string | null = owner) {
  if (!value) return url
  return `${url}${url.includes('?') ? '&' : '?'}${PLUGIN_OWNER_QUERY}=${encodeURIComponent(value)}`
}

export function ownedUrl(path: string) {
  return withOwner(appUrl(path))
}
