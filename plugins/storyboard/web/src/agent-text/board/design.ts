import { bilingual } from '@dfs/contracts'

export const designAgentText = bilingual({
  zh: {
    k17: (v0: unknown, id: unknown, v2: unknown) => `—— 第 ${v0} 个分镜 ${id}${v2} ——`,
    k16: (v0: unknown) => `配图素材：${v0}`,
    k15: '请在镜头表里给这几个分镜设计镜头，先读 skill『做设计』（shotlist-design）：',
    k14: '只设计落在这几个分镜里的镜头；镜头表里已有的先读再改。',
    k13: (what: unknown) => `${what}（暂无）`,
    k9: (name: unknown) => `「${name}」`,
    k8: (voice: unknown) => `口播：${voice}`,
    k7: '没有口播',
    k6: (visual: unknown) => `画面描述：${visual}`,
    k5: '、',
    k4: (notes: unknown) => `备注：${notes}`,
  },
  en: {
    k17: (v0: unknown, id: unknown, v2: unknown) => `—— Panel ${v0} ${id}${v2} ——`,
    k16: (v0: unknown) => `Image materials: ${v0}`,
    k15: 'Please design shots for these panels in the shot list; first read the skill "Design shots" (shotlist-design):',
    k14: 'Design only the shots falling in these panels; read the ones already in the shot list before changing them.',
    k13: (what: unknown) => `${what} (not yet)`,
    k9: (name: unknown) => ` "${name}"`,
    k8: (voice: unknown) => `Voiceover: ${voice}`,
    k7: 'No voiceover',
    k6: (visual: unknown) => `Visual description: ${visual}`,
    k5: ', ',
    k4: (notes: unknown) => `Notes: ${notes}`,
  },
})
