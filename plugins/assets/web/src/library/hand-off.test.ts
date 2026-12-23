import { AssetId, ProjectId } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { handOffAgentText } from '../../../shared/agent-text/hand-off'
import type { AssetDetail } from '../../../shared/api'
import { assetHandoff, assetPreview, assetSource, handOffCard, usedInProject } from './hand-off'

const NOT_IN_PROJECT = () => handOffAgentText.zh.notInProject
const SAY = () => handOffAgentText.zh

const ID = AssetId.parse('ast_01JD0000000000000000000000')
const P4 = ProjectId.parse('prj_01JD0000000000000000000004')
const P3 = ProjectId.parse('prj_01JD0000000000000000000003')
const P5 = ProjectId.parse('prj_01JD0000000000000000000005')

function asset(extra: Partial<AssetDetail> = {}): AssetDetail {
  return {
    id: ID,
    name: '录音 (0042).wav',
    kind: 'audio',
    mimeType: 'audio/wav',
    size: 130 * 1024 * 1024,
    duration: 708,
    width: null,
    height: null,
    projectId: P4,
    uploadedAt: 0,
    hash: '0'.repeat(64),
    ext: 'wav',
    folderPath: null,
    media: 'audio',
    projectName: '004 口播',
    projectDir: '004',
    imported: false,
    originalPlayable: true,
    derived: { thumbnail: 'none', waveform: 'ready', preview: 'none', previewProgress: null, previewError: null },
    favorite: false,
    collections: [],
    info: {} as AssetDetail['info'],
    sourcePath: null,
    projects: [],
    usedBy: [],
    renders: [],
    projectNamesKnown: true,
    ...extra,
  }
}

describe('把素材交给助手', () => {
  it('卡片写名字、ID、种类、时长、大小、在哪个项目传的，录音按插件和工具名写怎么读', () => {
    const card = assetHandoff(asset(), P4)
    expect(card.title).toBe('素材 · 录音 (0042).wav')
    expect(card.handoff).toBe(`asset-${ID}`)
    expect(card.text.split('\n')).toEqual([
      '素材库里的素材「录音 (0042).wav」',
      `- 素材 ID：${ID}`,
      '- 种类：录音',
      '- 时长：11:48',
      '- 大小：130 MB',
      '- 在哪个项目传的：004 口播',
      `- ${NOT_IN_PROJECT()}`,
      SAY().readSpeech,
      SAY().readFile,
      SAY().readDetail,
      SAY().readUse,
      SAY().readById,
    ])
    expect(card.text).toContain('`assets/transcribe_asset`')
    expect(card.text).not.toContain('look_at_asset')
  })

  it('有声音的视频能转写也能看画面，没声音的视频、图片只看画面', () => {
    const voiced = assetHandoff(
      asset({ media: 'video', kind: 'screen', info: { audioCodec: 'aac' } as AssetDetail['info'] }),
      P4,
    ).text
    expect(voiced).toContain(SAY().readSpeech)
    expect(voiced).toContain(SAY().readLook)
    const silent = assetHandoff(
      asset({ media: 'video', kind: 'screen', info: { audioCodec: null } as AssetDetail['info'] }),
      P4,
    ).text
    expect(silent).not.toContain(SAY().readSpeech)
    expect(silent).toContain(SAY().readLook)
    const image = assetHandoff(asset({ media: 'image', kind: 'image' }), P4).text
    expect(image).not.toContain(SAY().readSpeech)
    expect(image).toContain(SAY().readLook)
  })

  it('在这个项目的清单里时写出每一处路径，别的项目用着的不算', () => {
    const used = asset({
      usedBy: [
        { projectId: P4, projectName: '004 口播', projectDir: '004', path: 'hyperframe1/assets/vo.wav' },
        { projectId: P3, projectName: '003', projectDir: '003', path: 'remotion/public/vo.wav' },
        { projectId: P4, projectName: '004 口播', projectDir: '004', path: 'remotion2/public/vo.wav' },
      ],
    })
    expect(assetHandoff(used, P4).text).toContain(
      '- 这个项目的素材清单里放在：hyperframe1/assets/vo.wav、remotion2/public/vo.wav',
    )
    expect(assetHandoff(used, P5).text).toContain(`- ${NOT_IN_PROJECT()}`)
  })

  it('视频和图片写分辨率，图片没有时长；不是在项目里传的写怎么进的素材库', () => {
    const image = assetHandoff(
      asset({ kind: 'image', media: 'image', width: 1920, height: 1080, duration: null, projectId: null }),
      P4,
    ).text
    expect(image).toContain('- 分辨率：1920×1080')
    expect(image).not.toContain('时长')
    expect(image).toContain('- 怎么进的素材库：直接上传到素材库')
  })
})

it('项目里上传的、工程里用到的都算这个项目的，能加书签', () => {
  const used = asset({ projects: [], usedBy: [{ projectId: P3 }] } as unknown as Partial<AssetDetail>)
  expect(usedInProject(used, P3)).toBe(true)
  expect(usedInProject(used, P5)).toBe(false)
  expect(usedInProject(used, null)).toBe(false)
})

it('引用卡片能回到素材库里的这一个；视频、图片带缩略图，别的只给图标；地址和 ID 不进给助手的字', () => {
  expect(assetSource(ID)).toEqual({ window: 'assets', params: { asset: ID } })
  expect(assetPreview({ id: ID, media: 'video' })).toEqual({
    icon: 'video',
    thumb: `/plugins/assets/api/assets/${ID}/thumbnail?size=s`,
  })
  expect(assetPreview({ id: ID, media: 'image' }).icon).toBe('image')
  expect(assetPreview({ id: ID, media: 'audio' })).toEqual({ icon: 'music' })
  expect(assetPreview({ id: ID, media: 'other' })).toEqual({ icon: 'file' })
})

it('交给会话的卡片带着素材窗口里的位置，能返回这一个', () => {
  expect(handOffCard(asset({}), P3).source).toEqual(assetSource(asset({}).id))
})
