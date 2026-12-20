import { defaultAssetPath } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import {
  ADD_BUSY,
  ADD_FORM,
  addedTitle,
  addPathError,
  assetMark,
  BAD_PATH,
  batchPlan,
  batchQuestion,
  batchSummary,
  canAdd,
  chosenPlace,
  diskNote,
  EMPTY_OUTCOME,
  folderNote,
  folderSegments,
  formAfter,
  outcomeAfter,
  pathsByAsset,
  pathTakenNote,
  pullNote,
  pullOf,
  REFERENCES_TARGET,
  removedNote,
  suggestedPath,
  TAKEN_NOTE,
  takenPaths,
  takenQuestion,
  topFolder,
} from './add-to-project'

const PATH = 'resources/rec/录屏_终端演示.mp4'
const NONE = new Set<string>()

describe('加入项目', () => {
  it('提示条写加进了哪个项目；清单里本来就有时写明，名字还没读到时写"这个项目"', () => {
    expect(addedTitle(true, '986_as2')).toBe('已加入 986_as2')
    expect(addedTitle(false, '986_as2')).toBe('986_as2 的素材清单中已有这个素材')
    expect(addedTitle(true, null)).toBe('已加入这个项目')
    expect(addedTitle(false, null)).toBe('这个项目的素材清单中已有这个素材')
  })

  it('跟着剪辑拉完的结果写：拉下来了写"已拉取到项目"，拉不下来写"拉取失败"和原因', () => {
    expect(pullNote('pulling')).toBe('正在拉取到项目…')
    expect(pullNote(pullOf({ path: PATH, pulled: true, error: null }).state)).toBe('已拉取到项目')
    const failed = pullOf({ path: PATH, pulled: false, error: '素材库中没有这个素材' })
    expect(pullNote(failed.state)).toBe('拉取失败：素材库中没有这个素材')
  })

  it('没加成时留在表单上写原因，能再点', () => {
    const failed = formAfter({ ok: false, error: '剪辑没在运行' })
    expect(failed).toEqual({ busy: false, error: '剪辑没在运行', taken: null })
    expect(canAdd(failed, PATH, NONE)).toBe(true)
  })

  it('在清单里的标已加入，不在清单里、分镜或镜头在用的标使用中；清单没读到时都不标', () => {
    const listed = pathsByAsset([
      { assetId: 'a', path: 'references/a.mp4' },
      { assetId: 'a', path: 'remotion2/public/a.mp4' },
    ])
    expect(listed.get('a')).toEqual(['references/a.mp4', 'remotion2/public/a.mp4'])
    const used = new Set(['a', 'b'])
    expect(assetMark('a', listed, used)).toBe('added')
    expect(assetMark('b', listed, used)).toBe('used')
    expect(assetMark('c', listed, used)).toBeNull()
    expect(assetMark('b', null, used)).toBeNull()
  })

  it('移出时改过的文件留着，写明在哪；删掉的、本来就没有的不写', () => {
    expect(removedNote('references/a.mp4', 'kept')).toBe('文件属于外部来源、已改动或无法核实，留在 references/a.mp4')
    expect(removedNote('references/a.mp4', 'deleted')).toBeNull()
    expect(removedNote('references/a.mp4', 'missing')).toBeNull()
  })

  it('再加一份的默认路径避开工程里已有的；填成已有的路径能加，写明工程中已有这个路径', () => {
    const asset = { name: '冷风音效.wav', ext: '.wav' }
    const existing = 'remotion2/public/冷风音效.wav'
    const taken = takenPaths([existing], { places: [], current: null, taken: ['hyperframe1/assets/冷风音效.wav'] })
    expect(taken).toEqual(new Set([existing, 'hyperframe1/assets/冷风音效.wav']))
    expect(takenPaths(null, { places: [], current: null, taken: [] })).toBeNull()
    expect(defaultAssetPath(asset, 'remotion2/public', taken ?? NONE)).toBe('remotion2/public/冷风音效-2.wav')
    expect(addPathError(existing)).toBeNull()
    expect(pathTakenNote(existing, taken)).toBe(TAKEN_NOTE())
    expect(pathTakenNote('remotion2/public/冷风音效-2.wav', taken)).toBeNull()
    expect(canAdd(ADD_FORM, existing, taken)).toBe(true)
    expect(canAdd(ADD_FORM, 'remotion2/public/冷风音效-2.wav', taken)).toBe(true)
  })

  it('默认放进项目目录，能换 references/', () => {
    const places = {
      places: [
        { engine: 'remotion' as const, dir: 'remotion2', folder: 'remotion2/public' },
        { engine: 'hyperframes' as const, dir: 'hyperframe1', folder: 'hyperframe1/assets' },
      ],
      current: 'hyperframe1',
      taken: [],
    }
    expect(chosenPlace(places, null)?.folder).toBe('hyperframe1/assets')
    expect(chosenPlace(places, 'remotion2')?.folder).toBe('remotion2/public')
    expect(chosenPlace({ ...places, current: null }, null)?.dir).toBe('remotion2')
    expect(chosenPlace(null, null)).toBeNull()
  })

  it('正在加、引用还没读到、路径不对时不能点', () => {
    expect(canAdd(ADD_BUSY, PATH, NONE)).toBe(false)
    expect(canAdd(ADD_FORM, PATH, null)).toBe(false)
    expect(canAdd(ADD_FORM, '../x.mp4', NONE)).toBe(false)
    expect(addPathError('../x.mp4')).toBe(BAD_PATH())
    expect(addPathError('.dfs/x.mp4')).toBe(BAD_PATH())
    expect(addPathError('hyperframe1/assets/x.mp4')).toBeNull()
  })

  it('同名的已经在了：不报错，停在表单上问替换还是另存，问着时不能再点', () => {
    const taken = { path: 'references/录屏/01.mp4', renamed: 'references/录屏/01 (2).mp4' }
    const asking = formAfter({ ok: false, error: '已经放了素材', taken })
    expect(asking).toEqual({ busy: false, error: null, taken })
    expect(canAdd(asking, taken.path, NONE)).toBe(false)
    expect(takenQuestion(taken)).toBe('工程中已有 references/录屏/01.mp4')
  })

  it('默认放进 references/，从文件夹传的照文件夹里的路径；选了一份项目放进它读素材的地方', () => {
    const place = { engine: 'remotion' as const, dir: 'remotion2', folder: 'remotion2/public' }
    const fromFolder = { name: '01_导入.mp4', ext: '.mp4', folderPath: '录屏/01_导入.mp4' }
    expect(suggestedPath(fromFolder, REFERENCES_TARGET, place, NONE)).toBe('references/录屏/01_导入.mp4')
    expect(suggestedPath({ ...fromFolder, folderPath: null }, REFERENCES_TARGET, place, null)).toBe(
      'references/01_导入.mp4',
    )
    expect(suggestedPath(fromFolder, 'remotion2', place, NONE)).toBe('remotion2/public/01_导入.mp4')
    expect(suggestedPath(fromFolder, 'remotion2', place, null)).toBe('')
  })

  it('只在多占一份空间时说：拉完是拷的写明，放之前不在同一块盘写明；不写怎么链接、怎么克隆', () => {
    expect(pullNote('pulled', 'link')).toBe('已拉取到项目')
    expect(pullNote('pulled', 'reflink')).toBe('已拉取到项目')
    expect(pullNote('pulled', 'copy')).toBe('已拉取到项目，多占一份空间')
    expect(pullNote('pulled', 'download')).toBe('已拉取到项目，多占一份空间')
    expect(pullOf({ path: PATH, pulled: true, method: 'reflink', error: null })).toEqual({
      state: 'pulled',
      method: 'reflink',
    })
    expect(diskNote(true)).toBeNull()
    expect(diskNote(false)).toBe('素材库与这个项目不在同一磁盘，将多占一份空间')
    expect(diskNote(null)).toBeNull()
  })

  it('文件夹：取最上一层、拆出能点的几段', () => {
    expect(topFolder('录屏/第一天/01.mp4')).toBe('录屏')
    expect(topFolder('01.mp4')).toBeNull()
    expect(topFolder(null)).toBeNull()
    expect(folderSegments('录屏/第一天/01.mp4')).toEqual([
      { name: '录屏', folder: '录屏' },
      { name: '第一天', folder: '录屏/第一天' },
    ])
  })

  it('加入整个文件夹：已经在清单里的跳过；结果按已加入、已跳过、没加上写', () => {
    const members = [
      { id: 'a', name: '01.mp4', ext: '.mp4', folderPath: '录屏/01.mp4' },
      { id: 'b', name: '02.mp4', ext: '.mp4', folderPath: '录屏/sub/02.mp4' },
    ]
    const plan = batchPlan(members, [{ assetId: 'a' }])
    expect(plan.add).toEqual([{ asset: members[1], path: 'references/录屏/sub/02.mp4' }])
    expect(plan.listed).toEqual([members[0]])
    let outcome = { ...EMPTY_OUTCOME, listed: plan.listed.length }
    outcome = outcomeAfter(outcome, '02.mp4', {
      ok: true,
      path: 'references/录屏/sub/02.mp4',
      added: true,
      pulled: true,
    })
    outcome = outcomeAfter(outcome, '03.mp4', { ok: true, path: 'references/录屏/03.mp4', added: false, pulled: true })
    outcome = outcomeAfter(outcome, '04.mp4', { ok: false, error: '剪辑没在运行' })
    expect(outcome).toEqual({
      added: ['references/录屏/sub/02.mp4'],
      existing: 1,
      listed: 1,
      failed: [{ name: '04.mp4', error: '剪辑没在运行' }],
    })
    expect(batchSummary(outcome)).toBe('已加入 1 个，2 个已在素材清单中，已跳过，1 个加入失败')
    expect(folderNote('录屏', 4, 1)).toBeNull()
    expect(folderNote('录屏', 4, 0)).toBeNull()
    expect(folderNote('录屏', 4, 4)).toBe('文件夹「录屏」的 4 个已全部在素材清单中')
    expect(batchQuestion(3)).toBe('references/ 中已有 3 个同名文件，全部替换还是全部另存为"名字 (2)"？')
  })
})
