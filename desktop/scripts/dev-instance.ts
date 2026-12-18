import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { location } from './dev-files.ts'
import { type DevelopmentBuild, openDevelopment } from './dev-sync.ts'
import { ActivationError, instanceOf, pruneBuilds, workbench } from './dev-workbench.ts'

const {
  values: { root, source, 'public-key': publicKey, name },
} = parseArgs({
  options: {
    root: { type: 'string' },
    source: { type: 'string' },
    'public-key': { type: 'string' },
    name: { type: 'string' },
  },
})
if (!root || (source !== undefined) !== (publicKey !== undefined))
  throw new Error('dfs-development.cjs --root <path> [--name <name> --source <path> --public-key <base64>]')
const local = location(root)
const sync = openDevelopment({ root: local, source, publicKey, target: 'server' })
const input = createInterface({ input: process.stdin, terminal: false })
let stopped = false
let exiting = false
let retry = false
function stop() {
  if (stopped) return
  stopped = true
  sync.stop()
  console.log('Development sync stopped. Ctrl+C to exit.')
}
function exit() {
  exiting = true
  stop()
}
process.on('SIGINT', exit)
process.on('SIGTERM', exit)
input.on('line', (line) => {
  if (line.trim() === 'stop') stop()
  if (line.trim() === 'quit') exit()
  if (line.trim() === 'retry') retry = true
})

async function run(root: string) {
  const instance = await instanceOf(root, name)
  let current = sync.current()
  const server = await workbench(instance, current)
  const report = (build: DevelopmentBuild) =>
    console.log(
      instance.name,
      build.version,
      'pid',
      server.pid(),
      `http://127.0.0.1:${instance.port}`,
      build.changed.length,
      'changed',
    )
  if (current) report(current)
  console.log('Type stop to disconnect, retry to try a failed build again, quit to shut down when idle.')
  let failed = ''
  let lastError = ''
  try {
    while (!exiting) {
      if (!stopped) {
        try {
          const next = await sync.sync(async (next, previous) => {
            if (next.version === failed && !retry) throw new Error('Waiting for a newer version or retry')
            retry = false
            try {
              return await server.activate(next, previous)
            } catch (error) {
              if (error instanceof ActivationError) failed = next.version
              throw error
            }
          })
          await server.commit()
          if (current?.version !== next.version) {
            report(next)
            pruneBuilds(root, [next.dir, server.dir() ?? '', current?.dir ?? ''])
          }
          current = next
          lastError = ''
        } catch (error) {
          if (!stopped && String(error) !== lastError) {
            lastError = String(error)
            console.error(String(error))
            if (current) report(current)
          }
        }
      }
      if (!server.alive() && (current || stopped)) {
        if (current) throw new Error('Development server stopped')
        break
      }
      if (!exiting) await delay(2500)
    }
  } finally {
    await server.finish()
  }
}

run(local)
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => {
    sync.stop()
    input.close()
  })
