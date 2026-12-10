import { homedir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { migrateOneEngine, planText } from '../server/one-engine-migration.ts'

const USAGE = `用法：pnpm migrate:one-engine [--home <工作台数据目录>] [--db <storyboard.db>] [--console-db <console.db>] [--apply] [--backup]
不加 --apply 只打印会改什么；--apply 真改，--backup 先在 storyboard.db 旁边存一份副本。改之前先停掉分镜插件。`

const { values } = parseArgs({
  options: {
    home: { type: 'string' },
    db: { type: 'string' },
    'console-db': { type: 'string' },
    apply: { type: 'boolean', default: false },
    backup: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
  strict: true,
})
if (values.help) {
  console.log(USAGE)
  process.exit(0)
}
if (values.apply && !values.backup) {
  console.error('真改时要带 --backup')
  process.exit(2)
}
const home = values.home ?? process.env.DFS_CONSOLE_HOME ?? path.join(homedir(), '.dfs-console')
const storyboardDb = values.db ?? path.join(home, 'data', 'storyboard', 'storyboard.db')
const consoleDb = values['console-db'] ?? path.join(home, 'console.db')
const result = migrateOneEngine({ storyboardDb, consoleDb, apply: values.apply, backup: values.backup })
console.log(`分镜库：${storyboardDb}\n工作台库：${consoleDb}`)
console.log(planText(result, values.apply))
