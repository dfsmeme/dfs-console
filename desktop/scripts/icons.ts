import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const resources = new URL('../resources/', import.meta.url).pathname
const chrome = process.env.CHROME ?? 'google-chrome'

const ICONS = [
  { svg: 'icon.svg', png: 'icon.png', size: 512 },
  { svg: 'tray.svg', png: 'tray.png', size: 32 },
  { svg: 'tray.svg', png: 'tray@2x.png', size: 64 },
  { svg: 'trayTemplate.svg', png: 'trayTemplate.png', size: 18 },
  { svg: 'trayTemplate.svg', png: 'trayTemplate@2x.png', size: 36 },
]

const work = mkdtempSync(join(tmpdir(), 'dfs-icons-'))
try {
  for (const icon of ICONS) {
    const svg = readFileSync(join(resources, icon.svg), 'utf8')
    const page = join(work, `${icon.png}.html`)
    writeFileSync(
      page,
      `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${icon.size}px;height:${icon.size}px}</style>${svg}`,
    )
    execFileSync(chrome, [
      '--headless',
      '--disable-gpu',
      `--user-data-dir=${join(work, 'profile')}`,
      '--hide-scrollbars',
      '--default-background-color=00000000',
      `--window-size=${icon.size},${icon.size}`,
      `--screenshot=${join(resources, icon.png)}`,
      `file://${page}`,
    ])
    console.log(`${icon.png}（${icon.size}px）`)
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
