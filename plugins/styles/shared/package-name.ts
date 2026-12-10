import { copyOf, STYLE_NAME_LIMIT } from '@dfs/contracts'
import { packageNameCopy } from './copy/package-name.ts'

export const DEFAULT_STYLE_NAME = (): string => copyOf(packageNameCopy).newStyle

export function nameFromFile(fileName: string) {
  const base = fileName
    .replace(/^.*[\\/]/, '')
    .replace(/\.zip$/i, '')
    .trim()
  return base.slice(0, STYLE_NAME_LIMIT) || DEFAULT_STYLE_NAME()
}
