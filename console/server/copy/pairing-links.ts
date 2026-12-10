import { bilingual } from '@dfs/contracts'

export const pairingLinksCopy = bilingual({
  zh: {
    remoteOff: '远程访问关着，手机和别的电脑连不上这台工作台；在"基础"里打开远程访问后再生成',
    remoteSettingUp: '正在配置远程访问，好了以后再生成一次就有 Tailscale 的链接',
  },
  en: {
    remoteOff:
      'Remote access is off, so phones and other computers can\'t connect to this console. Turn on remote access in "General", then create the link again',
    remoteSettingUp: "Remote access is being set up. Create the link again when it's ready to get a Tailscale link",
  },
})
