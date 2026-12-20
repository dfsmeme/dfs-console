import { bilingual } from '@dfs/contracts'

export const rendersText = bilingual({
  zh: {
    k50: (v0: unknown) => `resolution 只能是 ${v0}`,
    k49: (v0: unknown) => `没存进素材库：${v0}；成片留在工程里，负责人能在出片标签里再存一次`,
    k48: (out: unknown, v1: unknown, v2: unknown) => `成片：${out}${v1}${v2}`,
    k47: (durationText: unknown, v1: unknown) => `用了 ${durationText}${v1}`,
    k45: (RENDER_STATUS: unknown) =>
      `把项目的工程渲成成片（Remotion 出一个合成，HyperFrames 出 index.html），放在 out/<成片名>.mp4，出完存进素材库、记进出片记录。出片要求不写时沿用上次。后台出、马上返回，用 ${RENDER_STATUS} 查进度；一个项目同时只出一片，用的是调用这一刻的工程。`,
    k44: (DEFAULT_COMPOSITION: unknown) =>
      `Remotion 工程的合成 id，不写是 ${DEFAULT_COMPOSITION}；HyperFrames 工程只出根合成，不用写`,
    k43: '成片名（不带 .mp4，只用字母、数字、_、-、.），不写是 <短名>_r<下一轮>；不能和 out/ 里已有的重名',
    k42: '一句话：这一轮改了什么',
    k41: (ORIGINAL: unknown) =>
      `分辨率：${ORIGINAL} 是合成的原样，别的是短边的像素（HyperFrames 只能出和合成同比例的 1080p、1440p、4k，放大只能整数倍）`,
    k40: (DEFAULT: unknown) => `帧率：${DEFAULT} 是合成的帧率；只有 HyperFrames 能改，Remotion 工程写了也按合成的`,
    k39: (DEFAULT: unknown) =>
      `画质：${DEFAULT} 照引擎的默认（Remotion CRF 18，HyperFrames CRF 16），draft 草稿（CRF 28，快），standard 标准（CRF 18），high 高（CRF 15）`,
    k38: (OFF: unknown, LOUDNESS_MIN: unknown, LOUDNESS_MAX: unknown) =>
      `响度：${OFF} 不处理，或者要统一到的 LUFS（${LOUDNESS_MIN} 到 ${LOUDNESS_MAX}，比如 -14），出完用 ffmpeg 两遍 loudnorm 统一`,
    k37: (WAIT_LIMIT_SECONDS: unknown) =>
      `看正在出的那一片在哪一步、画面渲到百分之几、用了多久、估计还要多久；没在出时看最近一次的结果：成片在哪、出片要求、时长分辨率大小响度、存进素材库没有，失败的写哪一步、原因和日志的最后几行；后面列最近几次出片。wait_seconds（最多 ${WAIT_LIMIT_SECONDS}）给了且正在出时，等到出完或这么久再回，方便等着出完。`,
    k36: '正在出时最多等多少秒',
    k35: '停下正在出的那一片：结束出片的进程，删掉临时文件和没出完的成片，记进出片记录（停下了）。',
    k34: (noEngineName: unknown) => `${noEngineName}：请负责人在时间线里指定项目目录`,
    k33: '、',
    k32: 'composition 要是合成 id（字符串）',
    k31: 'name 要是成片名（字符串）',
    k30: 'note 要是一句话（字符串）',
    k29: (assetId: unknown) => `已存进素材库（素材 ID ${assetId}）`,
    k28: '正在存进素材库',
    k27: '原因未知',
    k26: (round: unknown, name: unknown, whereText: unknown, durationText: unknown) =>
      `最近一次出片：第 ${round} 轮 ${name} 出好了（${whereText}，用了 ${durationText}）。`,
    k25: '（工程里已经没有这个文件了）',
    k24: (mediaText: unknown) => `，${mediaText}`,
    k23: (settingsText: unknown) => `出片要求：${settingsText}`,
    k22: (link: unknown) => `能点的地址（在工作台里看这一片）：${link}`,
    k21: (recordTarget: unknown) => `最近一次出片：${recordTarget} 中途停下了，没有成片；没出成的不占轮次。`,
    k20: '\n\n请看看',
    k19: (v0: unknown) => `日志的最后 ${v0} 行：`,
    k18: '改好以后再调 render 重新出。',
    k17: (round: unknown, name: unknown, whereText: unknown, v3: unknown, jobStageText: unknown) =>
      `正在出第 ${round} 轮 ${name}（${whereText}，${v3}点的）：${jobStageText}`,
    k16: (settingsText: unknown) => `出片要求：${settingsText}`,
    k15: (framesText: unknown) => `画面：${framesText}`,
    k14: (eta: unknown) => `，估计还要 ${eta}`,
    k13: '，还估不出要多久',
    k12: '日志的最后几行：',
    k11: (link: unknown) => `能点的地址（在工作台里看进度）：${link}`,
    k10: '当前视频工程还没在工作台里出过片。',
    k9: '出片记录（新的在前）：',
    k8: '最近一次成片以后那份工程又改过。',
    k7: (error: unknown) => `没开始出片：${error}`,
    k6: (round: unknown, name: unknown, whereText: unknown, out: unknown) =>
      `开始出第 ${round} 轮 ${name}（${whereText}），成片会放在 ${out}。`,
    k5: (settingsText: unknown) => `出片要求：${settingsText}`,
    k4: '在后台出，用 render_status 查进度（可以带 wait_seconds 等一会儿）；出完会自动存进素材库、记进出片记录。',
    k3: '用的是这一刻的工程：现在再改代码，这一片里没有，下一次出片才有。',
    k2: (link: unknown) => `能点的地址（在工作台里看进度）：${link}`,
    k1: '停下了：出片的进程已结束，临时文件和没出完的成片删掉了，出片记录里记着"停下了"。',
    k0: (name: unknown) => `没有工具 ${name}`,
    remoteSnapshot:
      '用的是这一刻工程的只读快照：现在再改代码，这一片里没有，下一次出片才有。成片留在项目所在的那台电脑上，不传回来。',
    remoteLink: (link: unknown) =>
      `成片和进度在项目所在的那台电脑上，不传回来；这是那台电脑工作台里的地址，要在那台电脑本机（或连着它的设备）上打开：${link}`,
  },
  en: {
    k50: (v0: unknown) => `resolution must be one of ${v0}`,
    k49: (v0: unknown) =>
      `Not saved to the asset library: ${v0}; the render stays in the engine, and the user can save it again from the Renders tab`,
    k48: (out: unknown, v1: unknown, v2: unknown) => `Render: ${out}${v1}${v2}`,
    k47: (durationText: unknown, v1: unknown) => `Took ${durationText}${v1}`,
    k45: (RENDER_STATUS: unknown) =>
      `Render the project's engine into a finished video (Remotion renders one composition, HyperFrames renders index.html) at out/<render name>.mp4; when done it is saved to the asset library and logged in the render history. Settings you leave out keep last time's values. Runs in the background and returns right away; check progress with ${RENDER_STATUS}. A project renders one video at a time, using the engine as it is at the moment of the call.`,
    k44: (DEFAULT_COMPOSITION: unknown) =>
      `Composition id of a Remotion engine, default ${DEFAULT_COMPOSITION}; HyperFrames engines only render the root composition, leave it out`,
    k43: 'Render name (without .mp4; only letters, digits, _, -, .), default <short name>_r<next round>; must not match a file already in out/',
    k42: 'One sentence: what this round changed',
    k41: (ORIGINAL: unknown) =>
      `Resolution: ${ORIGINAL} keeps the composition's size, the others are short-side pixels (HyperFrames only renders 1080p, 1440p and 4k at the composition's aspect ratio, and only scales up by whole multiples)`,
    k40: (DEFAULT: unknown) =>
      `Frame rate: ${DEFAULT} is the composition's frame rate; only HyperFrames can change it, Remotion engines always use the composition's`,
    k39: (DEFAULT: unknown) =>
      `Quality: ${DEFAULT} follows the engine's default (Remotion CRF 18, HyperFrames CRF 16), draft (CRF 28, fast), standard (CRF 18), high (CRF 15)`,
    k38: (OFF: unknown, LOUDNESS_MIN: unknown, LOUDNESS_MAX: unknown) =>
      `Loudness: ${OFF} leaves it alone, or a target LUFS (${LOUDNESS_MIN} to ${LOUDNESS_MAX}, e.g. -14) normalized after rendering with a two-pass ffmpeg loudnorm`,
    k37: (WAIT_LIMIT_SECONDS: unknown) =>
      `While a render runs: which step it is on, what percent of frames are done, how long it has taken and roughly how long is left. When nothing is rendering: the latest result — where the video is, the settings, duration, resolution, size and loudness, whether it was saved to the asset library; for a failure, the step, the reason and the last log lines. Recent renders are listed after that. When wait_seconds (at most ${WAIT_LIMIT_SECONDS}) is given and a render is running, it waits until the render finishes or that long, so you can wait for it.`,
    k36: 'How many seconds to wait at most while rendering',
    k35: 'Stop the render in progress: end the render process, delete temp files and the unfinished video, and log it in the render history (stopped).',
    k34: (noEngineName: unknown) => `${noEngineName}: ask the user to choose the project folder in the timeline`,
    k33: ', ',
    k32: 'composition must be a composition id (string)',
    k31: 'name must be a render name (string)',
    k30: 'note must be one sentence (string)',
    k29: (assetId: unknown) => `Saved to the asset library (asset ID ${assetId})`,
    k28: 'Saving to the asset library',
    k27: 'unknown reason',
    k26: (round: unknown, name: unknown, whereText: unknown, durationText: unknown) =>
      `Latest render: round ${round} ${name} finished (${whereText}, took ${durationText}).`,
    k25: ' (the file is no longer in the engine)',
    k24: (mediaText: unknown) => `, ${mediaText}`,
    k23: (settingsText: unknown) => `Render settings: ${settingsText}`,
    k22: (link: unknown) => `Link (view this render in the console): ${link}`,
    k21: (recordTarget: unknown) =>
      `Latest render: ${recordTarget} was stopped partway, no video; renders that don't finish don't use up a round.`,
    k20: '\n\nPlease find out',
    k19: (v0: unknown) => `Last ${v0} lines of the log:`,
    k18: 'Once fixed, call render again.',
    k17: (round: unknown, name: unknown, whereText: unknown, v3: unknown, jobStageText: unknown) =>
      `Rendering round ${round} ${name} (${whereText}, started by ${v3}): ${jobStageText}`,
    k16: (settingsText: unknown) => `Render settings: ${settingsText}`,
    k15: (framesText: unknown) => `Frames: ${framesText}`,
    k14: (eta: unknown) => `, about ${eta} left`,
    k13: ", can't estimate the time left yet",
    k12: 'Last lines of the log:',
    k11: (link: unknown) => `Link (watch progress in the console): ${link}`,
    k10: 'The current video project has no renders in the console yet.',
    k9: 'Render history (newest first):',
    k8: 'The engine has changed since the latest render.',
    k7: (error: unknown) => `Render didn't start: ${error}`,
    k6: (round: unknown, name: unknown, whereText: unknown, out: unknown) =>
      `Started rendering round ${round} ${name} (${whereText}); the video will be at ${out}.`,
    k5: (settingsText: unknown) => `Render settings: ${settingsText}`,
    k4: 'It renders in the background; check progress with render_status (wait_seconds lets it wait a while); when done it is saved to the asset library and logged in the render history automatically.',
    k3: "It uses the engine as it is right now: code you change now won't be in this render, only in the next one.",
    k2: (link: unknown) => `Link (watch progress in the console): ${link}`,
    k1: 'Stopped: the render process has ended, temp files and the unfinished video were deleted, and the render history records "stopped".',
    k0: (name: unknown) => `No tool ${name}`,
    remoteSnapshot:
      "It uses a read-only snapshot of the engine as it is right now: code you change now won't be in this render, only in the next one. The video stays on the computer that holds the project and is not sent back.",
    remoteLink: (link: unknown) =>
      `The video and progress live on the computer that holds the project and are not sent back. This address belongs to that computer's console; open it there (or on a device connected to it): ${link}`,
  },
})
