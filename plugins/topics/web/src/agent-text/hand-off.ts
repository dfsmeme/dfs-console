import { bilingual } from '@dfs/contracts'

export const handOffText = bilingual({
  zh: {
    outlines: {
      title: (topic: string) => `写三份大纲：${topic}`,
      text: '请照 skill『写选题大纲』（topic-outlines）为当前项目的选题写三份方向实质不同的完整大纲，用 submit_outlines 一次提交。提交后说明三份各自适合什么情况，等负责人在选题页选定，不要自己定，也不要开始取材。',
      stopped: '三份大纲可能还没有提交，可在选题页重新交给助手',
    },
    research: {
      title: (topic: string) => `取材和实测：${topic}`,
      text: '请照 skill『取材和实测』（topic-research）为当前项目选定的大纲取材：先处理负责人新补充的内容，再按大纲里每一段需要的支撑查资料或做真实操作，存进选题。做完说明每一段有什么支撑、还缺什么。',
      stopped: '取材可能没有做完，已保存的资料都在，可在选题页重新交给助手',
    },
  },
  en: {
    outlines: {
      title: (topic: string) => `Write three outlines: ${topic}`,
      text: 'Follow the skill "Write topic outlines" (topic-outlines) to write three complete outlines in substantially different directions for this project\'s topic and submit them together with submit_outlines. Then say what each one suits and wait for the owner to select one on the Topics page. Do not decide yourself or start research.',
      stopped: 'The three outlines may not have been submitted. They can be handed over again on the Topics page',
    },
    research: {
      title: (topic: string) => `Research and test: ${topic}`,
      text: 'Follow the skill "Research and testing" (topic-research) for the selected outline of this project: handle what the owner newly supplied first, then find sources or perform real operations for the support each part needs, and save them to the topic. Finish by saying what supports each part and what is still missing.',
      stopped:
        'Research may not be finished. Everything saved is kept, and it can be handed over again on the Topics page',
    },
  },
})
