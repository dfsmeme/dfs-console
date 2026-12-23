import { bilingual } from '@dfs/contracts'

export const visualsText = bilingual({
  zh: {
    request:
      '为一个还没有画面的配图素材提一次生成请求，在负责人选好的视频平台上生成。broll 是空镜，用提示词，可带一张起始图；aroll 是负责人出镜，用照片和录音。提了不会提交：只有负责人在分镜表上确认才会，确认后由工作台上传、等结果、存进素材库并关联回来。提完在回复里请负责人去分镜表确认，然后停下。同一个配图素材再提一次，前一条还没确认的作废。',
    material: '配图素材 ID，要是还没有关联画面的；没有就先用 update_panel 加一个写清 what 的',
    kind: 'broll 空镜，aroll 负责人出镜说话',
    photo: 'aroll 用：负责人照片的素材 ID（ast_ 开头），PNG 或 JPEG',
    audio:
      'aroll 用：录音的素材 ID（ast_ 开头），WAV 或 MP3，画面和它一样长。只要用得上的那几句，长录音先用 cut_voiceover 剪',
    image: 'broll 可选：起始图的素材 ID（ast_ 开头），PNG 或 JPEG，画面从它动起来',
    prompt: '提示词。broll 必填，写清画面内容、运镜、光线和气氛；aroll 可选，写表情和动作',
    seconds: 'broll 的时长，整数秒，不写是 5',
    purpose: '用在哪个分镜的哪句话、起什么作用，负责人照这个判断要不要确认',
    get: '看生成请求的状态，新的在前。不写 id 看最近的。不用反复查：结果会自动关联到配图素材。',
    cancel:
      '取消一条生成请求。还没确认的直接作废；已经提交的向平台请求取消，平台不支持时那边会继续做完、可能照样计费。结果以返回的 state 和 problem 为准，cancel 是 asked 或 accepted 时还没取消成。',
    id: '请求 ID（vis_ 开头）',
    waiting: '已提请求，还没有提交。在回复里请负责人在分镜表上看清素材、用途和平台后确认，然后停下',
    needKind: 'kind 只能是 broll 或 aroll',
    needAsset: (field: string) => `${field} 要写素材库里的素材 ID（ast_ 开头）`,
    needText: (field: string) => `要写 ${field}`,
    notFor: (field: string, kind: string) => `${kind} 不用 ${field}，去掉再提`,
    testService: '现在接的是本机的模拟服务，不是真平台',
  },
  en: {
    request:
      'Request one generation for a visual that has no media yet, on the video platform the user chose. broll is scenery made from a prompt, optionally with a first frame; aroll is the user on camera, made from a photo and a recording. Requesting does not submit anything: only the user can confirm, on the storyboard. After that the console uploads, waits, saves the result to the asset library and links it back. After requesting, ask the user in your reply to confirm on the storyboard, then stop. A new request for the same visual voids the earlier unconfirmed one.',
    material: 'ID of a visual with nothing linked yet; if there is none, add one with a clear what using update_panel',
    kind: 'broll for scenery, aroll for the user speaking on camera',
    photo: "For aroll: asset ID of the user's photo (ast_), PNG or JPEG",
    audio:
      'For aroll: asset ID of the recording (ast_), WAV or MP3; the clip is as long as it. Only the sentences needed: cut long recordings with cut_voiceover first',
    image: 'Optional for broll: asset ID of the first frame (ast_), PNG or JPEG; the clip starts from it',
    prompt:
      'Prompt. Required for broll: content, camera move, light and mood. Optional for aroll: expression and gestures',
    seconds: 'Length for broll in whole seconds, 5 by default',
    purpose: 'Which sentence of which panel it is for and what it does there; the user decides based on this',
    get: 'See generation requests, newest first. Without id, the recent ones. No need to poll: results are linked to the visual automatically.',
    cancel:
      "Cancel a generation request. One not confirmed yet is simply voided. For a submitted one the platform is asked to cancel; if it can't, it will finish and may still bill it. Go by the returned state and problem; while cancel is asked or accepted it is not canceled yet.",
    id: 'Request ID (vis_)',
    waiting:
      'Request made, nothing submitted yet. Ask the user to check the assets, purpose and platform on the storyboard and confirm there, then stop',
    needKind: 'kind must be broll or aroll',
    needAsset: (field: string) => `${field} must be an asset ID from the asset library (ast_)`,
    needText: (field: string) => `Give ${field}`,
    notFor: (field: string, kind: string) => `${kind} doesn't use ${field}; remove it and request again`,
    testService: 'This is a local mock service, not the real platform',
  },
})
