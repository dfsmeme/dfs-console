import { bilingual } from '@dfs/contracts'

export const shotJumpCopy = bilingual({
  zh: {
    notFound: (id: string | number | null | undefined) => `样片中未找到镜头 ${id}`,
    noMarker: (id: string | number | null | undefined) =>
      `代码中没有此镜头的标记（${id}）：尚未制作时在会话中继续制作样片，已制作时请助手补上标记`,
  },
  en: {
    notFound: (id: string | number | null | undefined) => `Shot ${id} not found in the sample`,
    noMarker: (id: string | number | null | undefined) =>
      `No marker for this shot in the code (${id}). If it isn't built yet, keep building the sample in the chat; if it is, ask the agent to add the marker`,
  },
})
