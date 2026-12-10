import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import {
  draftFileUrl,
  type FileSide,
  fetchDraftFiles,
  fetchDraftText,
  fetchMaterials,
  fetchMaterialText,
  type MaterialsResult,
  materialUrl,
} from '@/lib/api'
import type { MaterialText } from '../../../shared/api'
import { fileSourceCopy } from '../copy/library/file-source'

export interface FileSource {
  key: string
  name: string
  list: (signal: AbortSignal) => Promise<MaterialsResult>
  text: (path: string, signal: AbortSignal) => Promise<MaterialText>
  url: (path: string) => string
}

export const SIDE_NAMES: Record<FileSide, LocalizedText> = {
  materials: bothOf(fileSourceCopy, 'materials'),
  originals: bothOf(fileSourceCopy, 'originals'),
}

export function styleFiles(id: string, side: FileSide, stamp: number): FileSource {
  return {
    key: `style:${id}:${side}:${stamp}`,
    name: localized(SIDE_NAMES[side]),
    list: (signal) => fetchMaterials(id, signal, side),
    text: (path, signal) => fetchMaterialText(id, path, signal, side),
    url: (path) => materialUrl(id, path, side),
  }
}

export function draftFiles(id: string, side: FileSide, stamp: number): FileSource {
  return {
    key: `draft:${id}:${side}:${stamp}`,
    name: side === 'materials' ? copyOf(fileSourceCopy).draftMaterials : localized(SIDE_NAMES[side]),
    list: (signal) => fetchDraftFiles(id, side, signal),
    text: (path, signal) => fetchDraftText(id, side, path, signal),
    url: (path) => draftFileUrl(id, side, path),
  }
}
