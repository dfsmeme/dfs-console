import { bilingual } from '@dfs/contracts'

export const updateSettingsCopy = bilingual({
  zh: {
    whatsNew: (version: string) => `v${version} 改了什么`,
    released: (date: string) => `${date} 发布`,
    noNotes: '这个版本没写发布说明。',
    restartUpdate: '重启并更新',
    download: '去下载',
    autoNote:
      '新版本自动下载、核对校验和；点"重启并更新"才换，有对话在进行时先问你。换之前会备份库，迁移失败退回备份。',
    macNote: 'mac 版不能自己换新版本：去发布页下载 dmg，拖进"应用程序"覆盖旧的。',
    debNote: 'deb 装的不能自己换新版本：去发布页下载新的 deb 再装一次。',
    loadingState: '正在读更新的状态…',
    releaseOnly: '只有桌面程序的发布版自己查新版本。不带界面跑的服务、从源码打的自用版去发布页看新版本，自己换。',
    lastChecked: (checkedAt: string | number | null | undefined) => `上次检查：${checkedAt}`,
    neverChecked: '还没检查过',
    currentPrefix: '现在是 v',
    sep: '，',
    privacy: '。查新版本只请求公开的发布页，不带账号和这台电脑的信息。',
    newVersion: '新版本',
    check: '检查更新',
    firstOpen: '装完第一次打开',
  },
  en: {
    whatsNew: (version: string) => `What's new in v${version}`,
    released: (date: string) => `Released ${date}`,
    noNotes: 'This version has no release notes.',
    restartUpdate: 'Restart and update',
    download: 'Download',
    autoNote:
      'New versions download automatically and their checksums are verified. The update happens only when you click "Restart and update", and you\'re asked first if a chat is running. The database is backed up first and restored if migration fails.',
    macNote:
      "The Mac version can't update itself. Download the dmg from the releases page and drag it into Applications to replace the old one.",
    debNote: "A deb install can't update itself. Download the new deb from the releases page and install it again.",
    loadingState: 'Loading update status…',
    releaseOnly:
      'Only the desktop release checks for new versions. The headless service and personal builds from source check the releases page and update manually.',
    lastChecked: (checkedAt: string | number | null | undefined) =>
      `Last checked ${String(checkedAt).replace(/^Just now$/, 'just now')}`,
    neverChecked: 'never checked',
    currentPrefix: "You're on v",
    sep: ', ',
    privacy: '. Checking only requests the public releases page, without your account or anything about this computer.',
    newVersion: 'New version',
    check: 'Check for updates',
    firstOpen: 'First open after installing',
  },
})
