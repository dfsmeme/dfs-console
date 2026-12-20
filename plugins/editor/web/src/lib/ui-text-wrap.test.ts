import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const own = globSync('**/*.{ts,tsx,css}', { cwd: root, exclude: ['**/*.test.ts'] })

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

describe('说明文字按顺序折行', () => {
  it('自己的代码和样式里不用平衡折行', () => {
    expect(own.length).toBeGreaterThan(20)
    for (const path of own) {
      const source = readFileSync(join(root, path), 'utf8')
      expect(withoutComments(source), path).not.toMatch(
        /\btext-(balance|pretty)\b|text-wrap(-style)?:\s*(balance|pretty)/,
      )
    }
  })
})
