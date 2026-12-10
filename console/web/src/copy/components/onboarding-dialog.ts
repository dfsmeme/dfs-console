import { bilingual } from '@dfs/contracts'

export const onboardingDialogCopy = bilingual({
  zh: {
    welcome: '欢迎使用工作台',
    checking: '正在检查这台电脑',
    noInstall: '。工作台不替你安装，以后在"设置 ›上手检查"里随时能看。',
    recheck: '重新检查',
    start: '开始使用',
  },
  en: {
    welcome: 'Welcome to the console',
    checking: 'Checking this computer',
    noInstall:
      '. The console doesn\'t install anything for you. You can check again anytime in "Settings › Onboarding checks".',
    recheck: 'Check again',
    start: 'Get started',
  },
})
