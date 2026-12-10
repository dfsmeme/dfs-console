export const RELEASE_MODE = 'release'

export const RELEASE_FLAG = '__DFS_RELEASE__'

export function releaseDefine(release: boolean): Record<string, string> {
  return { [RELEASE_FLAG]: JSON.stringify(release) }
}
