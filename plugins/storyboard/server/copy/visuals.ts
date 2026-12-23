import { bilingual } from '@dfs/contracts'

export const visualsCopy = bilingual({
  zh: {
    noProject: () => '这个工程没有项目 ID，不能请求生成画面',
    hostDown: (detail: string) => `读不到工作台的视频平台设置：${detail}`,
    noPlatform: () => '还没选视频平台。请负责人在工作台设置的“视频平台”里选一个并填 API key',
    noKey: (platform: string) => `还没填 ${platform} 的 API key。请负责人在工作台设置的“视频平台”里填`,
    noMaterial: (id: string) => `没有配图素材 ${id}`,
    filled: () => '这个配图素材已经有画面，要重新生成先取消关联',
    running: (id: string) => `这个配图素材正在生成（${id}），等它结束或先取消`,
    needPrompt: () => '要写提示词',
    longPrompt: (limit: string) => `提示词最多 ${limit} 字`,
    badSeconds: (range: string) => `时长要是整数秒，这个平台能做 ${range} 秒`,
    fileMissing: (name: string) => `${name}：素材库里读不到这个文件`,
    badImage: (name: string) => `${name} 不是 PNG 或 JPEG 图片`,
    badAudio: (name: string) => `${name} 不是 WAV 或 MP3 录音，先用 cut_voiceover 剪成 WAV`,
    tooBig: (name: string) => `${name} 超过平台能收的大小，录音先剪短，图片先压小`,
    smallImage: (name: string) => `${name} 太小或太长太扁，这个平台要两边都不小于 300 像素、宽高比在 0.4 到 2.5 之间`,
    unknown: (id: string) => `没有生成请求 ${id}`,
    decided: () => '请求已处理过，请看最新状态',
    ended: () => '这次生成已经结束',
    storing: () => '视频正在存进素材库，来不及取消',
    newer: () => '同一个配图素材有了新的请求，这条作废',
    platformChanged: () => '视频平台或型号换了，这条请求作废，没有提交。要用请重新请求',
    fileChanged: (name: string) => `${name} 和请求时不一样或读不到了，这条请求作废，没有提交。要用请重新请求`,
    materialGone: () => '配图素材已经删掉，这条请求作废，没有提交',
    materialFilled: () => '配图素材已经有画面，这条请求作废，没有提交',
    notSent: () => '提交前中断了，没有提交生成。要用请重新请求',
    uploadFailed: (detail: string) => `素材没传上去，没有提交生成：${detail}`,
    refused: (detail: string) => `平台没有接受：${detail}`,
    unsure: (detail: string) =>
      `没收到平台的回复，不确定有没有提交成功，不会自动重发。重新请求前先去平台核对，避免重复计费。${detail}`,
    platformFailed: (detail: string) => `平台生成失败：${detail}`,
    platformCancelled: () => '平台那边取消了这次生成',
    gone: () => '平台上查不到这次生成',
    tooLong: () => '等了超过 24 小时，不再等。到平台上看这次生成的结果',
    waiting: (detail: string) => `暂时查不到进度，会继续查：${detail}`,
    keyRefused: (detail: string) => `平台不认现在的 API key，改好后继续查：${detail}`,
    cancelWaiting: (detail: string) => `取消请求还没送到平台，会继续试：${detail}`,
    downloadFailed: (detail: string) => `视频还没取下来，会继续试：${detail}`,
    saveFailed: (detail: string) => `视频已取下，还没存进素材库，会继续试：${detail}`,
    resultGone: () => '视频一直没取下来，不再试。到平台上下载后存进素材库',
    finishedAnyway: () => '取消时平台已经做完，可能照样计费。结果没有存进素材库，也没有关联',
    noCancel: () => '平台没有取消接口，那边会继续做完，可能照样计费。这里不再等，结果不会存进素材库或关联',
    nothingSent: () => '已取消，没有提交生成',
    kept: () => '已存进素材库，没有关联：配图素材已经删掉、有了画面或暂时不能改',
  },
  en: {
    noProject: () => "This engine has no project ID, so it can't request visuals",
    hostDown: (detail: string) => `Couldn't read the console's video platform settings: ${detail}`,
    noPlatform: () =>
      'No video platform chosen. Ask the user to pick one and enter its API key under "Video platform" in the console settings',
    noKey: (platform: string) =>
      `No ${platform} API key. Ask the user to enter it under "Video platform" in the console settings`,
    noMaterial: (id: string) => `No visual ${id}`,
    filled: () => 'This visual already has media. Unlink it first to generate again',
    running: (id: string) => `This visual is being generated (${id}). Wait for it to end or cancel it first`,
    needPrompt: () => 'A prompt is required',
    longPrompt: (limit: string) => `The prompt can be at most ${limit} characters`,
    badSeconds: (range: string) => `The length must be whole seconds; this platform makes ${range} seconds`,
    fileMissing: (name: string) => `${name}: can't read this file from the asset library`,
    badImage: (name: string) => `${name} isn't a PNG or JPEG image`,
    badAudio: (name: string) => `${name} isn't a WAV or MP3 recording. Cut it to WAV with cut_voiceover first`,
    tooBig: (name: string) =>
      `${name} is larger than the platform accepts. Cut the recording or shrink the image first`,
    smallImage: (name: string) =>
      `${name} is too small or too narrow: this platform needs at least 300 pixels on both sides and an aspect ratio from 0.4 to 2.5`,
    unknown: (id: string) => `No generation request ${id}`,
    decided: () => 'This request was already handled. See its latest state',
    ended: () => 'This generation has already ended',
    storing: () => "The video is being saved to the library, so it's too late to cancel",
    newer: () => 'Replaced by a newer request for the same visual',
    platformChanged: () =>
      'The video platform or model changed, so this request is void. Nothing was submitted. Request again to use it',
    fileChanged: (name: string) =>
      `${name} changed since the request or can't be read, so this request is void. Nothing was submitted. Request again to use it`,
    materialGone: () => 'The visual was deleted, so this request is void. Nothing was submitted',
    materialFilled: () => 'The visual already has media, so this request is void. Nothing was submitted',
    notSent: () => 'Interrupted before submitting. Nothing was submitted. Request again to use it',
    uploadFailed: (detail: string) => `Upload failed, nothing was submitted for generation: ${detail}`,
    refused: (detail: string) => `The platform did not accept it: ${detail}`,
    unsure: (detail: string) =>
      `No reply from the platform, so it's unclear whether the job was submitted. It won't be resent. Check the platform before requesting again to avoid paying twice. ${detail}`,
    platformFailed: (detail: string) => `The platform failed to generate it: ${detail}`,
    platformCancelled: () => 'The platform canceled this job',
    gone: () => "The platform can't find this job",
    tooLong: () => 'Stopped waiting after 24 hours. Check the result on the platform',
    waiting: (detail: string) => `Couldn't check progress, still trying: ${detail}`,
    keyRefused: (detail: string) =>
      `The platform rejects the current API key. Checking continues once it's fixed: ${detail}`,
    cancelWaiting: (detail: string) => `The cancellation hasn't reached the platform, still trying: ${detail}`,
    downloadFailed: (detail: string) => `The video isn't downloaded yet, still trying: ${detail}`,
    saveFailed: (detail: string) => `Downloaded but not in the asset library yet, still trying: ${detail}`,
    resultGone: () =>
      "The video couldn't be downloaded and retrying stopped. Download it from the platform and save it to the library",
    finishedAnyway: () =>
      'The platform had already finished when canceled and may still bill it. The result was not saved or linked',
    noCancel: () =>
      "The platform has no way to cancel. It will finish and may still bill it. The result won't be saved or linked",
    nothingSent: () => 'Canceled. Nothing was submitted for generation',
    kept: () => "Saved to the library but not linked: the visual was deleted, already has media or can't be edited now",
  },
})

export type VisualProblemCode = keyof typeof visualsCopy.zh

export interface VisualProblem {
  code: VisualProblemCode
  detail: string
}

export function problemText(copy: typeof visualsCopy.zh | typeof visualsCopy.en, { code, detail }: VisualProblem) {
  return (copy[code] as (detail: string) => string)(detail).trim()
}
