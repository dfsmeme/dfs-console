import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { context } from 'esbuild'
import { clientUi, copyUi, desktopDir, staticFiles } from './client-ui.ts'
import { CLIENT_FILES } from './dev-files.ts'
import { publishDevelopment } from './dev-source.ts'

const { values } = parseArgs({ options: { source: { type: 'string' }, state: { type: 'string' } } })
const { source, state } = values
if (!source || !state) throw new Error('watch:dev-client --source <absolute path> --state <absolute path>')
const dir = 'build/dev-ui'
const watcher = await context({
  ...clientUi(dir),
  plugins: [
    {
      name: 'development-client',
      setup(build) {
        build.onLoad({ filter: /[\\/]ui[\\/]app\.ts$/ }, ({ path }) => ({
          contents: readFileSync(path),
          loader: 'ts',
          watchFiles: staticFiles,
        }))
        build.onEnd(({ errors }) => {
          if (errors.length) return
          copyUi(dir)
          console.log(
            publishDevelopment({
              target: 'client',
              platform: 'client',
              dir: join(desktopDir, dir),
              source,
              state,
              paths: CLIENT_FILES,
            }),
          )
        })
      },
    },
  ],
})
await watcher.watch()
