import { LANGUAGES } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { RELEASE_BUILD, REMOTION_ENGINE } from '../../../shared/edition'
import { ABOUT_COPY, filterPackages, licenseParagraphs } from './about'

describe('关于', () => {
  it('隐私写明联网做什么、连哪里，两种语言条数一样，发布版不提 Remotion', () => {
    expect(ABOUT_COPY.zh.network.length).toBe(ABOUT_COPY.en.network.length)
    for (const language of LANGUAGES) {
      expect(ABOUT_COPY[language].edition.personal.includes('main')).toBe(import.meta.env.MODE === 'main')
      const text = ABOUT_COPY[language].network.join('\n')
      for (const host of [
        'downloads.claude.ai',
        'releases.openai.com',
        'auth.openai.com',
        'api.openai.com',
        'registry.npmjs.org',
        'storage.googleapis.com',
        'github.com/k2-fsa/sherpa-onnx',
      ]) {
        expect(text).toContain(host)
      }
      expect(text.includes('remotion.media')).toBe(REMOTION_ENGINE)
      expect(text.includes('dfsmeme/dfs-console')).toBe(RELEASE_BUILD)
      expect(text).not.toContain('api.github.com')
    }
  })

  it('"关于"单独写明的第三方：GSAP、SenseVoice-Small，带 Remotion 的构建加 Remotion，两种语言一致', () => {
    for (const language of LANGUAGES) {
      expect(ABOUT_COPY[language].noticed.map((entry) => entry.id)).toEqual(
        REMOTION_ENGINE ? ['gsap', 'sensevoice', 'remotion'] : ['gsap', 'sensevoice'],
      )
      for (const entry of ABOUT_COPY[language].noticed) expect(entry.links.length).toBeGreaterThan(0)
    }
  })

  it('第三方列表按名字、版本或许可筛选', () => {
    const packages = [
      { name: 'react', version: '19.2.0', license: 'MIT', url: '' },
      { name: 'sherpa-onnx-node', version: '2.0.3', license: 'Apache-2.0', url: '' },
      { name: 'mystery', version: '1.0.0', license: null, url: '' },
    ]
    expect(filterPackages(packages, '').length).toBe(3)
    expect(filterPackages(packages, 'apache').map((entry) => entry.name)).toEqual(['sherpa-onnx-node'])
    expect(filterPackages(packages, 'REACT mit').map((entry) => entry.name)).toEqual(['react'])
  })

  it('许可全文按空行分段、段内换行接起来', () => {
    expect(licenseParagraphs('MIT License\n\nCopyright (c) 2026 tim\n\nPermission is\ngranted.\n')).toEqual([
      'MIT License',
      'Copyright (c) 2026 tim',
      'Permission is granted.',
    ])
  })
})
