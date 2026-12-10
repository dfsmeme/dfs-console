import { bilingual } from '@dfs/contracts'

export const onboardingSettingsCopy = bilingual({
  zh: {
    description: (items: string | number | null | undefined) =>
      `${items}。工作台不替你安装，按说明装好后点"重新检查"。`,
    summary: '检查这台电脑上装了哪些工作台要用的程序',
    programs: '工作台要用的程序',
    recheck: '重新检查',
    checking: '正在检查…',
    projects: '项目',
  },
  en: {
    description: (items: string | number | null | undefined) =>
      `${items}. The console doesn't install anything for you. Install what's missing as described, then click "Check again".`,
    summary: 'Checks which programs the console needs are installed on this computer',
    programs: 'Programs the console needs',
    recheck: 'Check again',
    checking: 'Checking…',
    projects: 'Projects',
  },
})
