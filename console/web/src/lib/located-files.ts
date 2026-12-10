import { useEffect, useState } from 'react'
import type { LocatedFile } from '../../../shared/api'
import { api } from './api'

const located = new Map<string, Promise<LocatedFile | null>>()

function keyOf(projectId: string, path: string) {
  return `${projectId}\n${path}`
}

export function locateFile(projectId: string, path: string, fresh = false) {
  const key = keyOf(projectId, path)
  const known = located.get(key)
  if (known && !fresh) return known
  const request = api<LocatedFile>(
    `/api/projects/${encodeURIComponent(projectId)}/files/locate?path=${encodeURIComponent(path)}`,
  ).catch(() => null)
  located.set(key, request)
  return request
}

export function useLocatedFile(projectId: string | null, path: string) {
  const [state, setState] = useState<{ key: string; file: LocatedFile | null } | null>(null)
  const key = projectId ? keyOf(projectId, path) : null
  useEffect(() => {
    if (!projectId || !key) return
    let live = true
    void locateFile(projectId, path).then((file) => {
      if (live) setState({ key, file })
    })
    return () => {
      live = false
    }
  }, [projectId, path, key])
  const refresh = async () => {
    if (!projectId || !key) return null
    const file = await locateFile(projectId, path, true)
    setState({ key, file })
    return file
  }
  return { file: state?.key === key ? state.file : null, refresh }
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const copied = document.execCommand('copy')
    area.remove()
    return copied
  }
}
