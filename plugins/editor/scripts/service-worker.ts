import path from 'node:path'
import { build, type Plugin, type Rolldown } from 'vite'
import { SERVICE_WORKER_PATH } from '../shared/local-cache.ts'

export async function bundleServiceWorker(editorDir: string) {
  const output = await build({
    configFile: false,
    root: editorDir,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false,
      minify: true,
      target: 'es2022',
      copyPublicDir: false,
      rolldownOptions: {
        input: path.join(editorDir, 'web/sw/main.ts'),
        output: { format: 'iife', entryFileNames: SERVICE_WORKER_PATH },
      },
    },
  })
  const [chunk] = (output as Rolldown.RolldownOutput).output
  return chunk.code
}

export function serviceWorkerFile(editorDir: string): Plugin {
  return {
    name: 'editor:service-worker-file',
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: SERVICE_WORKER_PATH, source: await bundleServiceWorker(editorDir) })
    },
  }
}
