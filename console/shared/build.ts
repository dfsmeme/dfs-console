export const BUILD_META = 'dfs-build'
export const PLUGIN_API_META = 'dfs-plugin-api'
export const CONSOLE_API_VERSION = 1

export interface BuildApi {
  console: number
  plugins: Record<string, number>
}

export interface BuildInfo {
  build: string | null
  release: string | null
  api: BuildApi
}
