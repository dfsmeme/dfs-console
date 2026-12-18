import { bilingual } from '@dfs/contracts'

export const developmentCopy = bilingual({
  zh: {
    menu: '联调',
    choose: '选择联调来源…',
    start: '开始同步',
    stop: '停止同步',
    source: '选择只读联调目录',
    key: '选择从开发机单独取得的公钥文本文件',
    confirm: '信任此来源并同步本机界面？',
    detail: (source: string, key: string) =>
      `仅选择自己控制的开发机。在开发机上核对以下公钥。\n\n来源  ${source}\n公钥  ${key}`,
    cancel: '取消',
    invalid: '无法启用联调。请选择独立的共享目录和单独保存的开发公钥。',
    unavailable: '版本未知',
    builtIn: '内置界面',
  },
  en: {
    menu: 'Development',
    choose: 'Choose development source…',
    start: 'Start sync',
    stop: 'Stop sync',
    source: 'Choose the read-only development folder',
    key: 'Select the public key text file obtained separately from the development computer',
    confirm: 'Trust this source and sync the local UI?',
    detail: (source: string, key: string) =>
      `Only trust a computer you control. Check this public key on that computer.\n\nSource  ${source}\nPublic key  ${key}`,
    cancel: 'Cancel',
    invalid:
      'Could not enable sync. Select a separate shared folder and an independently saved development public key.',
    unavailable: 'Unknown version',
    builtIn: 'Built-in UI',
  },
})
