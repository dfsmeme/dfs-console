import type { Plugin } from 'vite'

export const JSX_DEV_RUNTIME = 'react/jsx-dev-runtime'

export function isProjectImporter(importer: string | undefined, editorDir: string): importer is string {
  if (!importer || importer.startsWith('\0')) return false
  const file = importer.split('?')[0] ?? importer
  return !file.startsWith(editorDir) && !file.includes('/node_modules/')
}

export function sourceLocationsForProjectCode(editorDir: string, runtime: string): Plugin {
  return {
    name: 'editor:source-locations-for-project-code',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source !== JSX_DEV_RUNTIME || !isProjectImporter(importer, editorDir)) return null
      return runtime
    },
  }
}
