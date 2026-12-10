import { copyOf } from '@dfs/contracts'
import { mediaSiteCopy } from '../copy/lib/media-site'
import { appUrl } from './app-url'

export interface MediaSite {
  api: string
  frameDir: string | null
}

let current: MediaSite = { api: 'api/', frameDir: null }

export function mediaSite() {
  return current
}

export function enterFrameSite(slug: string, dir: string) {
  if (current.frameDir !== dir) current = { api: `api/hyperframes/${slug}/`, frameDir: dir }
}

export function mediaApiUrl(path: string) {
  return appUrl(`${current.api}${path}`)
}

export function inFilesText() {
  return current.frameDir === null ? copyOf(mediaSiteCopy).inPublic : copyOf(mediaSiteCopy).inProject
}
