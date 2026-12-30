import { copyOf, withDetail } from '@dfs/contracts'
import { appUrl } from '@dfs/ui/lib/app-url'
import { pluginRequests } from '@dfs/ui/lib/request'
import { requestCopy } from '../copy/lib/request'

export const UNREACHABLE = (): string => copyOf(requestCopy).unreachable
export const BAD_RESPONSE = (): string => copyOf(requestCopy).badResponse

export const { getJson, sendFile, sendJson } = pluginRequests(UNREACHABLE, BAD_RESPONSE)

export function uploadFile<T>(path: string, file: Blob, onProgress: (share: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', appUrl(path))
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => {
      const body = xhr.response as (T & { error?: string }) | null
      if (xhr.status >= 200 && xhr.status < 300 && body) return resolve(body)
      reject(new Error(body?.error ?? withDetail(BAD_RESPONSE(), `HTTP ${xhr.status} ${xhr.statusText}`)))
    }
    xhr.onerror = () => reject(new Error(withDetail(UNREACHABLE(), copyOf(requestCopy).networkDown)))
    xhr.send(file)
  })
}
