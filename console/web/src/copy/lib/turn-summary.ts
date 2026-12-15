import { bilingual } from '@dfs/contracts'

function counted(name: string) {
  return (name === '分镜' ? '个' : '条') + name
}

export const turnSummaryCopy = bilingual({
  zh: {
    added: (added: number, name: string) => `添加 ${added} ${counted(name)}`,
    changed: (changed: number, name: string) => `修改 ${changed} ${counted(name)}`,
    removed: (removed: number, name: string) => `删除 ${removed} ${counted(name)}`,
    built: (built: number, name: string) => `标记 ${built} ${counted(name)}已制作`,
    reordered: (name: string | number | null | undefined) => `调整${name}顺序`,
    board: (name: string | number | null | undefined) => `修改整份${name}的风格和画幅`,
    sep: '，',
    changedName: (name: string | number | null | undefined) => `修改${name}`,
    files: (files: number) => `修改 ${files} 个文件`,
  },
  en: {
    added: (added: number, name: string) => `Added ${added} ${name}`,
    changed: (changed: number, name: string) => `Changed ${changed} ${name}`,
    removed: (removed: number, name: string) => `Removed ${removed} ${name}`,
    built: (built: number, name: string) => `Marked ${built} ${name} as built`,
    reordered: (name: string | number | null | undefined) => `Reordered ${name}`,
    board: (name: string | number | null | undefined) => `Changed the style and orientation of the whole ${name}`,
    sep: ', ',
    changedName: (name: string | number | null | undefined) => `Changed ${name}`,
    files: (files: number) => `Changed ${files} ${files === 1 ? 'file' : 'files'}`,
  },
})
