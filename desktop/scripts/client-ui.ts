import { copyFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { BuildOptions } from 'esbuild'

export const desktopDir = join(import.meta.dirname, '..')
export const staticFiles = ['index.html', 'app.css'].map((file) => join(desktopDir, 'src/ui', file))

export function clientUi(dir: string): BuildOptions {
  return {
    absWorkingDir: desktopDir,
    bundle: true,
    minifySyntax: true,
    legalComments: 'none',
    entryPoints: ['src/ui/app.ts'],
    outfile: join(dir, 'ui/app.js'),
    platform: 'browser',
    format: 'iife',
    target: 'chrome140',
  }
}

export function copyUi(dir: string) {
  for (const file of staticFiles) copyFileSync(file, join(desktopDir, dir, 'ui', basename(file)))
}
