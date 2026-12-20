import { onTestFinished } from 'vitest'
import type { ImportResult } from '../shared/api.ts'
import { type AppDeps, createApp } from './app.ts'
import { Importer } from './importer.ts'
import { finishDraft, testLibrary } from './testing.ts'

export function testApp({
  threads,
  coverFrom = async () => null,
  thumb = () => ({ state: 'none' }),
  stages = { list: async () => ({ stages: [], error: null }) },
}: Partial<Pick<AppDeps, 'threads' | 'stages'> & AppDeps['media']> = {}) {
  const lib = testLibrary()
  onTestFinished(lib.cleanup)
  const { library, drafts } = lib
  const importer = new Importer(library, drafts, { coverFrom })
  const app = createApp({
    library,
    drafts,
    importer,
    media: { coverFrom, thumb },
    stages,
    shelf: lib.shelf,
    ...(threads ? { threads } : {}),
  })
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    (await app.request(`/${path}`, {
      method,
      ...(body === undefined
        ? { headers }
        : body instanceof Uint8Array
          ? { body: new Blob([body]), headers }
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }),
    })) as Response
  const json = async <T>(method: string, path: string, body?: unknown) =>
    (await (await call(method, path, body)).json()) as T
  const importZip = (zip: Buffer, name = '深色粒子风') =>
    json<ImportResult>('POST', `api/imports?name=${encodeURIComponent(name)}`, new Uint8Array(zip))
  const importedStyle = async (zip: Buffer, name?: string) => {
    const result = await importZip(zip, name)
    if (!result.ok || !('draft' in result)) throw new Error(result.ok ? '没有交给助手整理' : result.error)
    return { style: await finishDraft(drafts, result.draft.id), skipped: result.skipped }
  }
  return { lib, library, drafts, call, json, importZip, importedStyle }
}
