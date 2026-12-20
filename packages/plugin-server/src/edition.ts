declare const __DFS_RELEASE__: boolean | undefined

export const REMOTION_ENGINE = typeof __DFS_RELEASE__ === 'undefined' || !__DFS_RELEASE__
