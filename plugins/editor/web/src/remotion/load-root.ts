import { appUrl } from '@/lib/app-url'
import type { ProjectInfo } from '../../../shared/api'
import { getRegisteredRoot } from './internals'
import { setStaticBase } from './static-files'

export function importModule(url: string): Promise<unknown> {
  return import(url)
}

export async function loadRoot(project: ProjectInfo, original: boolean) {
  setStaticBase(project, original)
  const entryUrl = appUrl(project.entryPath)
  await import(entryUrl)
  return getRegisteredRoot()
}
