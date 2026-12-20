declare const __DFS_EDITION__: 'personal' | 'main' | 'release' | undefined

export const SOURCE_BUILD: boolean = typeof __DFS_EDITION__ === 'undefined'

export const RELEASE_BUILD: boolean = typeof __DFS_EDITION__ !== 'undefined' && __DFS_EDITION__ === 'release'

export const MAIN_BUILD: boolean = typeof __DFS_EDITION__ !== 'undefined' && __DFS_EDITION__ === 'main'

export const CLAUDE_SUBSCRIPTION: boolean = typeof __DFS_EDITION__ === 'undefined' || __DFS_EDITION__ === 'personal'

export const REMOTION_ENGINE: boolean = !RELEASE_BUILD
