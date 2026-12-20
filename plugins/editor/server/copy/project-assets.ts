import { bilingual } from '@dfs/contracts'

export const projectAssetsCopy = bilingual({
  zh: {
    source: '该路径属于原位置素材或无法确认归属，需另存到其他路径',
    noAsset: '素材库中没有此素材',
    notAsset: '此文件不是素材库中的素材，未作改动',
    badPath: '路径须相对于项目目录，不能含 ..，不能位于 .dfs/ 或 .git/ 中',
    badEntry: '格式不是 {id, path}，已忽略',
    badId: '素材 ID 无效（须以 ast_ 开头），已忽略',
    badPathIgnored: (BAD_PATH: string | number | null | undefined) => `${BAD_PATH}，已忽略`,
    badJson: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `素材清单 ${file} 不是有效的 JSON：${message}`,
    noAssets: (file: string | number | null | undefined) => `素材清单 ${file} 缺少 assets 数组`,
    duplicate: (value: string | number | null | undefined) => `路径与第 ${value} 行重复，已忽略此行`,
    conflict: (repoPath: string | number | null | undefined, name: string | number | null | undefined) =>
      `工程中的 ${repoPath} 与清单中的素材「${name}」不一致，未覆盖：使用素材库版本需先移走本地文件；保留本地修改需先上传到素材库再修改清单`,
    reading: '正在读取素材清单…',
    legacyFailed: (
      LEGACY_ASSET_MANIFEST_PATH: string | number | null | undefined,
      message: string | number | null | undefined,
    ) => `旧的素材清单 ${LEGACY_ASSET_MANIFEST_PATH} 没搬过来：${message}`,
    legacyMoved: (
      LEGACY_ASSET_MANIFEST_PATH: string | number | null | undefined,
      moved: string | number | null | undefined,
      ASSET_MANIFEST_PATH: string | number | null | undefined,
    ) => `旧的素材清单 ${LEGACY_ASSET_MANIFEST_PATH} 的 ${moved} 行搬到了 ${ASSET_MANIFEST_PATH}`,
    gitignoreFailed: (message: string | number | null | undefined) => `素材清单里的文件没写进 .gitignore：${message}`,
    hashFailed: (message: string | number | null | undefined) => `素材文件的哈希缓存没存下：${message}`,
    pullFailed: (
      id: string | number | null | undefined,
      path: string | number | null | undefined,
      error: string | number | null | undefined,
    ) => `素材 ${id} 没拉到 ${path}：${error}`,
    cantConnect: (message: string | number | null | undefined) => `无法连接素材库：${message}`,
    writeFailed: (message: string | number | null | undefined) => `写入素材清单失败：${message}`,
    unknown: '原因未知',
    pulling: '正在拉取',
    noLine: '素材清单中未找到此行',
    written: (repoPath: string | number | null | undefined, reason: string | number | null | undefined) =>
      `已写入素材清单（${repoPath}），文件拉取未完成：${reason}`,
    libraryLost: '拉取期间无法连接素材库',
    swapped: '拉取期间，该路径已改为指向其他素材',
    notAdded: (repoPath: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${repoPath} 拉取失败，未加入素材清单：${reason}`,
    badWanted: (BAD_PATH: string | number | null | undefined, wanted: string | number | null | undefined) =>
      `${BAD_PATH}：${wanted}`,
    taken: (wanted: string | number | null | undefined, holder: string | number | null | undefined) =>
      `${wanted} 已被素材 ${holder} 占用，请更换路径`,
    exists: (wanted: string | number | null | undefined) =>
      `工程中已有文件 ${wanted}（不在素材清单中），请更换路径或先移走该文件`,
    isFolder: (wanted: string | number | null | undefined) => `工程中的 ${wanted} 是文件夹，无法替换，请更换路径`,
  },
  en: {
    source: 'This path belongs to a tracked file or its ownership could not be verified. Choose another path',
    noAsset: "This asset isn't in the asset library",
    notAsset: "This file isn't an asset from the library. Nothing changed",
    badPath: 'The path must be relative to the project directory, without .., and not in .dfs/ or .git/',
    badEntry: 'Not in {id, path} format, ignored',
    badId: 'Invalid asset ID (must start with ast_), ignored',
    badPathIgnored: (BAD_PATH: string | number | null | undefined) => `${BAD_PATH}, ignored`,
    badJson: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `Asset manifest ${file} isn't valid JSON: ${message}`,
    noAssets: (file: string | number | null | undefined) => `Asset manifest ${file} has no assets array`,
    duplicate: (value: string | number | null | undefined) => `Path duplicates line ${value}, this line ignored`,
    conflict: (repoPath: string | number | null | undefined, name: string | number | null | undefined) =>
      `${repoPath} in the project differs from asset "${name}" in the manifest and wasn't overwritten. To use the library version, move the local file away first; to keep local edits, upload it to the library and update the manifest`,
    reading: 'Reading the asset manifest…',
    legacyFailed: (
      LEGACY_ASSET_MANIFEST_PATH: string | number | null | undefined,
      message: string | number | null | undefined,
    ) => `The old asset manifest ${LEGACY_ASSET_MANIFEST_PATH} wasn't moved: ${message}`,
    legacyMoved: (
      LEGACY_ASSET_MANIFEST_PATH: string | number | null | undefined,
      moved: string | number | null | undefined,
      ASSET_MANIFEST_PATH: string | number | null | undefined,
    ) => `Moved ${moved} lines of the old asset manifest ${LEGACY_ASSET_MANIFEST_PATH} to ${ASSET_MANIFEST_PATH}`,
    gitignoreFailed: (message: string | number | null | undefined) =>
      `Files in the asset manifest weren't added to .gitignore: ${message}`,
    hashFailed: (message: string | number | null | undefined) => `The asset file hash cache wasn't saved: ${message}`,
    pullFailed: (
      id: string | number | null | undefined,
      path: string | number | null | undefined,
      error: string | number | null | undefined,
    ) => `Asset ${id} wasn't pulled to ${path}: ${error}`,
    cantConnect: (message: string | number | null | undefined) => `Can't connect to the asset library: ${message}`,
    writeFailed: (message: string | number | null | undefined) => `Couldn't write the asset manifest: ${message}`,
    unknown: 'Unknown reason',
    pulling: 'Pulling',
    noLine: "This line isn't in the asset manifest",
    written: (repoPath: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Entry written to the asset manifest (${repoPath}). File pull incomplete: ${reason}`,
    libraryLost: 'Lost connection to the asset library during the pull',
    swapped: 'The path changed to a different asset during the pull',
    notAdded: (repoPath: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Couldn’t pull ${repoPath}. It wasn’t added to the asset manifest: ${reason}`,
    badWanted: (BAD_PATH: string | number | null | undefined, wanted: string | number | null | undefined) =>
      `${BAD_PATH}: ${wanted}`,
    taken: (wanted: string | number | null | undefined, holder: string | number | null | undefined) =>
      `${wanted} is used by asset ${holder}. Choose another path`,
    exists: (wanted: string | number | null | undefined) =>
      `The project already has file ${wanted} (not in the asset manifest). Choose another path or move that file first`,
    isFolder: (wanted: string | number | null | undefined) =>
      `${wanted} in the project is a folder and can't be replaced. Choose another path`,
  },
})
