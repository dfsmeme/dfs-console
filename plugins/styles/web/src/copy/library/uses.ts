import { bilingual } from '@dfs/contracts'

export const usesCopy = bilingual({
  zh: {
    library: '风格库',
    loading: '正在检查项目使用情况…',
    unanswered: (names: string) => `未能核实使用情况：${names}`,
    missing: (name: string) => `${name}（未安装）`,
    removed: '已移除的项目',
    unknown: '未知项目',
    withRole: (name: string, role: string) => `${name}（${role}）`,
    openFailed: '打开项目失败',
  },
  en: {
    library: 'Style library',
    loading: 'Checking project usage…',
    unanswered: (names: string) => `Couldn’t verify usage: ${names}`,
    missing: (name: string) => `${name} (not installed)`,
    removed: 'Removed project',
    unknown: 'Unknown project',
    withRole: (name: string, role: string) => `${name} (${role})`,
    openFailed: "Couldn't open the project",
  },
})
