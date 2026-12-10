import { copyOf } from '@dfs/contracts'
import { editionCopy } from './copy/edition.ts'

declare const __DFS_RELEASE__: boolean | undefined

export const RELEASE_BUILD: boolean = typeof __DFS_RELEASE__ !== 'undefined' && __DFS_RELEASE__ === true

export const REMOTION_ENGINE: boolean = typeof __DFS_RELEASE__ === 'undefined' || __DFS_RELEASE__ !== true

export const RELEASE_MODE = 'release'

export const RELEASE_FLAG = '__DFS_RELEASE__'

export const NO_REMOTION_PROJECT = (): string => copyOf(editionCopy).remotionProject

export const NO_REMOTION_CHOICE = (): string => copyOf(editionCopy).hyperframesOnly
