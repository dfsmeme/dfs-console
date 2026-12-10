import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import { openDatabase } from './db.ts'
import { LibraryClient, StylesClient } from './host-client.ts'
import { Service } from './service.ts'
import { planTakes, type TranscriptSentence } from './take-migration.ts'

const { values } = parseArgs({
  options: {
    db: { type: 'string' },
    project: { type: 'string' },
    asset: { type: 'string' },
    transcript: { type: 'string' },
    backup: { type: 'string' },
    apply: { type: 'boolean', default: false },
  },
})
const { db: file, project, asset, transcript, backup } = values
if (!file || !project || !asset || !transcript || (values.apply && !backup)) {
  console.error(
    '用法：tsx server/take-migration-cli.ts --db <storyboard.db> --project <项目 ID> --asset <录音的素材 ID> --transcript <转写缓存 JSON> [--apply --backup <备份文件>]',
  )
  process.exit(2)
}
const sentences = (JSON.parse(readFileSync(transcript, 'utf8')) as { sentences: TranscriptSentence[] }).sentences
const db = openDatabase(file)
const host = { hostUrl: null, token: null }
const service = new Service({
  projectDir: tmpdir(),
  projectId: project,
  db,
  library: new LibraryClient(host),
  styles: new StylesClient(host),
  snapshots: {
    available: false,
    take: () => Promise.reject(new Error('迁移时不截图')),
    close: () => Promise.resolve(),
  },
})
const plan = planTakes(service.board, asset, sentences)
const list = (title: string, items: string[]) =>
  console.log(`\n${title}（${items.length}）${items.map((item) => `\n- ${item}`).join('')}`)
console.log(`要改 ${plan.panels} 条粗分镜，${plan.lines} 句写上录音段`)
list('拆开的句子', plan.split)
list('对不上的句子', plan.misses)
list('没用上的录音片段', plan.unused)
list('录音段里有多余的话（要拼接就拆句）', plan.extra)
if (!values.apply) {
  console.log('\n只是预演；加 --apply --backup <文件> 才写')
  process.exit(0)
}
db.exec(`VACUUM INTO '${(backup as string).replaceAll("'", "''")}'`)
console.log(`\n已备份到 ${backup}`)
const result = service.write('', plan.ops, '迁移：口播的录音段（0110）')
if (!result.ok) {
  console.error(`没写成：${result.error}`)
  process.exit(1)
}
const board = service.board
const left = board.panels.flatMap((panel) =>
  panel.materials.filter((material) => material.ref?.kind === 'asset' && material.ref.assetId === asset),
)
console.log(`已写入；表上还关联着这段录音的素材 ${left.length} 个`)
db.close()
