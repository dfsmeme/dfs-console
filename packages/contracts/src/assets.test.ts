import { describe, expect, it } from 'vitest'
import {
  AddProjectAssetRequest,
  ASSET_API,
  ASSET_KINDS,
  AssetRefsRequest,
  AssetSummary,
  assetFileName,
  assetIdsIn,
  defaultAssetPath,
  isAssetPath,
  isReferencePath,
  referenceAssetPath,
  renamedAssetPath,
} from './assets.ts'
import { ASSET_KIND_LABELS } from './copy.ts'
import { newAssetId, newProjectId } from './ids.ts'

describe('素材', () => {
  it('每个种类都有中文名', () => {
    expect(ASSET_KINDS.map((kind) => ASSET_KIND_LABELS.zh[kind])).toEqual([
      '录屏',
      '录音',
      '实拍',
      '图片',
      '成片',
      '其他',
    ])
  })

  it('摘要的格式', () => {
    const summary = {
      id: newAssetId(),
      name: 'r01.mov',
      kind: 'screen',
      mimeType: 'video/quicktime',
      size: 10,
      duration: 1.5,
      width: 3840,
      height: 2160,
      projectId: newProjectId(),
      uploadedAt: 1,
      hash: 'a'.repeat(64),
      ext: '.mov',
    }
    expect(AssetSummary.parse(summary)).toEqual(summary)
    expect(AssetSummary.safeParse({ ...summary, id: summary.projectId }).success).toBe(false)
    expect(AssetSummary.safeParse({ ...summary, kind: 'music' }).success).toBe(false)
  })

  it('接口的路径相对插件前缀', () => {
    expect(ASSET_API.file('ast_1')).toBe('api/assets/ast_1/file')
    expect(ASSET_API.preview('a/b')).toBe('api/assets/a%2Fb/preview')
    expect(ASSET_API.content('ast_1')).toBe('api/assets/ast_1/content')
    expect(ASSET_API.content('ast_1', true)).toBe('api/assets/ast_1/content?preserve=1')
    expect(ASSET_API.refs).toBe('api/refs')
    expect(ASSET_API.protectedFile).toBe('api/project-file-protection')
    expect(ASSET_API.thumbnail('ast_1')).toBe('api/assets/ast_1/thumbnail')
    expect(ASSET_API.thumbnail('ast_1', true)).toBe('api/assets/ast_1/thumbnail?size=s')
  })
})

describe('素材放进项目', () => {
  it('默认放在给的目录下，按名字起文件名', () => {
    expect(defaultAssetPath({ name: 'r01.mov', ext: '.mov' }, 'hyperframe1/assets')).toBe('hyperframe1/assets/r01.mov')
    expect(defaultAssetPath({ name: '旁白 第一段.wav', ext: '.wav' }, 'remotion2/public/')).toBe(
      'remotion2/public/旁白_第一段.wav',
    )
    expect(defaultAssetPath({ name: 'r01.mov', ext: '.mov' }, '')).toBe('r01.mov')
  })

  it('文件名去掉不能用的字符，没扩展名时补上，重了加序号', () => {
    expect(assetFileName('a/b:c?.MOV', '.mov')).toBe('a_b_c_.MOV')
    expect(assetFileName('改过名字', '.mp4')).toBe('改过名字.mp4')
    expect(assetFileName('...', '.png')).toBe('asset.png')
    const taken = new Set(['public/a.png', 'public/a-2.png'])
    expect(defaultAssetPath({ name: 'a.png', ext: '.png' }, 'public', taken)).toBe('public/a-3.png')
  })

  it('放进 references/：从文件夹传的照文件夹里的路径，别的用文件名', () => {
    expect(referenceAssetPath({ name: '01_导入.mp4', ext: '.mp4', folderPath: '录屏/01_导入.mp4' })).toBe(
      'references/录屏/01_导入.mp4',
    )
    expect(referenceAssetPath({ name: '参考 图.png', ext: '.png', folderPath: null })).toBe('references/参考 图.png')
    expect(referenceAssetPath({ name: '改过名字', ext: '.mp4' })).toBe('references/改过名字.mp4')
    expect(referenceAssetPath({ name: 'a/b\\c.png', ext: '.png' })).toBe('references/a_b_c.png')
    expect(referenceAssetPath({ name: '..', ext: '.png', folderPath: '../x.png' })).toBe('references/asset.png')
    expect(isReferencePath('references/录屏/01.mp4')).toBe(true)
    expect(isReferencePath('references')).toBe(false)
    expect(isReferencePath('public/references/a.mp4')).toBe(false)
  })

  it('另存的名字在扩展名前加 (n)', () => {
    expect(renamedAssetPath('references/录屏/01_导入.mp4', 2)).toBe('references/录屏/01_导入 (2).mp4')
    expect(renamedAssetPath('references/README', 3)).toBe('references/README (3)')
    expect(renamedAssetPath('.env', 2)).toBe('.env (2)')
  })

  it('路径相对项目目录，放在哪都行，不能出项目、不能放进 .dfs/ 和 .git/', () => {
    const assetId = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
    for (const path of ['resources/rec/r01.mov', 'remotion2/public/r01.mov', 'hyperframe1/assets/a b.mov', 'r01.mov'])
      expect(isAssetPath(path)).toBe(true)
    for (const path of ['../x.mov', 'a/../x.mov', '/abs/x.mov', 'a//b.mov', './x.mov', '.dfs/x.mov', '.git/x', 'a\\b'])
      expect(isAssetPath(path)).toBe(false)
    expect(isAssetPath('x/.dfs/y.mov')).toBe(true)
    expect(AssetRefsRequest.safeParse({ refs: [{ assetId, path: 'remotion/public/sfx/a.wav' }] }).success).toBe(true)
    expect(AssetRefsRequest.safeParse({ refs: [{ assetId, path: '.dfs/a.wav' }] }).success).toBe(false)
    expect(AddProjectAssetRequest.safeParse({ assetId }).success).toBe(true)
    expect(AddProjectAssetRequest.safeParse({ assetId, path: '../x.mov' }).success).toBe(false)
  })
})

it('assetIdsIn skips IDs that belong to another machine', () => {
  const local = 'ast_01JABCDEFGHJKMNPQRSTVWXYZ0'
  const other = 'ast_01JZZZZZZZZZZZZZZZZZZZZZZ1'
  expect(assetIdsIn(`素材 ID：${local}，另一台的：remote~peer_x~${other}`)).toEqual([local])
})
