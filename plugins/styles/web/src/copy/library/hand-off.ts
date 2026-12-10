import { bilingual } from '@dfs/contracts'

export const handOffCopy = bilingual({
  zh: {
    handedOff: '已填入对话',
    draft: '让助手起草',
    check: '让助手核对用法',
    style: (name: string) => `风格 · ${name}`,
    curate: (name: string) => `整理风格 · ${name}`,
    interrupted: '整理断了，还没存成一版；暂存的改动都在，可以在风格页点「重新交给助手」接着整理',
    quoted: (text: string) => `「${text}」`,
  },
  en: {
    handedOff: 'Added to the chat',
    draft: 'Ask agent to draft',
    check: 'Ask agent to check usage',
    style: (name: string) => `Style · ${name}`,
    curate: (name: string) => `Curate style · ${name}`,
    interrupted:
      'Curation was interrupted and no version was saved. Draft changes are kept. Click "Hand to agent again" on the style page to continue',
    quoted: (text: string) => `"${text}"`,
  },
})
