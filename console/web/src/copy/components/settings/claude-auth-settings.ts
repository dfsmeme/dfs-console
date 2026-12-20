import { bilingual } from '@dfs/contracts'

export const claudeAuthSettingsCopy = bilingual({
  zh: {
    optional: (label: string | number | null | undefined) => `${label}（可空）`,
    savedReplace: '已保存，输入新值替换',
    deleteSaved: (label: string | number | null | undefined) => `删除保存的${label}`,
    signIn: '登录',
  },
  en: {
    optional: (label: string | number | null | undefined) => `${label} (optional)`,
    savedReplace: 'Saved. Enter a new value to replace it',
    deleteSaved: (label: string | number | null | undefined) => `Delete saved ${label}`,
    signIn: 'Sign in',
  },
})
