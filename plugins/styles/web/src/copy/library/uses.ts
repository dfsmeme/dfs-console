import { bilingual } from '@dfs/contracts'

export const usesCopy = bilingual({
  zh: {
    library: '风格库',
    loading: '正在查哪些项目在用',
    unanswered: (names: string) => `未查到：${names}`,
    missing: (name: string) => `${name}（未安装）`,
    removed: '已移除的项目',
    unknown: '未知项目',
    withRole: (name: string, role: string) => `${name}（${role}）`,
    openFailed: '打开项目失败',
  },
  en: {
    library: 'Style library',
    loading: 'Checking which projects use it',
    unanswered: (names: string) => `Not checked: ${names}`,
    missing: (name: string) => `${name} (not installed)`,
    removed: 'Removed project',
    unknown: 'Unknown project',
    withRole: (name: string, role: string) => `${name} (${role})`,
    openFailed: "Couldn't open the project",
  },
})
