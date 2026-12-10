import { bilingual } from '@dfs/contracts'

export const curationAgentText = bilingual({
  zh: {
    unchanged: '原件这个文件没变，照上次的做了',
    addedBefore: '上次新加的，照样带上；原件改了的话看还对不对',
    changed: '原件这个文件变了：对着新原件看还要不要照上次的做',
    gone: '新原件里没有这个文件了',
    newSamePath: '新原件里有了同一路径的文件：看还要不要加',
    lostDraft: '上次整理好的文件找不到了，要重做',
    edit: '改',
    remove: '去',
    add: '加',
    restoredUnchanged: '负责人上次恢复过原样，新原件里这个文件没变：不再改',
    removedByOwner: '负责人上次去掉了助手新加的这个文件，新原件里也没有：不再加',
    restoredChanged:
      '负责人上次恢复过原样，新原件里这个文件变了：照新原件整理；改了、去了的话整理记录里标出"负责人上次恢复过"请负责人看',
    editorDocs:
      '资料里剪辑师写的文档只做技术处理（修引用、转编码、改路径），不加注、不加段落、不改意思；章节之间说法冲突、以哪章为准写进用法（update_draft）',
  },
  en: {
    unchanged: "This original file hasn't changed; done as last time",
    addedBefore: 'Added last time and carried over; if the originals changed, check it still fits',
    changed: 'This original file changed: check against the new originals whether to do it as last time',
    gone: 'The new originals no longer have this file',
    newSamePath: 'The new originals have a file at the same path: decide whether it still needs adding',
    lostDraft: 'The file curated last time is missing and needs redoing',
    edit: 'change',
    remove: 'remove',
    add: 'add',
    restoredUnchanged:
      "The user restored this to the original last time and it's unchanged in the new originals: leave it",
    removedByOwner:
      "The user removed this file the assistant added last time, and the new originals don't have it either: don't add it again",
    restoredChanged:
      'The user restored this to the original last time and it changed in the new originals: curate it from the new originals; if you change or remove it, mark "restored by the user last time" in the curation log for the user to look at',
    editorDocs:
      'Documents written by the video editor in the materials only get technical fixes (fixing references, converting encodings, changing paths): no added notes, no added paragraphs, no change in meaning; where chapters disagree, write which chapter wins into the usage (update_draft)',
  },
})
