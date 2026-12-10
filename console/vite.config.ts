import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { RELEASE_MODE, releaseDefine } from './scripts/edition.ts'
import {
  productVersion,
  THIRD_PARTY_FILE,
  thirdPartyFile,
  workspacePackages,
  workspaceProjects,
} from './scripts/third-party.ts'

const webDir = fileURLToPath(new URL('./web', import.meta.url))
const repoDir = fileURLToPath(new URL('../', import.meta.url))

function thirdPartyList(release: boolean): Plugin {
  const generate = () =>
    `${JSON.stringify(
      thirdPartyFile({
        version: productVersion(repoDir),
        release,
        source: 'workspace',
        packages: workspacePackages(workspaceProjects(repoDir), release),
      }),
      null,
      2,
    )}\n`
  return {
    name: 'dfs-third-party',
    configureServer(server) {
      server.middlewares.use(`/${THIRD_PARTY_FILE}`, (_req, res) => {
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.end(generate())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: THIRD_PARTY_FILE, source: generate() })
    },
  }
}

export default defineConfig(({ mode }) => ({
  root: webDir,
  plugins: [react(), tailwindcss(), thirdPartyList(mode === RELEASE_MODE)],
  define: releaseDefine(mode === RELEASE_MODE),
  optimizeDeps: { entries: ['src/**/*.{ts,tsx}'] },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./web/src', import.meta.url)) },
  },
  build: {
    outDir: fileURLToPath(new URL(mode === RELEASE_MODE ? './dist-release/web' : './dist', import.meta.url)),
    emptyOutDir: true,
  },
}))
