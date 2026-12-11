import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { copyOf, envLanguage, setAmbientLanguage } from '@dfs/contracts'
import { CONSOLE_SETTINGS } from '../shared/api.ts'
import { loadConfig } from './config.ts'
import { consoleLanguage, defineConsoleSettings, settleProjectsDirDefault } from './console-settings.ts'
import { pairCopy } from './copy/pair.ts'
import { CONSOLE_DB_FILE, prepareDataDir } from './db.ts'
import { migrateLegacyHome } from './home.ts'
import { directOrigins } from './listener.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { formatPairingLinks } from './pairing-links.ts'
import { reachability } from './reachability.ts'
import { Settings } from './settings.ts'
import { readTailnet } from './tailnet.ts'

const config = loadConfig()
setAmbientLanguage(envLanguage(process.env))
for (const moved of migrateLegacyHome(config)) console.log(copyOf(pairCopy).moved(moved))
const hadDatabase = existsSync(join(config.dataDir, CONSOLE_DB_FILE))
const opening = prepareDataDir(config.dataDir)
if (!opening.ok) {
  console.error(opening.message)
  process.exit(1)
}
const db = opening.db
const existingInstall = settleProjectsDirDefault(db, hadDatabase)
const settings = new Settings({ db })
defineConsoleSettings(settings, { existingInstall })
setAmbientLanguage(consoleLanguage(settings))
const tailnetEnabled = config.tailscaleAllowed && settings.get(CONSOLE_SETTINGS.tailnet) === true
const lanDirect = settings.get(CONSOLE_SETTINGS.lanDirect) === true
const { code } = issuePairingCode(db)
db.close()

const found = reachability({
  local: `http://${config.host}:${config.port}`,
  tailnet: await readTailnet(tailnetEnabled, config.port),
  tailscaleAllowed: config.tailscaleAllowed,
  lan: lanDirect ? { kind: 'on' } : { kind: 'off' },
  direct: directOrigins(config.port),
})
console.log(formatPairingLinks(found, code, copyOf(pairCopy).header))
