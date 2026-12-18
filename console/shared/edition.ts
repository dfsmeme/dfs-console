declare const __DFS_RELEASE__: boolean | undefined

export const SOURCE_BUILD: boolean = typeof __DFS_RELEASE__ === 'undefined'

export const RELEASE_BUILD: boolean = typeof __DFS_RELEASE__ !== 'undefined' && __DFS_RELEASE__ === true

export const CLAUDE_SUBSCRIPTION: boolean = typeof __DFS_RELEASE__ === 'undefined' || __DFS_RELEASE__ !== true

export const REMOTION_ENGINE: boolean = typeof __DFS_RELEASE__ === 'undefined' || __DFS_RELEASE__ !== true
