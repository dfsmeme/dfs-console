import { bilingual } from '@dfs/contracts'

export const editText = bilingual({
  zh: {
    noLayer: (id: string) => `没有图层 ${id}`,
    sameKind: (id: string) => `图层 ${id} 的种类不能改，换种类请新建一层`,
    badLayer: (id: string, reason: string) => `图层 ${id}：${reason}`,
    idTaken: (id: string) => `ID ${id} 已经用了`,
    splitOutside: (id: string, start: number, end: number) => `图层 ${id} 只在 ${start}–${end} 秒，切点要在中间`,
    beforeStart: '有图层会移到 0 秒以前',
    opAt: (index: number, reason: string) => `第 ${index} 个改动：${reason}`,
    nothingWritten: (wrong: string[], count: number) =>
      `有 ${count} 个改动不对，这次都没有写进去${wrong.length < count ? `，先列 ${wrong.length} 个` : ''}\n${wrong.join('\n')}`,
    removeWhich: 'remove 写 id 或 ids',
    getEdit:
      '读网页工程的图层文件 edit.json：版本、片子的尺寸片长和每一层的内容。数组靠后的盖住靠前的，工程自己画的画面在最底下。负责人会在时间线上手改，改之前先读。',
    startEdit:
      '按分镜表铺初剪：口播按录音段接起来，画面用配图素材和选好的片段，素材自动加进工程，片长跟着变。没有录音的按语速估时间，缺画面的列出来。已经有图层时不做。',
    captions: '是否给每句口播加一层字幕，默认不加',
    editLayers:
      '改图层。照 get_edit 给的 revision 写，期间被改过就拒绝，重读后再改。改动按顺序做，有一个不对就都不写。图层超出片长时片长自动变长。动效图层的写法见说明「图层和动效」。',
    revision: 'get_edit 或上次改完返回的 revision',
    ops: 'put 新建或改一层：已有的 ID 只写要改的字段，params 也只写要改的参数；新的要写 kind、start、duration，above 是放在哪一层上面（null 放最底）。remove 删。split 在 at 秒切成两段，后一段用 new_id。move 换上下顺序。shift 把 from 秒及以后开始的层整体挪 by 秒',
    duration: '要改片长时写，单位秒，不会短过图层',
    layer:
      '共有字段 id（1–32 个字母、数字、_ 或 -）、kind、name、start、duration、hidden，单位秒和画布像素。video：src、from、speed（0.1–4）、volume（默认 0）、fit、crop。image：src、fit、crop。crop 只取素材的一块 {x,y,width,height}，按素材宽高的比例写 0–1，null 是整个素材，取出的那块再按 fit 放进 box。audio：src、from、speed、volume。text：text、size、color、bold、align、outline、background。motion：module、controls、params。除 audio 外都有 box（{x,y,width,height}，不写是整个画面）、opacity；都有 fadeIn、fadeOut。src、module 相对 index.html',
    badArguments: (reason: string) => `参数不对：${reason}`,
    missing: (files: string) => `这些文件在工程里找不到：${files}。先用 add_asset 加素材，或先写好动效模块，再改图层`,
    saved: (count: number, duration: number) => `已写进 edit.json：${count} 层，片长 ${duration} 秒`,
    worktree: (dir: string) => `改的是这个对话的工作树 ${dir} 里的那一份`,
    left: '还要处理：',
    empty: '还没有图层',
    needConsole: '要在工作台里打开项目才能改图层',
  },
  en: {
    noLayer: (id: string) => `No layer ${id}`,
    sameKind: (id: string) => `The kind of layer ${id} can't change. Create a new layer instead`,
    badLayer: (id: string, reason: string) => `Layer ${id}: ${reason}`,
    idTaken: (id: string) => `ID ${id} is taken`,
    splitOutside: (id: string, start: number, end: number) =>
      `Layer ${id} only spans ${start}–${end} s, so the cut must fall inside`,
    beforeStart: 'Some layers would start before 0 s',
    opAt: (index: number, reason: string) => `Change ${index}: ${reason}`,
    nothingWritten: (wrong: string[], count: number) =>
      `${count} ${count === 1 ? 'change is' : 'changes are'} wrong, so nothing was written${wrong.length < count ? `. The first ${wrong.length}` : ''}\n${wrong.join('\n')}`,
    removeWhich: 'remove needs id or ids',
    getEdit:
      "Read the web project's layer file edit.json: revision, video size and duration, and every layer. Later layers cover earlier ones, and the project's own picture is at the bottom. The user edits these by hand on the timeline, so read before editing.",
    startEdit:
      'Lay a rough cut from the storyboard: voiceover joined from the recorded takes, pictures from the visual assets and their chosen segments. Assets are added to the project and the duration follows. Lines without a recording are estimated from speaking pace, and missing pictures are listed. Refused when there are layers already.',
    captions: 'Whether to add a caption layer for every line, off by default',
    editLayers:
      'Edit layers against the revision from get_edit. If they changed since, the edit is refused: read again first. Changes run in order, and if one is wrong nothing is written. The duration grows when layers run past it. For motion layers see the "Layers and motion" guide.',
    revision: 'The revision from get_edit or the last edit',
    ops: 'put creates or edits a layer: for an existing ID give only the fields to change, and only the params to change; a new one needs kind, start and duration, and above is the layer to sit on (null for the bottom). remove deletes. split cuts at second at, and the later part takes new_id. move changes the stacking order. shift moves every layer starting at or after from by by seconds',
    duration: 'Set to change the duration in seconds; never shorter than the layers',
    layer:
      'Shared fields: id (1–32 letters, digits, _ or -), kind, name, start, duration, hidden, in seconds and canvas pixels. video: src, from, speed (0.1–4), volume (0 by default), fit, crop. image: src, fit, crop. crop keeps one part of the source, {x,y,width,height} as 0–1 shares of its width and height, null for all of it; that part is then fitted into box. audio: src, from, speed, volume. text: text, size, color, bold, align, outline, background. motion: module, controls, params. All but audio have box ({x,y,width,height}, the full frame when omitted) and opacity; all have fadeIn and fadeOut. src and module are relative to index.html',
    badArguments: (reason: string) => `Bad arguments: ${reason}`,
    missing: (files: string) =>
      `Not found in the project: ${files}. Add the assets with add_asset or write the motion module first, then edit the layers`,
    saved: (count: number, duration: number) => `Written to edit.json: ${count} layers, ${duration} s long`,
    worktree: (dir: string) => `Edited the copy in this conversation's worktree ${dir}`,
    left: 'Still to do:',
    empty: 'No layers yet',
    needConsole: 'Open the project in the console to edit layers',
  },
})
