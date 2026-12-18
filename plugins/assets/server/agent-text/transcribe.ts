import { bilingual } from '@dfs/contracts'

export const transcribeText = bilingual({
  zh: {
    k34: (line: unknown, v1: unknown) => `${line}\n  逐字：${v1}`,
    k33: (name: unknown, id: unknown, mediaClock: unknown, MODEL_SOURCE: unknown, v4: unknown) =>
      `${name}（${id}），长 ${mediaClock}；本机转写：${MODEL_SOURCE}；${v4}`,
    k32: (length: unknown, from: unknown, last: unknown, v3: unknown) =>
      `共 ${length} 句；这页第 ${from}–${last} 句；${v3}`,
    k31: (v0: unknown) =>
      `起、止是秒：起点是句中第一个字的时间，终点是这段语音的结束或下一句的起点${v0}；全文就是各句按顺序连起来`,
    k30: '把素材库里的录音或带声音的视频在本机转成文字（不上传）：回全文和每句起止秒数，words: true 时再给每个字的起点。机器转写，可能有错字。',
    k29: '没转完时回进度，用同样的参数再调接着等；句子多时分页，下一页按回复开头写的 from 取。',
    k28: (formatBytes: unknown) => `第一次用要下载模型（约 ${formatBytes}）。`,
    k27: '素材 ID，ast_ 开头；录音或带声音的视频',
    k26: '每句再给每个字的起点（秒），默认不给',
    k25: '从第几句起，默认 1；翻页时照上一页开头写的填',
    k24: (TRANSCRIBE_WAIT_DEFAULT_SECONDS: unknown, TRANSCRIBE_WAIT_LIMIT_SECONDS: unknown) =>
      `没转完时最多等多少秒（默认 ${TRANSCRIBE_WAIT_DEFAULT_SECONDS}，最多 ${TRANSCRIBE_WAIT_LIMIT_SECONDS}）`,
    k23: '（这句没有逐字时间）',
    k22: (TRANSCRIBE_ASSET: unknown) => `用同样的参数再调用 ${TRANSCRIBE_ASSET} 接着等。`,
    k21: '已下完，正在解压、校验',
    k20: (formatBytes: unknown, formatBytes2: unknown) => `已下 ${formatBytes} / ${formatBytes2}`,
    k19: (MODEL_NAME: unknown, step: unknown, name: unknown, again: unknown) =>
      `第一次用，正在下载识别模型 ${MODEL_NAME}（int8，2024-07-17）和 silero VAD：${step}，好了就开始转 ${name}。${again}`,
    k18: (name: unknown, again: unknown) => `前面还有别的素材在转，${name} 排着队。${again}`,
    k17: (name: unknown, elapsedSeconds: unknown, again: unknown) =>
      `正在载入识别模型，准备转 ${name}（已用 ${elapsedSeconds} 秒）。${again}`,
    k16: (name: unknown, mediaClock: unknown, total: unknown, elapsedSeconds: unknown, again: unknown) =>
      `还在转 ${name}：已听到 ${mediaClock}${total}，已用 ${elapsedSeconds} 秒。${again}`,
    k15: '上次转好的，直接给',
    k14: (v0: unknown) => `转了 ${v0} 秒`,
    k13: '是机器转写，可能有识别错的字，请负责人核对',
    k12: '没听到说话',
    k11: (length: unknown) => `共 ${length} 句，from 超过了句数`,
    k10: (v0: unknown) => `下一页带 from: ${v0}，其余参数不变`,
    k9: '翻到底了',
    k8: '；逐字是每个字的起点',
    k7: '序号 | 起 | 止 | 句子',
    k6: '要给 asset_id',
    k5: 'words 写 true 或 false',
    k4: 'from 写从第几句起（不小于 1 的整数）',
    k3: 'wait_seconds 要是不小于 0 的数字',
    k2: (id: unknown) => `素材库里没有 ${id}`,
    k1: (name: unknown, v1: unknown) => `${name} 是${v1}，没有声音，转写不了`,
    k0: (id: unknown) => `素材库里没有 ${id}`,
    k45: (error: unknown) => `${error}。用同样的参数再调一次会重新试；还不行就把这句原话告诉负责人`,
    k44: (name: unknown, reason: unknown) =>
      `读不到「${name}」的原件（${reason}）：素材库里的文件不在或打不开。请负责人在素材库里看看这个素材；原件真的没了才需要重新上传`,
    k42: '阿里 FunAudioLLM 的 SenseVoice-Small（int8，2024-07-17），经 sherpa-onnx 在 CPU 上跑',
    k41: (v0: unknown) => `解压模型没成功：要用本机的 tar 和 bzip2，${v0}。装好 bzip2 后再调用一次会重新下载`,
    k40: (formatBytes: unknown, dir: unknown, formatBytes2: unknown) =>
      `空间不够：下载、解压识别模型要约 ${formatBytes}，${dir} 所在的盘只剩 ${formatBytes2}。腾出空间后再调用一次会重新下载`,
    k39: (name: unknown) => `模型文件 ${name} 校验没通过（sha256 对不上），已删掉。再调用一次会重新下载`,
    k38: (status: unknown) => `服务器回 ${status}`,
    k37: (v0: unknown) => `${v0} 秒没收到数据`,
    k36: (url: unknown, reason: unknown) => `下载识别模型没成功（${url}）：${reason}。联网后再调用一次会重新下载`,
    k35: (name: unknown, bytes: unknown, received: unknown) =>
      `下载的 ${name} 校验没通过（应为 ${bytes} 字节，收到 ${received} 字节），已删掉。再调用一次会重新下载`,
  },
  en: {
    k34: (line: unknown, v1: unknown) => `${line}\n  words: ${v1}`,
    k33: (name: unknown, id: unknown, mediaClock: unknown, MODEL_SOURCE: unknown, v4: unknown) =>
      `${name} (${id}), ${mediaClock} long; transcribed on this machine: ${MODEL_SOURCE}; ${v4}`,
    k32: (length: unknown, from: unknown, last: unknown, v3: unknown) =>
      `${length} sentences; this page has sentences ${from}–${last}; ${v3}`,
    k31: (v0: unknown) =>
      `start and end are seconds: the start is the time of the sentence's first word, the end is where that speech ends or the next sentence starts${v0}; the full text is the sentences joined in order`,
    k30: "Transcribe a recording or a video with sound from the asset library into text on this machine (nothing is uploaded): returns the full text and each sentence's start and end in seconds, and with words: true also the start of every word. Machine transcription, may contain wrong words.",
    k29: "If it isn't finished it returns progress; call again with the same parameters to keep waiting. Long transcripts are paged; get the next page with the from given at the top of the reply.",
    k28: (formatBytes: unknown) => `The first use downloads the model (about ${formatBytes}).`,
    k27: 'Asset ID, starting with ast_; a recording or a video with sound',
    k26: 'Also give the start (seconds) of every word in each sentence; off by default',
    k25: 'Which sentence to start from, default 1; when paging, use the value given at the top of the previous page',
    k24: (TRANSCRIBE_WAIT_DEFAULT_SECONDS: unknown, TRANSCRIBE_WAIT_LIMIT_SECONDS: unknown) =>
      `How many seconds to wait at most if it isn't finished (default ${TRANSCRIBE_WAIT_DEFAULT_SECONDS}, at most ${TRANSCRIBE_WAIT_LIMIT_SECONDS})`,
    k23: ' (no word timings for this sentence)',
    k22: (TRANSCRIBE_ASSET: unknown) => `Call ${TRANSCRIBE_ASSET} again with the same parameters to keep waiting.`,
    k21: 'downloaded, unpacking and verifying',
    k20: (formatBytes: unknown, formatBytes2: unknown) => `downloaded ${formatBytes} / ${formatBytes2}`,
    k19: (MODEL_NAME: unknown, step: unknown, name: unknown, again: unknown) =>
      `First use: downloading the speech model ${MODEL_NAME} (int8, 2024-07-17) and silero VAD: ${step}; transcribing ${name} starts once it's ready. ${again}`,
    k18: (name: unknown, again: unknown) => `Other assets are being transcribed first, ${name} is queued. ${again}`,
    k17: (name: unknown, elapsedSeconds: unknown, again: unknown) =>
      `Loading the speech model, getting ready to transcribe ${name} (${elapsedSeconds} s so far). ${again}`,
    k16: (name: unknown, mediaClock: unknown, total: unknown, elapsedSeconds: unknown, again: unknown) =>
      `Still transcribing ${name}: heard ${mediaClock}${total}, ${elapsedSeconds} s so far. ${again}`,
    k15: 'transcribed earlier, returned as is',
    k14: (v0: unknown) => `transcribed in ${v0} s`,
    k13: 'this is machine transcription and may have misheard words, ask the user to check it',
    k12: 'No speech heard',
    k11: (length: unknown) => `${length} sentences in total, from is past the last one`,
    k10: (v0: unknown) => `For the next page pass from: ${v0} and keep the other parameters`,
    k9: "That's the end",
    k8: '; words gives the start of each word',
    k7: '# | start | end | sentence',
    k6: 'Give asset_id',
    k5: 'words must be true or false',
    k4: 'from is the sentence to start from (a whole number of at least 1)',
    k3: 'wait_seconds must be a number not less than 0',
    k2: (id: unknown) => `No ${id} in the asset library`,
    k1: (name: unknown, v1: unknown) => `${name} is ${v1} and has no sound, so it can't be transcribed`,
    k0: (id: unknown) => `No ${id} in the asset library`,
    k45: (error: unknown) =>
      `${error}. Calling again with the same arguments tries again; if it still fails, tell the user this message as is`,
    k44: (name: unknown, reason: unknown) =>
      `Can't read the original of "${name}" (${reason}): the file in the asset library is missing or won't open. Ask the user to check this asset in the asset library; it only needs re-uploading if the original is really gone`,
    k42: 'Alibaba FunAudioLLM SenseVoice-Small (int8, 2024-07-17), run on the CPU through sherpa-onnx',
    k41: (v0: unknown) =>
      `Unpacking the model failed: it needs this machine's tar and bzip2, ${v0}. After installing bzip2, call again and it downloads again`,
    k40: (formatBytes: unknown, dir: unknown, formatBytes2: unknown) =>
      `Not enough space: downloading and unpacking the speech model needs about ${formatBytes}, the disk holding ${dir} has only ${formatBytes2} left. Free up space and call again to download again`,
    k39: (name: unknown) =>
      `Model file ${name} failed verification (sha256 mismatch) and was deleted. Call again to download again`,
    k38: (status: unknown) => `server answered ${status}`,
    k37: (v0: unknown) => `no data for ${v0} s`,
    k36: (url: unknown, reason: unknown) =>
      `Downloading the speech model failed (${url}): ${reason}. Connect to the network and call again to download again`,
    k35: (name: unknown, bytes: unknown, received: unknown) =>
      `The downloaded ${name} failed verification (expected ${bytes} bytes, got ${received}) and was deleted. Call again to download again`,
  },
})
