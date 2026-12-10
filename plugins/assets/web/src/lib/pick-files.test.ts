import { describe, expect, it } from 'vitest'
import { droppedEntries, isHiddenPath, pickedFromEntries, pickedFromInput } from './pick-files'

function fileAt(relative: string) {
  const name = relative.slice(relative.lastIndexOf('/') + 1)
  const file = new File(['x'], name)
  Object.defineProperty(file, 'webkitRelativePath', { value: relative })
  return file
}

function fileEntry(name: string) {
  return { name, isFile: true, isDirectory: false, file: (done: (file: File) => void) => done(new File(['x'], name)) }
}

function dirEntry(name: string, children: unknown[]) {
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      const batches = [children.slice(0, 1), children.slice(1), []]
      return { readEntries: (done: (entries: unknown[]) => void) => done(batches.shift() ?? []) }
    },
  }
}

describe('选文件夹、拖文件夹', () => {
  it('选文件夹：每个文件带上在文件夹里的路径，跳过点开头的；单选的文件没有路径', () => {
    const picked = pickedFromInput([fileAt('录屏/01_导入.mp4'), fileAt('录屏/.DS_Store'), fileAt('录屏/.git/x')])
    expect(picked.map((entry) => entry.folderPath)).toEqual(['录屏/01_导入.mp4'])
    expect(pickedFromInput([new File(['x'], 'a.png')])).toMatchObject([{ folderPath: null }])
    expect(isHiddenPath('a/.b/c')).toBe(true)
  })

  it('拖进来：文件夹一层层读完（分批读），空文件夹不出现，按名字排；直接拖的文件没有路径', async () => {
    const tree = [
      dirEntry('录屏', [
        fileEntry('02_生成.mp4'),
        fileEntry('01_导入.mp4'),
        dirEntry('空的', []),
        fileEntry('.DS_Store'),
      ]),
      fileEntry('参考.png'),
    ]
    const picked = await pickedFromEntries(tree as unknown as FileSystemEntry[])
    expect(picked.map((entry) => [entry.file.name, entry.folderPath])).toEqual([
      ['01_导入.mp4', '录屏/01_导入.mp4'],
      ['02_生成.mp4', '录屏/02_生成.mp4'],
      ['参考.png', null],
    ])
  })

  it('浏览器给不了条目时退回普通的文件列表', () => {
    expect(droppedEntries(null)).toBeNull()
    const transfer = { items: [{ kind: 'file', webkitGetAsEntry: () => null }] } as unknown as DataTransfer
    expect(droppedEntries(transfer)).toBeNull()
  })
})
