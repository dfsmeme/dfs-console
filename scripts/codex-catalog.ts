import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { HILL_CLIMB_PREPARE, HILL_CLIMB_REVIEW, HILL_CLIMB_STATUS } from '../console/server/climbs/mcp.ts'
import { CODEX_TOOLS } from '../console/server/codex-plugin/allowed.ts'
import { toolsFor as orchestrator } from '../console/server/orchestrator/mcp.ts'
import { withAgentLanguage } from '../packages/plugin-server/src/agent-language.ts'
import { toolsFor as assets } from '../plugins/assets/server/mcp.ts'
import { checkTool } from '../plugins/editor/server/checks/tool.ts'
import { editToolsList } from '../plugins/editor/server/edit/tools.ts'
import { jianyingTool } from '../plugins/editor/server/jianying/tools.ts'
import { addAssetTool, grabTool } from '../plugins/editor/server/mcp.ts'
import { publishingToolsList } from '../plugins/editor/server/publishing/tools.ts'
import { renderToolsList } from '../plugins/editor/server/renders/tools.ts'
import { toolsFor as shotlist } from '../plugins/shotlist/server/mcp.ts'
import { toolsFor as storyboard } from '../plugins/storyboard/server/mcp.ts'
import { toolsFor as styles } from '../plugins/styles/server/mcp.ts'
import { listTools as topics } from '../plugins/topics/server/mcp.ts'

const DEFAULT_IMAGE_SIDE = 960
const root = resolve(import.meta.dirname, '..')
const file = join(root, 'console/server/codex-plugin/catalog.json')

interface Listed {
  name: string
  title?: string
  description?: string
  inputSchema: unknown
  annotations?: unknown
}

const lists: Record<string, () => Listed[]> = {
  assets,
  storyboard,
  shotlist,
  styles,
  topics,
  editor: () => [
    grabTool(DEFAULT_IMAGE_SIDE),
    addAssetTool([]),
    checkTool(),
    ...renderToolsList(),
    ...editToolsList(),
    ...publishingToolsList(),
    jianyingTool(),
  ],
}

function listed(language: 'zh' | 'en') {
  return withAgentLanguage(language, () => {
    const all = new Map(
      Object.entries(lists).flatMap(([plugin, list]) =>
        list().map((tool) => [`${plugin}/${tool.name}`, tool] as const),
      ),
    )
    return Object.fromEntries(
      Object.entries(CODEX_TOOLS).map(([name, { plugin, tool, writes }]) => {
        const found = all.get(`${plugin}/${tool}`)
        if (!found) throw new Error(`${plugin}/${tool}`)
        const { title, description, inputSchema, annotations } = found
        if ((annotations as { readOnlyHint?: boolean } | undefined)?.readOnlyHint === writes)
          throw new Error(`${name}: readOnlyHint`)
        return [name, { title, description, inputSchema, annotations }]
      }),
    )
  })
}

function absent() {
  const taken = new Set(Object.values(CODEX_TOOLS).map(({ plugin, tool }) => `${plugin}/${tool}`))
  const own = Object.entries(lists).flatMap(([plugin, list]) =>
    list().flatMap(({ name }) => (name.includes('_') && !taken.has(`${plugin}/${name}`) ? [name] : [])),
  )
  const console = [
    ...orchestrator(true).map(({ name }) => name),
    HILL_CLIMB_PREPARE,
    HILL_CLIMB_STATUS,
    HILL_CLIMB_REVIEW,
  ]
  return [...new Set([...own, ...console])].filter((name) => !Object.hasOwn(CODEX_TOOLS, name)).sort()
}

const text = `${JSON.stringify({ absent: absent(), zh: listed('zh'), en: listed('en') })}\n`
const { stdout, stderr, status } = spawnSync(
  join(root, 'node_modules/.bin/biome'),
  ['format', `--stdin-file-path=${file}`],
  {
    cwd: root,
    input: text,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  },
)
if (status) throw new Error(stderr)
if (!process.argv.includes('--check')) writeFileSync(file, stdout)
else if (!existsSync(file) || readFileSync(file, 'utf8') !== stdout) {
  console.error('catalog.json 过期，运行 node scripts/codex-catalog.ts')
  process.exit(1)
}
