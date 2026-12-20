import { bilingual } from '@dfs/contracts'
export const offlineCopy = bilingual({
  zh: {
    upgrade: (names: string) => `准备原件前需更新 ${names} 的素材插件。仍可查看获准的列表和已有预览`,
    stale: '项目、授权或素材版本已变化，需重新核对',
    busy: '正在准备素材，暂停或完成后重试',
    missing: '无法核实原件，需重新连接来源或重新定位',
    space: '可用空间不足或无法读取，需调整选择',
    invalid: '需先选择可用的项目和素材',
    changed: '副本校验失败，需重新准备',
    incomplete: '项目清单不完整。重新连接来源后再次检查，或自选已核实的文件',
  },
  en: {
    upgrade: (names: string) =>
      `Update the assets plugin on ${names} to prepare originals. Authorized lists and existing previews remain available`,
    stale: 'The project, access or file version changed. Check the list again',
    busy: 'Preparation in progress. Pause it or wait for it to finish',
    missing: 'Cannot verify the original. Reconnect the source or locate it again',
    space: 'Free space is insufficient or unknown. Adjust the selection',
    invalid: 'Select an available project and files',
    changed: 'The copy failed verification. Prepare it again',
    incomplete: 'Project list incomplete. Reconnect and check again, or use Custom to select verified files',
  },
})
