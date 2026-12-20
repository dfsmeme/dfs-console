export const RELEASE_MODE = 'release'

export function editionDefine(mode: string): Record<string, string> {
  return {
    __DFS_RELEASE__: JSON.stringify(mode === RELEASE_MODE),
    __DFS_EDITION__: JSON.stringify(mode === RELEASE_MODE || mode === 'main' ? mode : 'personal'),
  }
}
