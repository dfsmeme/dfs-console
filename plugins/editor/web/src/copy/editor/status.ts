import { bilingual } from '@dfs/contracts'

export const statusCopy = bilingual({
  zh: {
    lastRun: (finishedAt: string | number | null | undefined, value: string | number | null | undefined) =>
      `${finishedAt} · 用时 ${value} 秒`,
    rechecking: '正在重新检查',
    typecheck: '类型检查',
    unavailable: '不可用',
    typecheckUnavailable: '类型检查不可用',
    checking: '正在检查',
    checkingTypes: '正在检查类型',
    checkTypes: '检查类型',
    passed: '通过',
    typecheckPassed: '类型检查通过',
    typesPassed: '类型通过',
    errors: (total: string | number | null | undefined) => `${total} 个错误`,
    typeErrors: (total: string | number | null | undefined) => `类型错误 ${total}`,
    incomplete: '未完成',
    typecheckIncomplete: '类型检查未完成',
    typesIncomplete: '类型未完成',
    compressed: '压缩版',
    localCache: '本地缓存',
    off: '未启用',
    cacheOff: '本地缓存未启用',
    cacheOffShort: '缓存未启用',
    cached: (stored: string | number | null | undefined, total: string | number | null | undefined) =>
      `当前合成的素材已缓存 ${stored}/${total} 个`,
    browserCache: (bytes: string | number | null | undefined, maxBytes: string | number | null | undefined) =>
      `本浏览器已缓存 ${bytes}，上限 ${maxBytes}`,
    caching: (downloading: string | number | null | undefined) => `正在缓存：${downloading}`,
    onDemand: (count: number) => `${count} 个长素材仅使用短片段，按需读取，不在本机缓存`,
    notPersistent: '浏览器未授予持久存储，空间不足时可能被清除',
    local: (stored: string | number | null | undefined, total: string | number | null | undefined) =>
      `本地 ${stored}/${total}`,
    localPercent: (progress: string | number | null | undefined) => `本地 ${progress}`,
    quoted: (name: string | number | null | undefined) => `「${name}」`,
    pathName: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}：${name}`,
    pulling: (
      path: string | number | null | undefined,
      name: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${path}：正在拉取${name}${value}`,
    waiting: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}：等待拉取${name}`,
    mismatch: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}：与素材库中的${name}不一致`,
    missing: (
      path: string | number | null | undefined,
      id: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${path}：素材库中没有 ${id}${value}`,
    pulling2: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}：正在拉取${name}`,
    lineProblem: (
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
      reason: string | number | null | undefined,
    ) => `第 ${value} 行${value2}：${reason}`,
    manifest: '素材清单',
    readFailed: '读取失败',
    manifestFailed: '素材清单读取失败',
    manifestFailedShort: '清单读取失败',
    manifestFileFailed: (value: string | number | null | undefined) => `素材清单 ${value} 读取失败`,
    unrecognized: (label: string | number | null | undefined, problemsCount: string | number | null | undefined) =>
      `${label}，${problemsCount} 行未识别`,
    pullingAssets: (label: string | number | null | undefined) => `正在拉取素材 ${label}`,
    manifestUnrecognized: (problemsCount: string | number | null | undefined) => `素材清单 ${problemsCount} 行未识别`,
    assets: (label: string | number | null | undefined) => `素材 ${label}`,
    pullAssets: (value: string | number | null | undefined) => `拉取素材 ${value}`,
    manifestUnrecognizedShort: (problemsCount: string | number | null | undefined) => `清单 ${problemsCount} 行未识别`,
    pullFailed: (path: string, error: string | null) => `${path}：拉取失败：${error ?? '原因未知'}`,
    notPulled: (path: string, standalone: boolean, error: string | null) =>
      `${path}：未拉取，${standalone ? '单独运行时无法连接素材库' : `无法连接素材库（${error ?? '原因未知'}）`}`,
  },
  en: {
    lastRun: (finishedAt: string | number | null | undefined, value: string | number | null | undefined) =>
      `${finishedAt} · took ${value}s`,
    rechecking: 'Rechecking',
    typecheck: 'Type check',
    unavailable: 'Unavailable',
    typecheckUnavailable: 'Type check unavailable',
    checking: 'Checking',
    checkingTypes: 'Checking types',
    checkTypes: 'Check types',
    passed: 'Passed',
    typecheckPassed: 'Type check passed',
    typesPassed: 'Types passed',
    errors: (total: string | number | null | undefined) => `${total} errors`,
    typeErrors: (total: string | number | null | undefined) => `Type errors ${total}`,
    incomplete: 'Incomplete',
    typecheckIncomplete: 'Type check incomplete',
    typesIncomplete: 'Types incomplete',
    compressed: 'Compressed',
    localCache: 'Local cache',
    off: 'Off',
    cacheOff: 'Local cache off',
    cacheOffShort: 'Cache off',
    cached: (stored: string | number | null | undefined, total: string | number | null | undefined) =>
      `Assets in this composition cached: ${stored}/${total}`,
    browserCache: (bytes: string | number | null | undefined, maxBytes: string | number | null | undefined) =>
      `This browser has cached ${bytes}, limit ${maxBytes}`,
    caching: (downloading: string | number | null | undefined) => `Caching: ${downloading}`,
    onDemand: (count: number) =>
      `Short excerpts from ${count} long ${count === 1 ? 'asset' : 'assets'} are loaded on demand without local caching`,
    notPersistent: "The browser didn't grant persistent storage. The cache may be cleared when space runs low",
    local: (stored: string | number | null | undefined, total: string | number | null | undefined) =>
      `Local ${stored}/${total}`,
    localPercent: (progress: string | number | null | undefined) => `Local ${progress}`,
    quoted: (name: string | number | null | undefined) => `"${name}"`,
    pathName: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}: ${name}`,
    pulling: (
      path: string | number | null | undefined,
      name: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${path}: pulling${name}${value}`,
    waiting: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}: waiting to pull${name}`,
    mismatch: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}: differs from ${name} in the asset library`,
    missing: (
      path: string | number | null | undefined,
      id: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${path}: ${id} isn't in the asset library${value}`,
    pulling2: (path: string | number | null | undefined, name: string | number | null | undefined) =>
      `${path}: pulling${name}`,
    lineProblem: (
      value: string | number | null | undefined,
      value2: string | number | null | undefined,
      reason: string | number | null | undefined,
    ) => `Line ${value}${value2}: ${reason}`,
    manifest: 'Asset manifest',
    readFailed: "Couldn't read",
    manifestFailed: "Couldn't read the asset manifest",
    manifestFailedShort: "Couldn't read manifest",
    manifestFileFailed: (value: string | number | null | undefined) => `Couldn't read asset manifest ${value}`,
    unrecognized: (label: string | number | null | undefined, problemsCount: string | number | null | undefined) =>
      `${label}, ${problemsCount} lines not recognized`,
    pullingAssets: (label: string | number | null | undefined) => `Pulling assets ${label}`,
    manifestUnrecognized: (problemsCount: string | number | null | undefined) =>
      `Asset manifest: ${problemsCount} lines not recognized`,
    assets: (label: string | number | null | undefined) => `Assets ${label}`,
    pullAssets: (value: string | number | null | undefined) => `Pull assets ${value}`,
    manifestUnrecognizedShort: (problemsCount: string | number | null | undefined) =>
      `Manifest: ${problemsCount} lines not recognized`,
    pullFailed: (path: string, error: string | null) => `${path}: pull failed: ${error ?? 'unknown reason'}`,
    notPulled: (path: string, standalone: boolean, error: string | null) =>
      `${path}: not pulled. ${standalone ? "Can't connect to the asset library when running standalone" : `Can't connect to the asset library (${error ?? 'unknown reason'})`}`,
  },
})
