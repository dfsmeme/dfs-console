import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REMOTION_CODE_MARKERS } from './without-remotion.ts'

const distDir = fileURLToPath(new URL('../dist/', import.meta.url))
const leaked = readdirSync(distDir, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(js|html)$/.test(file))
  .flatMap((file) => {
    const text = readFileSync(join(distDir, file), 'utf8')
    return REMOTION_CODE_MARKERS.filter((marker) => text.includes(marker)).map((marker) => `${file}：${marker}`)
  })
const remotionDir = readdirSync(distDir).includes('remotion')
if (leaked.length || remotionDir) {
  console.error(
    `发布版的剪辑界面里还有 Remotion：\n${[...leaked, ...(remotionDir ? ['dist/remotion/ 还在'] : [])].join('\n')}`,
  )
  process.exit(1)
}
console.log('发布版的剪辑界面里没有 Remotion 的代码')
