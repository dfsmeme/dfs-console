export function appUrl(path: string) {
  const base = import.meta.env.BASE_URL === './' ? new URL(document.baseURI).pathname : import.meta.env.BASE_URL
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}${path.replace(/^\/+/, '')}`
}
