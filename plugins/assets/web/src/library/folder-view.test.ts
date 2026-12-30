import { describe, expect, it } from 'vitest'
import { childFolders, crumbsOf, diskPath, folderWithin, parentFolder, stripShown } from './folder-view'
import { splitFolderName, splitLastFolder, splitTail } from './kept-tail'

const folder = (source: string, path: string) => ({ source, path, root: '', count: 1 })
const folders = [
  folder('a', '工程'),
  folder('a', '工程/实拍'),
  folder('a', '工程/实拍/A机'),
  folder('a', '工程/实拍_备份'),
  folder('b', '工程'),
  folder('b', '工程/录音'),
]

describe('文件夹', () => {
  it('只列当前文件夹的直接下级，同名来源不混在一起', () => {
    const paths = (source: string | null, at: string | null) => childFolders(folders, source, at).map((f) => f.path)
    expect(paths(null, null)).toEqual(['工程', '工程'])
    expect(paths('a', '工程')).toEqual(['工程/实拍', '工程/实拍_备份'])
    expect(paths('b', '工程')).toEqual(['工程/录音'])
    expect(paths('a', '工程/实拍/A机')).toEqual([])
  })

  it('路径逐级可点，最上一级再往上是全部素材', () => {
    expect(crumbsOf('工程/实拍/A机').map(({ path }) => path)).toEqual(['工程', '工程/实拍', '工程/实拍/A机'])
    expect(parentFolder('工程/实拍')).toBe('工程')
    expect(parentFolder('工程')).toBeNull()
  })

  it('卡片上的路径从当前文件夹往下写', () => {
    expect(folderWithin('工程/实拍/A机/1.mp4', '工程')).toBe('实拍/A机')
    expect(folderWithin('工程/实拍/1.mp4', '工程/实拍')).toBe('')
    expect(folderWithin('工程/实拍_备份/1.mp4', '工程/实拍')).toBe('工程/实拍_备份')
    expect(folderWithin('工程/实拍/1.mp4', null)).toBe('工程/实拍')
  })

  it('提示里写磁盘上的完整路径', () => {
    expect(diskPath({ root: '/data/工程', path: '工程/实拍/A机' })).toBe('/data/工程/实拍/A机')
    expect(diskPath({ root: '/data/工程', path: '工程' })).toBe('/data/工程')
  })

  it('超过两行时留一格给展开', () => {
    const many = [1, 2, 3, 4, 5]
    expect(stripShown(many, 2, false)).toEqual([1, 2, 3])
    expect(stripShown(many, 2, true)).toEqual(many)
    expect(stripShown(many.slice(0, 4), 2, false)).toHaveLength(4)
  })
})

describe('长名字', () => {
  it('同名前缀的截图保留独立编号和扩展名', () => {
    const name = 'Offline workflow - screenshot 32.png'
    expect(splitTail(name)).toEqual(['Offline workflow - screenshot ', '32.png'])
  })

  it('短名不拆，长名留住结尾，表情不拆坏', () => {
    expect(splitTail('C0001.MP4')).toEqual(['C0001.MP4', ''])
    const long = '录屏 2026-12-15 设置页 final_v3.mp4'
    expect(splitTail(long).join('')).toBe(long)
    expect(splitTail(long)[1]).toBe('final_v3.mp4')
    expect(splitFolderName('2026-12-08_第一次录制')[1]).toBe('')
    expect(splitFolderName('2026-12-20_城市夜景混剪_摄影组A')[1]).toBe('影组A')
    expect(splitTail('🎬'.repeat(20))[1]).toBe('🎬'.repeat(6))
    expect(splitLastFolder('工程/实拍/A机')).toEqual(['工程/实拍', '/A机'])
  })
})
