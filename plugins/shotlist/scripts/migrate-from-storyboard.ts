import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { DB_FILE, openDatabase } from '../server/db.ts'
import {
  type ProjectInfo,
  planMigration,
  readProjects,
  readStyles,
  removeShotList,
  writeShotList,
  writeStoryboard,
} from '../server/storyboard-migration.ts'

const USAGE = `用法：pnpm --filter @dfs/shotlist migrate [--home <工作台的数据目录>] [--project <项目 ID>]… [--apply]
不加 --apply 只预演、列出问题；--apply 先把分镜和镜头表两个库备份到 <home>/backups，再写。
先停掉工作台（或至少分镜、镜头表两个插件）再 --apply。只搬工作台项目列表里的项目；--project 只搬列出的几个。`

const { values } = parseArgs({
  options: {
    home: { type: 'string' },
    project: { type: 'string', multiple: true },
    apply: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
})
if (values.help) {
  console.log(USAGE)
  process.exit(0)
}
const home = path.resolve(values.home ?? process.env.DFS_CONSOLE_HOME ?? path.join(homedir(), '.dfs-console'))
const files = {
  console: path.join(home, 'console.db'),
  storyboard: path.join(home, 'data', 'storyboard', 'storyboard.db'),
  shotlist: path.join(home, 'data', 'shotlist', DB_FILE),
  styles: path.join(home, 'data', 'styles', 'style-library.db'),
}
for (const file of [files.console, files.storyboard])
  if (!existsSync(file)) {
    console.error(`找不到 ${file}\n${USAGE}`)
    process.exit(2)
  }

const now = Date.now()
const readOnly = (file: string) => new DatabaseSync(file, { readOnly: true })
const consoleDb = readOnly(files.console)
const listed = readProjects(consoleDb)
consoleDb.close()
const wanted = values.project?.length ? new Set(values.project) : null
const projects: ProjectInfo[] = listed.filter((project) => !wanted || wanted.has(project.id))
for (const id of wanted ?? [])
  if (!listed.some((project) => project.id === id)) console.log(`不搬 ${id}：不在工作台的项目列表里`)

const stylesDb = existsSync(files.styles) ? readOnly(files.styles) : null
const styles = readStyles(stylesDb)
stylesDb?.close()

const storyboard = values.apply ? new DatabaseSync(files.storyboard, { timeout: 5000 }) : readOnly(files.storyboard)
const plan = planMigration(storyboard, projects, styles, now)
const stored = storyboard.prepare('SELECT project_id FROM panel_boards').all() as { project_id: string }[]
const unlisted = stored.filter((row) => !listed.some((project) => project.id === row.project_id))

console.log(`分镜库：${files.storyboard}\n镜头表库：${files.shotlist}\n`)
for (const project of plan.projects) {
  const { counts } = project
  console.log(
    `要搬《${project.project.name}》（${project.project.id}）：分镜 ${counts.panels} 条，镜头 ${counts.shots} 个（没有口播的 ${counts.silent} 个），动效 ${counts.motions} 条，单条挂了风格的分镜 ${counts.styled} 条，历史 ${project.shotVersions.length} 版`,
  )
  for (const note of project.notes) console.log(`  - ${note}`)
  for (const problem of project.problems) console.log(`  ! ${problem}`)
}
for (const skipped of plan.skipped) console.log(`不搬 ${skipped.id}：${skipped.why}`)
for (const row of unlisted) console.log(`不搬 ${row.project_id}：不在工作台的项目列表里，分镜表照旧留着`)
const blocked = plan.projects.filter((project) => project.problems.length)
if (!values.apply) {
  console.log(`\n只是预演；${blocked.length ? '先处理上面标 ! 的问题，' : ''}加 --apply 才写`)
  process.exit(0)
}
if (blocked.length) {
  console.error('\n有标 ! 的问题，不写')
  process.exit(1)
}
if (!plan.projects.length) {
  console.log('\n没有要搬的')
  process.exit(0)
}

const backupDir = path.join(
  home,
  'backups',
  `before-shotlist-migration-${new Date(now).toISOString().replace(/[:.]/g, '-')}`,
)
mkdirSync(backupDir, { recursive: true })
const quoted = (file: string) => `'${file.replaceAll("'", "''")}'`
storyboard.exec(`VACUUM INTO ${quoted(path.join(backupDir, 'storyboard.db'))}`)
const shotlist = openDatabase(files.shotlist)
shotlist.exec(`VACUUM INTO ${quoted(path.join(backupDir, DB_FILE))}`)
console.log(`\n已备份到 ${backupDir}`)

let failed = false
for (const project of plan.projects) {
  const name = `《${project.project.name}》`
  try {
    writeShotList(shotlist, project, now)
  } catch (error) {
    console.error(`${name} 没搬：${(error as Error).message}`)
    failed = true
    continue
  }
  try {
    writeStoryboard(storyboard, project, now)
  } catch (error) {
    removeShotList(shotlist, project.project.id)
    console.error(`${name} 没搬（镜头表里的已撤掉）：${(error as Error).message}`)
    failed = true
    continue
  }
  console.log(`${name} 搬好了`)
}
shotlist.close()
storyboard.close()
process.exit(failed ? 1 : 0)
