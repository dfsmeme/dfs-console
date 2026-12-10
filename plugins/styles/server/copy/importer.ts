import { bilingual } from '@dfs/contracts'

export const importerCopy = bilingual({
  zh: {
    noFilesInZip: '压缩包里没有能导入的文件',
    noFilesInFolder: '文件夹里没有能导入的文件',
    expired: '导入已过期，需重新选择压缩包',
    notPackageFile: '不是风格包里的文件',
    noSuchFile: '包里没有这个文件',
    skipped: (skippedCount: string | number | null | undefined) => `（跳过 ${skippedCount} 个条目）`,
    coverKind: '封面需为 PNG、JPEG 或 WebP 图片',
    exampleKind: '示例需为图片、视频或音频',
    exampleTooLarge: (_000_000: string | number | null | undefined) => `示例每个最大 ${_000_000} MB`,
    noManifest: (MANIFEST_FILE: string | number | null | undefined) => `包里没有 ${MANIFEST_FILE}`,
    needVersion: '要给 version（照着哪一版改的）',
    noStyle: (id: string | number | null | undefined) => `风格库中没有 ${id}`,
    deleted: (name: string | number | null | undefined) => `「${name}」已删除`,
  },
  en: {
    noFilesInZip: 'The package has no files that can be imported',
    noFilesInFolder: 'The folder has no files that can be imported',
    expired: 'The import expired. Choose the package again',
    notPackageFile: 'Not a file in the style package',
    noSuchFile: "The package doesn't have this file",
    skipped: (skippedCount: string | number | null | undefined) => `(${skippedCount} entries skipped)`,
    coverKind: 'The cover must be a PNG, JPEG or WebP image',
    exampleKind: 'Examples must be images, videos or audio',
    exampleTooLarge: (_000_000: string | number | null | undefined) => `Each example can be up to ${_000_000} MB`,
    noManifest: (MANIFEST_FILE: string | number | null | undefined) => `The package has no ${MANIFEST_FILE}`,
    needVersion: 'Send version (the version the change is based on)',
    noStyle: (id: string | number | null | undefined) => `${id} isn't in the style library`,
    deleted: (name: string | number | null | undefined) => `“${name}” was deleted`,
  },
})
