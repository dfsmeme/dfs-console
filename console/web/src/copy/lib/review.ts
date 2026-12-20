import { bilingual } from '@dfs/contracts'

export const reviewCopy = bilingual({
  zh: {
    title: (count: number) => `意见 · ${count} 条`,
    edit: '修改意见',
    remove: '删除意见',
    save: '保存',
    cancel: '取消',
    picture: '带图',
    plain: '无图',
    skipped: '本次不带图',
    limited: '浏览器存储空间不足，只保留文字和位置',
    error: '输入框内容保存失败，请检查浏览器存储空间和权限',
    changed: '内容已变更或正在发送，请核对输入框内容',
    full: '添加意见前需先移除一张附件卡片',
    long: '意见超过单张卡片的字数上限，请精简后再发送',
  },
  en: {
    title: (count: number) => `Notes · ${count}`,
    edit: 'Edit note',
    remove: 'Delete note',
    save: 'Save',
    cancel: 'Cancel',
    picture: 'With image',
    plain: 'No image',
    skipped: 'Image omitted',
    limited: 'Browser storage is low. Only text and locations were saved',
    error: 'Couldn’t save the draft. Check browser storage and permissions',
    changed: 'The draft changed or is being sent. Check the draft',
    full: 'Remove an attachment card to make room for notes',
    long: 'Notes exceed the card length limit. Shorten them before sending',
  },
})
