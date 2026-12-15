import { expect, it } from 'vitest'
import { shotLinks } from './shot-links'

it('列出一个分镜对应的全部镜头，写重叠的那一段，估的带 ≈，没有口播的写分镜名', () => {
  const shots = [
    {
      id: 's1',
      number: 1,
      panels: ['p1', 'p2'],
      voice: '先说\n再说',
      time: {
        start: 0,
        end: 4,
        estimated: true,
        spans: [
          { panel: 'p1', start: 0, end: 1 },
          { panel: 'p2', start: 1, end: 4 },
        ],
      },
      thumb: 'k=a&w=112',
    },
    { id: 's2', number: 2, panels: ['p2'], voice: '', time: null, thumb: null },
    { id: 's3', number: 3, panels: ['p3'], voice: '别的', time: null, thumb: null },
  ]
  const links = shotLinks(shots, [{ id: 'p2', name: '核心' }], new Set(['p2']))
  expect(links.map(({ thumb, ...link }) => [Boolean(thumb), link])).toEqual([
    [true, { id: 's1', code: 'S01', title: '先说 再说', range: '≈00:01–00:04', seconds: 3, mark: '≈' }],
    [false, { id: 's2', code: 'S02', title: '核心', range: '', seconds: null, mark: '' }],
  ])
})
