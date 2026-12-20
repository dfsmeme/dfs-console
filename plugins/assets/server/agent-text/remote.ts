import { bilingual } from '@dfs/contracts'

export const remoteText = bilingual({
  zh: {
    notShared: (machine: string) => `${machine} 没有把这个素材授权给这台电脑（只看得到授权了"读"的项目里的素材）`,
    unknownRequest: '不认识的请求',
    badRef: (ref: string) => `${ref} 不是别的机器上的素材 ID`,
    noMachine: '这台电脑没有连着这台机器，或者它没授权"读"',
    cantReach: (name: string, reason: string) => `${name} 暂时连不上，读不了它的素材${reason ? `：${reason}` : ''}`,
    doneOn: (name: string) => `（在 ${name} 上做的，原件没离开 ${name}）`,
    originElsewhere: (name: string) =>
      `原件在 ${name}，这里拿不到原件；要看内容用 look_at_asset 或 transcribe_asset，会在 ${name} 上做`,
    stillWorking: (name: string) => `${name} 上还在做；过一会儿用同样的参数再调一次`,
    machineParam:
      'this 表示本机，也可以写机器名（同名时写指纹）。默认同时查本机和获授权的机器。按项目、收藏或合集筛选时只查本机。',
    localFilters: '项目、收藏和合集只能在本机筛选。查其他机器时请去掉 project、favorite: true 和 collection。',
    remoteSection: (name: string, count: number) => `${name} 上的素材（${count} 个，ID 带机器）`,
    remoteOffline: (name: string, count: number) => `${name} 暂时连不上，下面是最后一次看到的 ${count} 个，不能读`,
    noSuchMachine: (name: string) => `没有叫 ${name} 的机器`,
    oneMachine: '一次只能看同一台机器上的素材',
  },
  en: {
    notShared: (machine: string) =>
      `${machine} hasn't shared this asset with this computer (only assets in projects granted for reading are visible)`,
    unknownRequest: 'Unknown request',
    badRef: (ref: string) => `${ref} isn't an asset ID from another machine`,
    noMachine: "This computer isn't connected to that machine, or it hasn't granted reading",
    cantReach: (name: string, reason: string) =>
      `Can't reach ${name} right now, so its assets can't be read${reason ? `: ${reason}` : ''}`,
    doneOn: (name: string) => `(Done on ${name}; the original never left ${name})`,
    originElsewhere: (name: string) =>
      `The original is on ${name} and can't be fetched here. To see what's in it, use look_at_asset or transcribe_asset; they run on ${name}`,
    stillWorking: (name: string) => `Still working on ${name}. Call again with the same arguments in a little while`,
    machineParam:
      'Use this for this machine or give a machine name (fingerprint for duplicate names). Defaults to this machine and all shared machines. Project, favorite and collection filters search this machine only.',
    localFilters:
      'Project, favorite and collection filters apply only to this machine. Omit project, favorite: true and collection to search another machine.',
    remoteSection: (name: string, count: number) => `Assets on ${name} (${count}; IDs include the machine)`,
    remoteOffline: (name: string, count: number) =>
      `Can't reach ${name} right now; these are the ${count} seen last time and can't be read`,
    noSuchMachine: (name: string) => `No machine called ${name}`,
    oneMachine: 'Assets can only be looked at one machine at a time',
  },
})
