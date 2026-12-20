import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

export interface VideoConfig {
  id: string
  width: number
  height: number
  fps: number
  durationInFrames: number
}

interface WebpackConfig {
  plugins?: unknown[]
  entry?: unknown
}

export interface Bundler {
  bundle(options: {
    entryPoint: string
    outDir: string
    publicDir: string
    rootDir: string
    enableCaching: boolean
    symlinkPublicDir?: boolean
    onProgress: () => void
    webpackOverride: (config: WebpackConfig) => WebpackConfig
  }): Promise<string>
}

export function projectRemotion<T>(dir: string, read: (load: NodeJS.Require) => T) {
  for (const anchor of ['node_modules/@remotion/cli/package.json', 'package.json']) {
    try {
      const result = read(createRequire(realpathSync(path.join(dir, anchor))))
      if (result !== null) return result
    } catch {}
  }
  return null
}

export async function bundleProject(
  bundler: Bundler,
  rootDir: string,
  outDir: string,
  options: { entryFile: string; publicDir: string; webpackCacheDir: string },
  preview?: { probeFile: string | null; captureErrors: unknown },
) {
  const cacheDirectory = {
    apply(compiler: { options: { cache?: unknown } }) {
      const cache = compiler.options.cache
      if (cache && typeof cache === 'object') Object.assign(cache, { cacheDirectory: options.webpackCacheDir })
    },
  }
  try {
    return await bundler.bundle({
      entryPoint: options.entryFile,
      outDir,
      publicDir: options.publicDir,
      rootDir,
      enableCaching: true,
      symlinkPublicDir: !!preview,
      onProgress: () => {},
      webpackOverride(config) {
        const plugins = [...(config.plugins ?? []), cacheDirectory]
        if (preview) plugins.push(preview.captureErrors)
        const entry = config.entry
        if (preview?.probeFile && (Array.isArray(entry) || typeof entry === 'string')) {
          return { ...config, plugins, entry: [preview.probeFile, ...(Array.isArray(entry) ? entry : [entry])] }
        }
        return { ...config, plugins }
      },
    })
  } finally {
    process.chdir(rootDir)
  }
}
