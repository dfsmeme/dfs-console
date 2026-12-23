import { bilingual } from '@dfs/contracts'

export const voiceCutText = bilingual({
  zh: {
    what: '口播精剪：按给的几段把一段录音剪短，按顺序首尾接成一段新录音（WAV）存进素材库，回新素材 ID 和每段在原录音、新录音里的起止。原录音不动，不上传。',
    when: '先用 transcribe_asset 转写，挑出每句留下的那遍再剪。',
    asset: '原录音的素材 ID，或带声音的视频',
    segments: '留下的几段，按成片里的顺序；不能重叠。start、end 是原录音里的秒数或 m:ss.s，text 是这段说的话',
    gap: (max: number) => `两段之间留几秒静音，默认 0（原样接），最多 ${max}`,
    name: '新录音的名字，默认在原名后加“精剪”',
    needAsset: '要给 asset_id',
    needSegments: (limit: number) => `segments 要给 1 到 ${limit} 段，每段写 start 和 end`,
    badGap: (max: number) => `gap 要在 0 到 ${max} 秒之间`,
    missing: (id: string) => `素材库里没有 ${id}`,
    silent: (name: string) => `${name} 没有声音，剪不了`,
    order: (at: number) => `第 ${at} 段的止点不在起点后面`,
    past: (at: number, clock: string) => `第 ${at} 段超出了录音的长度（${clock}）`,
    overlap: (a: number, b: number) => `第 ${a} 段和第 ${b} 段重叠，会重复说同一段话`,
    failed: (reason: string) => `没剪成：${reason}`,
    done: (name: string, id: string, clock: string, before: string) =>
      `已存成 ${name}（${id}），长 ${clock}，原录音长 ${before}。口播句的录音段用这个新 ID 和新起、新止：`,
    header: '序号 | 新起 | 新止 | 原起 | 原止 | 句子',
    suffix: '精剪',
  },
  en: {
    what: 'Rough-cut a voiceover: keep the given pieces of a recording and join them in order into a new recording (WAV) in the asset library. Returns the new asset ID and where each piece sits in the original and the new recording. The original is untouched and nothing is uploaded.',
    when: ' Transcribe with transcribe_asset first and pick the take to keep for every sentence.',
    asset: 'Asset ID of the original recording, or of a video with sound',
    segments:
      'The pieces to keep, in the order of the final video; they must not overlap. start and end are seconds or m:ss.s in the original, text is what is said',
    gap: (max: number) => `Seconds of silence between pieces, default 0 (joined as is), at most ${max}`,
    name: 'Name of the new recording, by default the original name plus "cut"',
    needAsset: 'Give asset_id',
    needSegments: (limit: number) => `segments needs 1 to ${limit} pieces, each with start and end`,
    badGap: (max: number) => `gap must be between 0 and ${max} seconds`,
    missing: (id: string) => `No ${id} in the asset library`,
    silent: (name: string) => `${name} has no sound and can't be cut`,
    order: (at: number) => `Piece ${at} doesn't end after it starts`,
    past: (at: number, clock: string) => `Piece ${at} runs past the end of the recording (${clock})`,
    overlap: (a: number, b: number) => `Pieces ${a} and ${b} overlap and would repeat the same words`,
    failed: (reason: string) => `Not cut: ${reason}`,
    done: (name: string, id: string, clock: string, before: string) =>
      `Saved as ${name} (${id}), ${clock} long, the original is ${before}. Use this new ID with the new start and end for the takes of the voiceover lines:`,
    header: '# | new start | new end | original start | original end | sentence',
    suffix: 'cut',
  },
})
