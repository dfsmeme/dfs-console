import { copyOf, envLanguage, setAmbientLanguage } from '@dfs/contracts'
import { CONSOLE_SETTINGS } from '../shared/api.ts'
import { loadConfig } from './config.ts'
import { consoleLanguage, defineConsoleSettings, settleProjectsDirDefault } from './console-settings.ts'
import { callControl, controlTarget } from './control-socket.ts'
import { pairCopy } from './copy/pair.ts'
import { processAlive, readDataDirLock, takeDataLock } from './data-dir-lock.ts'
import { directOrigins } from './listener.ts'
import { openWorkspace } from './migration-start.ts'
import { takeNodeRuntime } from './node-runtime.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { formatPairingLinks } from './pairing-links.ts'
import { loadPluginManifests } from './plugins/manifests.ts'
import { reachability } from './reachability.ts'
import { Settings } from './settings.ts'
import { readTailnet } from './tailnet.ts'
import { tailscaleFound } from './tailscale.ts'

const config = loadConfig()
setAmbientLanguage(envLanguage(process.env))
const target = controlTarget(config.dataDir)
async function delegate() {
  const running = await callControl<{ text: string }>(target, '/pair')
  if (running.ok) {
    console.log(running.value.text)
    return true
  }
  if (running.reason === 'failed') throw new Error(copyOf(pairCopy).noControl(running.message))
  return false
}

async function pair() {
  if (await delegate()) return
  const holder = readDataDirLock(config.dataDir)
  if (holder && processAlive(holder.pid)) throw new Error(copyOf(pairCopy).noControl(target.path))
  const lock = takeDataLock(config.dataDir, config.port, 'service')
  try {
    if (await delegate()) return
    const { hadDatabase, opening, ready } = await openWorkspace(
      {
        config,
        lock,
        plugins: loadPluginManifests(config.pluginManifests).plugins,
        runtime: takeNodeRuntime(process.env),
        release: 'dev',
      },
      null,
      (moved) => console.log(copyOf(pairCopy).moved(moved)),
      false,
    )
    if (!opening.ok) throw new Error(opening.message)
    const db = opening.db
    try {
      ready()
      const existingInstall = settleProjectsDirDefault(db, hadDatabase)
      const settings = new Settings({ db })
      defineConsoleSettings(settings, { existingInstall, isolated: config.isolated })
      setAmbientLanguage(consoleLanguage(settings))
      const tailnetEnabled = config.tailscaleAllowed && settings.get(CONSOLE_SETTINGS.tailnet) === true
      const lanDirect = settings.get(CONSOLE_SETTINGS.lanDirect) === true
      const { code } = issuePairingCode(db)
      return { tailnetEnabled, lanDirect, code }
    } finally {
      db.close()
    }
  } finally {
    lock.release()
  }
}

try {
  const offline = await pair()
  if (offline) {
    const { tailnetEnabled, lanDirect, code } = offline
    const found = reachability({
      local: `http://${config.host}:${config.port}`,
      tailnet: await readTailnet(tailnetEnabled, config.port),
      tailscaleAllowed: config.tailscaleAllowed,
      tailscaleFound: tailscaleFound(),
      lan: lanDirect ? { kind: 'on' } : { kind: 'off' },
      direct: directOrigins(config.port),
    })
    console.log(formatPairingLinks(found, code, copyOf(pairCopy).header))
  }
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
