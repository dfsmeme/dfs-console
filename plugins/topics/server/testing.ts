import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { HostProject } from '@dfs/contracts'
import { afterEach } from 'vitest'
import { DB_FILE, openDatabase } from './db.ts'
import { Leads } from './leads.ts'
import { Topics } from './topics.ts'

const undo: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const step of undo.splice(0).reverse()) await step()
})

export function later(step: () => void | Promise<void>) {
  undo.push(step)
}

export function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'dfs-topics-test-'))
  later(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }))
  return dir
}

export const NOW = new Date(2026, 11, 23, 9, 0, 0).getTime()
export const P1 = 'prj_01KD0000000000000000000001'
export const P2 = 'prj_01KD0000000000000000000002'
export const A1 = 'ast_01KD0000000000000000000001'
export const A2 = 'ast_01KD0000000000000000000002'

export function project(id: string, name: string, dir = `/work/${name}`): HostProject {
  return { id, name, title: name, dir } as HostProject
}

export function store() {
  const clock = { now: NOW }
  const db = openDatabase(path.join(tempDir(), DB_FILE))
  later(() => db.close())
  const leads = new Leads(db, () => clock.now)
  const topics = new Topics(db, leads, () => clock.now)
  return { db, leads, topics, clock }
}

export function entry(title: string, url: string, at: number | null = NOW - 60_000) {
  return { title, url, summary: `${title} 摘要`, publishedAt: at }
}

export const OUTLINES = [
  {
    title: '别再手动记会议纪要了',
    hook: '开场放一段四十分钟会议录音，十秒后弹出整理好的待办',
    sections: [
      { point: '先看结果：同一段录音交给三个工具', evidence: '录下三个工具各自的输出，标出漏掉的事项' },
      { point: '再讲设置：麦克风、语言和模板怎么选', evidence: '官方帮助页的语言列表和一次实际设置录屏' },
    ],
    ending: '给出适合谁用，请观众留言自己的会议时长',
  },
  {
    title: '免费额度到底够不够一个人用',
    hook: '把账单截图放大：上个月花了零元，但第三周就停了',
    sections: [
      { point: '拆开收费页，算清每分钟的价格', evidence: '收费页截图、换算表和计算过程' },
      { point: '按学生、自由职业、小团队算三笔账', evidence: '三种用量的假设和对应费用柱状图' },
    ],
    ending: '列出值得付费的界线，提醒价格会变',
  },
  {
    title: '我用它一周后又退回了纸笔',
    hook: '镜头对着垃圾桶里的打印稿：这些全是机器写错的话',
    sections: [
      { point: '讲三次翻车：人名、口音、插话', evidence: '翻车片段的原声和错字对照' },
      { point: '说明哪些场合必须人工复核', evidence: '医生和律师的公开使用规定' },
    ],
    ending: '留下一张复核清单，承认仍会在闲聊时使用',
  },
]

export function selected() {
  const all = store()
  all.topics.create(P1, 'AI 工具实测', '实测一款会议记录工具，时长一分钟')
  const ids = all.topics.submitOutlines(P1, 1, OUTLINES, 'tutorial')
  all.topics.select(P1, 2, ids[0] ?? '')
  return { ...all, ids }
}
