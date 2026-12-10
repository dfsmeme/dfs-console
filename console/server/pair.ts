import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { copyOf, envLanguage, setAmbientLanguage } from '@dfs/contracts'
import { CONSOLE_SETTINGS } from '../shared/api.ts'
import { loadConfig } from './config.ts'
import { consoleLanguage, defineConsoleSettings, settleProjectsDirDefault } from './console-settings.ts'
import { pairCopy } from './copy/pair.ts'
import { CONSOLE_DB_FILE, prepareDataDir } from './db.ts'
import { migrateLegacyHome } from './home.ts'
import { issuePairingCode } from './pairing-codes.ts'
import { formatPairingLink, pairingUrl } from './pairing-links.ts'
import { Settings } from './settings.ts'
import { readTailnet, TAILNET_OFF_NOTE } from './tailnet.ts'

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
const { code } = issuePairingCode(db)
db.close()

const lines = [copyOf(pairCopy).header, '']
lines.push(formatPairingLink(copyOf(pairCopy).local, pairingUrl(`http://${config.host}:${config.port}`, code)))
const tailnet = await readTailnet(tailnetEnabled, config.port)
if (!tailnet) lines.push(TAILNET_OFF_NOTE())
else if (!tailnet.ok) lines.push(copyOf(pairCopy).tailnet(tailnet.message))
else if (!tailnet.published) lines.push(copyOf(pairCopy).tailnetPending)
else lines.push(formatPairingLink('tailnet', pairingUrl(tailnet.url, code)))
console.log(lines.join('\n'))
