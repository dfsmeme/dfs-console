import { bothOf, type LocalizedText, localized } from '@dfs/contracts'
import { appUrl } from '@/lib/app-url'
import { getJson, sendJson, uploadFile } from '@/lib/request'
import type { FileSource } from '@/library/file-source'
import type { CurationThreadResult, MaterialText } from '../../../shared/api'
import type {
  EffectCreateBody,
  EffectDraftResult,
  EffectFile,
  EffectResult,
  EffectsResponse,
  EffectThread,
  EffectVersionResult,
  EffectVersionsResponse,
} from '../../../shared/effects'
import { effectsApiCopy } from '../copy/effects/api'

const effectPath = (id: string) => `api/effects/${encodeURIComponent(id)}`
const draftPath = (id: string) => `api/effect-drafts/${encodeURIComponent(id)}`

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/')
}

export type EffectSide = 'files' | 'originals'
export type EffectWhich = { draft: true } | { version: number | null }

function whichQuery(which: EffectWhich) {
  if ('draft' in which) return '?draft=1'
  return which.version ? `?v=${which.version}` : ''
}

export const fetchEffects = (signal?: AbortSignal) => getJson<EffectsResponse>('api/effects', signal)

export const fetchEffect = (id: string, signal?: AbortSignal) => getJson<EffectResult>(effectPath(id), signal)

export const saveEffect = (id: string, body: { name: string; description: string; version: number }) =>
  sendJson<EffectResult>('PUT', effectPath(id), body)

export const deleteEffect = (id: string, version: number) =>
  sendJson<EffectResult>('DELETE', `${effectPath(id)}?version=${version}`)

export const restoreEffect = (id: string, to: number, version: number) =>
  sendJson<EffectResult>('POST', `${effectPath(id)}/restore`, { to, version })

export const reviseEffect = (id: string) => sendJson<EffectDraftResult>('POST', `${effectPath(id)}/revise`)

export const fetchEffectVersions = (id: string, signal?: AbortSignal) =>
  getJson<EffectVersionsResponse>(`${effectPath(id)}/versions`, signal)

export const fetchEffectVersion = (id: string, version: number, signal?: AbortSignal) =>
  getJson<EffectVersionResult>(`${effectPath(id)}/versions/${version}`, signal)

export const effectCoverUrl = (id: string, which: EffectWhich, stamp: number | string) => {
  const query = whichQuery(which)
  return `${appUrl(`${effectPath(id)}/cover`)}${query}${query ? '&' : '?'}s=${stamp}`
}

export const effectDemoUrl = (id: string, which: EffectWhich, stamp: number | string) => {
  const query = whichQuery(which)
  return `${appUrl(`${effectPath(id)}/demo`)}${query}${query ? '&' : '?'}s=${stamp}`
}

export const effectFileUrl = (id: string, side: EffectSide, path: string, which: EffectWhich) =>
  `${appUrl(`${effectPath(id)}/${side}/${encodePath(path)}`)}${whichQuery(which)}`

const fetchEffectText = (id: string, side: EffectSide, path: string, which: EffectWhich, signal: AbortSignal) => {
  const query = whichQuery(which)
  return getJson<MaterialText>(`${effectPath(id)}/${side}/${encodePath(path)}${query}${query ? '&' : '?'}text`, signal)
}

export const SIDE_NAMES: Record<EffectSide, LocalizedText> = {
  files: bothOf(effectsApiCopy, 'code'),
  originals: bothOf(effectsApiCopy, 'originals'),
}

export function effectFiles(
  id: string,
  side: EffectSide,
  files: readonly EffectFile[],
  which: EffectWhich,
  stamp: number | string,
): FileSource {
  return {
    key: `effect:${id}:${side}:${JSON.stringify(which)}:${stamp}`,
    name: localized(SIDE_NAMES[side]),
    list: async () => ({ ok: true, files: files.map(({ path, size, kind }) => ({ path, size, kind })) }),
    text: (path, signal) => fetchEffectText(id, side, path, which, signal),
    url: (path) => effectFileUrl(id, side, path, which),
  }
}

export const createEffectDraft = (body: EffectCreateBody) =>
  sendJson<EffectDraftResult & { skipped?: { path: string; reason: string }[] }>('POST', 'api/effect-drafts', body)

export const addEffectOriginal = (id: string, file: File, onProgress: (share: number) => void) =>
  uploadFile<EffectDraftResult & { skipped?: { path: string; reason: string }[] }>(
    `${draftPath(id)}/originals?name=${encodeURIComponent(file.name)}`,
    file,
    onProgress,
  )

export const fetchEffectDraft = (id: string, signal?: AbortSignal) => getJson<EffectDraftResult>(draftPath(id), signal)

export const discardEffectDraft = (id: string) => sendJson<{ ok: boolean }>('DELETE', draftPath(id))

export const setEffectThread = (id: string, thread: EffectThread) =>
  sendJson<EffectDraftResult>('PUT', `${draftPath(id)}/thread`, {
    threadId: thread.id,
    title: thread.title,
    link: thread.link,
  })

export const fetchEffectThread = (id: string, signal?: AbortSignal) =>
  getJson<CurationThreadResult>(`${draftPath(id)}/thread`, signal)
