import { join } from 'node:path'
import { localized } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { loadPluginManifests } from '../plugins/manifests.ts'
import { CONSOLE_REPO } from '../testing.ts'
import { threadExamples } from './thread-examples.ts'

const stage = (id: string, order: number, more: object = {}) => ({ id, name: id, summary: id, order, ...more })

describe('空对话的例句', () => {
  it('按环节的先后列带例句的环节，跳过引擎用不到的，带所属插件的图标', () => {
    const examples = threadExamples(
      [
        {
          id: 'editor',
          name: '剪辑',
          icon: 'clapperboard',
          stages: [stage('edit', 40, { example: '改一处', engines: ['hyperframes'] }), stage('render', 50)],
        },
        {
          id: 'storyboard',
          name: '分镜',
          stages: [
            stage('rough', 10, { example: '拆一下' }),
            stage('animatic', 30, { example: '做样片', engines: ['remotion'] }),
          ],
        },
      ],
      'hyperframes',
    )
    expect(examples).toEqual([
      { stage: 'rough', plugin: 'storyboard', icon: null, name: 'rough', text: '拆一下' },
      { stage: 'edit', plugin: 'editor', icon: 'clapperboard', name: 'edit', text: '改一处' },
    ])
  })

  it('没有插件写例句时一条都没有', () => {
    expect(threadExamples([{ id: 'editor', name: '剪辑', stages: [stage('edit', 40)] }], null)).toEqual([])
  })

  it('仓库里的插件：有工程时四步（出片不写），没有工程时只剩分镜的两步；不提引擎专有的说法', () => {
    const manifests = loadPluginManifests([join(CONSOLE_REPO, 'plugins')]).plugins.map((plugin) => plugin.manifest)
    for (const engine of ['hyperframes', 'remotion'] as const) {
      const examples = threadExamples(manifests, engine)
      expect(examples.map((example) => example.stage)).toEqual(['rough', 'design', 'animatic', 'edit'])
      for (const example of examples) {
        expect(example.icon).toBe(manifests.find((manifest) => manifest.id === example.plugin)?.icon)
        for (const language of ['zh', 'en'] as const)
          expect(localized(example.text, language)).not.toMatch(/合成|composition|Remotion|HyperFrames/i)
      }
    }
    expect(threadExamples(manifests, null).map((example) => example.stage)).toEqual(['rough', 'design'])
  })
})
