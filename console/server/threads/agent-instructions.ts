import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  AGENT_ENGLISH_SUFFIX,
  AGENT_GUIDE_PART_LIMIT,
  AGENT_SKILL_DESCRIPTION_LIMIT,
  AGENT_SKILL_FILE,
  AGENT_SKILL_LIMIT,
  type AgentGuidePart,
  AgentSkillName,
  agentGuideApplies,
  agentTextFile,
  agentTextLimit,
  collectStages,
  copyOf,
  type Engine,
  type HostStage,
  type Language,
  type LocalizedText,
  localized,
  type StageDeclaration,
  stagesForEngine,
  type WindowKind,
  withDetail,
} from '@dfs/contracts'
import { type AgentInstructionsView, CONSOLE_MCP_NAME, type OpeningTopicView } from '../../shared/api.ts'
import { instructionsAgentText, VIEW_CONTEXT_TAG } from '../agent-text/threads/instructions.ts'
import { codexSandboxNote } from '../agents/modes.ts'
import { type AgentSkills, SKILLS_PLUGIN_NAME } from '../agents/skills.ts'
import { agentInstructionsCopy } from '../copy/threads/agent-instructions.ts'
import type { LoadedPlugin } from '../plugins/manifests.ts'
import { viewLinkInstructions } from './link-instructions.ts'
import { type RemovedSkills, skillKey } from './removed-skills.ts'

const PREVIEW_THREAD = 'THREAD'
const SKILL_FRONT = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

type TopicId = keyof (typeof instructionsAgentText)['zh']['topics']

function textOf(language: Language) {
  return instructionsAgentText[language]
}

function readingNote(language: Language) {
  return textOf(language).reading(CONSOLE_MCP_NAME).join('\n')
}

function workNote(language: Language) {
  return textOf(language).work.join('\n')
}

export interface GuideSection {
  file: string
  title: LocalizedText
  summary: LocalizedText
  engines: Engine[] | null
  flow: boolean
  stage: string | null
  text: string
  problem: string | null
}

export interface SkillText {
  description: string
  title: string
  summary: string
  file: string
  body: string
}

export interface SkillSource extends SkillText {
  name: string
  dir: string
  problem: string | null
  removedAt: number | null
  en: SkillText | null
}

export function skillIn(skill: SkillSource, language: Language): SkillText {
  return language === 'en' && skill.en ? skill.en : skill
}

export interface AgentSource {
  plugin: string
  name: LocalizedText
  dir: string
  guide: GuideSection[]
  guideEn: GuideSection[]
  skills: SkillSource[]
  stages: StageDeclaration[]
  problem: string | null
}

export function charCount(text: string) {
  return [...text].length
}

function readText(file: string) {
  try {
    return { text: readFileSync(file, 'utf8').trim(), error: null }
  } catch (error) {
    return { text: '', error: (error as Error).message }
  }
}

function readGuidePart(dir: string, part: AgentGuidePart, language: Language): GuideSection {
  const file = agentTextFile(part.file, language)
  const base = {
    file: part.file,
    title: part.title,
    summary: part.summary,
    engines: part.engines ?? null,
    flow: part.flow ?? false,
    stage: part.stage ?? null,
  }
  const read = readText(join(dir, file))
  const fallback = language === 'en' && read.error && existsSync(join(dir, part.file))
  const { text, error } = fallback ? readText(join(dir, part.file)) : read
  const limit = agentTextLimit(AGENT_GUIDE_PART_LIMIT, language)
  const copy = copyOf(agentInstructionsCopy)
  if (error) return { ...base, text, problem: withDetail(copy.readFailed(file), error) }
  if (!text) return { ...base, text, problem: copy.empty(file) }
  if (charCount(text) > limit) return { ...base, text, problem: copy.tooLong(file, limit) }
  return { ...base, text, problem: null }
}

function unquote(value: string) {
  return value.trim().replace(/^(['"])(.*)\1$/, '$2')
}

function frontField(front: string, key: string) {
  const line = front.split(/\r?\n/).find((each) => each.startsWith(`${key}:`))
  return line ? unquote(line.slice(key.length + 1)) : ''
}

function frontMetadata(front: string) {
  const lines = front.split(/\r?\n/)
  const start = lines.findIndex((line) => /^metadata:\s*$/.test(line))
  const fields = new Map<string, string>()
  if (start < 0) return fields
  for (const line of lines.slice(start + 1)) {
    const match = /^\s+([A-Za-z0-9_-]+):(.*)$/.exec(line)
    if (!match?.[1]) break
    fields.set(match[1], unquote(match[2] ?? ''))
  }
  return fields
}

function skillProblem(name: string, description: string, folder: string, text: string, language: Language) {
  const copy = copyOf(agentInstructionsCopy)
  if (!SKILL_FRONT.test(text)) return copy.noFront
  if (!AgentSkillName.safeParse(name).success) return copy.badName
  if (name !== folder) return copy.nameMismatch(folder)
  if (!description) return copy.noDescription
  if (charCount(description) > agentTextLimit(AGENT_SKILL_DESCRIPTION_LIMIT, language))
    return copy.descriptionTooLong(agentTextLimit(AGENT_SKILL_DESCRIPTION_LIMIT, language))
  if (charCount(text) > agentTextLimit(AGENT_SKILL_LIMIT, language))
    return copy.skillTooLong(agentTextLimit(AGENT_SKILL_LIMIT, language))
  return null
}

function readSkillText(dir: string, folder: string, language: Language) {
  const name = agentTextFile(AGENT_SKILL_FILE, language)
  const file = join(dir, name)
  const { text, error } = readText(file)
  const front = SKILL_FRONT.exec(text)?.[1] ?? ''
  const metadata = frontMetadata(front)
  const skillName = frontField(front, 'name') || folder
  const description = frontField(front, 'description')
  const problem = error
    ? withDetail(copyOf(agentInstructionsCopy).readFailed(name), error)
    : skillProblem(skillName, description, folder, text, language)
  return {
    name: skillName,
    problem,
    text: {
      description,
      title: metadata.get('title') || skillName,
      summary: metadata.get('summary') || description,
      file,
      body: text.replace(SKILL_FRONT, '').trim(),
    },
  }
}

function readSkill(root: string, folder: string): SkillSource {
  const dir = join(root, folder)
  const zh = readSkillText(dir, folder, 'zh')
  const hasEn = existsSync(join(dir, agentTextFile(AGENT_SKILL_FILE, 'en')))
  const en = hasEn ? readSkillText(dir, folder, 'en') : null
  const enProblem = en?.problem ? `${agentTextFile(AGENT_SKILL_FILE, 'en')}: ${en.problem}` : null
  return {
    name: zh.name,
    ...zh.text,
    dir,
    problem: zh.problem ?? enProblem,
    removedAt: null,
    en: en && !en.problem ? en.text : null,
  }
}

function readSkills(dir: string, skills: string | undefined): { skills: SkillSource[]; problem: string | null } {
  if (!skills) return { skills: [], problem: null }
  const root = join(dir, skills)
  let folders: string[]
  try {
    folders = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  } catch (error) {
    return {
      skills: [],
      problem: withDetail(copyOf(agentInstructionsCopy).skillsDirFailed(skills), (error as Error).message),
    }
  }
  return { skills: folders.map((folder) => readSkill(root, folder)), problem: null }
}

export function readAgentSources(
  plugins: readonly Pick<LoadedPlugin, 'manifest' | 'dir'>[],
  removed: RemovedSkills = new Map(),
): AgentSource[] {
  const seen = new Set<string>()
  return plugins
    .filter((plugin) => plugin.manifest.agentGuide.length || plugin.manifest.skills || plugin.manifest.stages.length)
    .map((plugin) => {
      const { skills, problem } = readSkills(plugin.dir, plugin.manifest.skills)
      for (const skill of skills) {
        if (!skill.problem && seen.has(skill.name)) skill.problem = copyOf(agentInstructionsCopy).duplicate(skill.name)
        seen.add(skill.name)
        skill.removedAt = removed.get(skillKey(plugin.manifest.id, skill.name)) ?? null
      }
      return {
        plugin: plugin.manifest.id,
        name: plugin.manifest.name,
        dir: plugin.dir,
        guide: plugin.manifest.agentGuide.map((part) => readGuidePart(plugin.dir, part, 'zh')),
        guideEn: plugin.manifest.agentGuide.map((part) => readGuidePart(plugin.dir, part, 'en')),
        skills,
        stages: plugin.manifest.stages,
        problem,
      }
    })
}

function removedNames(sources: readonly AgentSource[]) {
  if (!sources.some((source) => source.skills.some((skill) => skill.removedAt !== null))) return []
  const usable = new Set(usableSkills(sources).map((skill) => skill.name))
  const names = sources.flatMap((source) =>
    source.skills.filter((skill) => skill.removedAt !== null && !usable.has(skill.name)).map((skill) => skill.name),
  )
  return [...new Set(names)]
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function markRemoved(text: string, names: readonly string[], language: Language) {
  const mark = textOf(language).removedMark
  return names.reduce(
    (marked, name) =>
      marked.replace(new RegExp(`(?<![a-z0-9-])${escapeRegExp(name)}(?![a-z0-9-])`, 'g'), `${name}${mark}`),
    text,
  )
}

function removedNote(names: readonly string[], language: Language) {
  const text = textOf(language)
  return text.removedNote(names.join(text.nameSeparator))
}

interface PlacedPart {
  source: AgentSource
  part: GuideSection
  text: string
}

function stageLine(at: number, stage: HostStage, skills: ReadonlyMap<string, SkillSource>, language: Language) {
  const text = textOf(language)
  const said = [localized(stage.summary, language), localized(stage.guide, language)].flatMap((each) =>
    each ? [each.replace(/[\u3002.\uff1b;]$/, '')] : [],
  )
  const line = text.stageLine(at, localized(stage.name, language), said.join(text.stageSaidSeparator))
  const skill = stage.skill ? skills.get(stage.skill) : undefined
  return skill ? text.stageSkill(line, skillIn(skill, language).title, skill.name) : line
}

function stageLines(
  sources: readonly AgentSource[],
  stages: readonly HostStage[],
  engine: Engine | null | 'all',
  language: Language,
) {
  const skills = new Map(
    sources.flatMap((source) => source.skills.filter((skill) => !skill.problem).map((skill) => [skill.name, skill])),
  )
  return (engine === 'all' ? stages : stagesForEngine(stages, engine)).map((stage, at) =>
    stageLine(at + 1, stage, skills, language),
  )
}

function guideOf(source: AgentSource, language: Language) {
  return language === 'en' ? source.guideEn : source.guide
}

function placedGuide(sources: readonly AgentSource[], engine: Engine | null | 'all', language: Language): PlacedPart[] {
  const stages = collectStages(
    sources.map((source) => ({ id: source.plugin, name: source.name, stages: source.stages })),
  )
  const stageRank = new Map(stages.map((stage, at) => [stage.id, at]))
  const pluginRank = new Map<string, number>()
  for (const [at, stage] of stages.entries()) {
    if (!pluginRank.has(stage.plugin)) pluginRank.set(stage.plugin, at)
  }
  const rank = (source: AgentSource) => pluginRank.get(source.plugin) ?? stages.length
  const parts = sources
    .toSorted((a, b) => rank(a) - rank(b))
    .flatMap((source) =>
      guideOf(source, language)
        .filter(
          (part) =>
            engine === 'all' || (!part.problem && agentGuideApplies({ engines: part.engines ?? undefined }, engine)),
        )
        .map((part) => ({ source, part, text: part.text })),
    )
  const flow = parts.find((each) => each.part.flow && !each.part.problem)
  if (flow) {
    const lines = stageLines(sources, stages, engine, language)
    if (lines.length) flow.text += `\n\n${lines.join('\n')}`
  }
  function order(each: PlacedPart) {
    if (each === flow) return -2
    if (each.part.stage === null) return -1
    return stageRank.get(each.part.stage) ?? stages.length
  }
  return parts.sort((a, b) => order(a) - order(b))
}

export function guideText(sources: readonly AgentSource[], engine: Engine | null, language: Language = 'zh') {
  const parts = placedGuide(sources, engine, language)
  if (!parts.length) return ''
  const removed = removedNames(sources)
  const text = textOf(language)
  return [
    text.guideHeading,
    text.guideIntro,
    ...(removed.length ? [removedNote(removed, language)] : []),
    ...parts.map((each) => markRemoved(each.text, removed, language)),
  ].join('\n\n')
}

export interface GuideTopic {
  topic: string
  title: string
  summary: string
}

export function guideTopics(sources: readonly AgentSource[], language: Language) {
  const plugins: GuideTopic[] = sources.flatMap((source) => {
    const parts = guideOf(source, language).filter((part) => !part.problem && !part.flow)
    const separator = textOf(language).nameSeparator
    return parts.length
      ? [
          {
            topic: source.plugin,
            title: localized(source.name, language),
            summary: parts.map((part) => localized(part.title, language)).join(separator),
          },
        ]
      : []
  })
  const skills: GuideTopic[] = usableSkills(sources).map((skill) => {
    const { title, summary } = skillIn(skill, language)
    return { topic: skill.name, title, summary }
  })
  return { plugins, skills }
}

export function guideOn(
  sources: readonly AgentSource[],
  topic: string | null,
  engine: Engine | null,
  language: Language,
): string | null {
  const removed = removedNames(sources)
  const marked = (texts: readonly string[]) =>
    [
      ...(removed.some((name) => texts.some((text) => text.includes(name))) ? [removedNote(removed, language)] : []),
      ...texts.map((text) => markRemoved(text, removed, language)),
    ].join('\n\n')
  const placed = placedGuide(sources, engine, language)
  if (topic === null)
    return marked([workNote(language), ...placed.filter(({ part }) => part.flow).map(({ text }) => text)])
  const skill = usableSkills(sources).find(({ name }) => name === topic)
  if (skill) return marked([skillIn(skill, language).body])
  if (removed.includes(topic)) return removedNote([topic], language)
  const parts = placed.filter(({ source, part }) => source.plugin === topic && !part.flow)
  return parts.length ? marked(parts.map(({ text }) => text)) : null
}

export interface WorktreePlace {
  branch: string
  dir: string
  mainDir: string
}

export function agentInstructions(input: {
  threadId: string
  windows: readonly WindowKind[]
  sources: readonly AgentSource[]
  engine: Engine | null
  worktree?: WorktreePlace | null
  language?: Language
}) {
  const { language = 'zh', worktree } = input
  const text = textOf(language)
  return [
    text.workbenchHeading,
    text.identity,
    worktree ? text.worktree(worktree.dir, worktree.branch, worktree.mainDir).join('\n') : null,
    readingNote(language),
    workNote(language),
    viewLinkInstructions(input.threadId, input.windows, language),
    guideText(input.sources, input.engine, language),
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function wrapViewContext(context: string) {
  return `<${VIEW_CONTEXT_TAG}>\n${context}\n</${VIEW_CONTEXT_TAG}>`
}

function usableSkills(sources: readonly AgentSource[]) {
  return sources.flatMap((source) => source.skills.filter((skill) => !skill.problem && skill.removedAt === null))
}

function folderHash(dir: string, hash: ReturnType<typeof createHash>) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name)
    hash.update(entry.name)
    if (entry.isDirectory()) folderHash(path, hash)
    else if (entry.isFile()) hash.update(readFileSync(path))
  }
}

function hiddenRoot(root: string) {
  mkdirSync(root, { recursive: true })
  chmodSync(root, 0o711)
}

function pruneSkillDirs(root: string, keep: ReadonlySet<string>) {
  for (const entry of readdirSync(root)) {
    const path = join(root, entry)
    if (!entry.startsWith('.') && !keep.has(path)) rmSync(path, { recursive: true, force: true })
  }
}

function copySkill(from: string, to: string, language: Language) {
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name.endsWith(AGENT_ENGLISH_SUFFIX)) continue
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    if (entry.isDirectory()) {
      copySkill(source, target, language)
      continue
    }
    const english = join(from, agentTextFile(entry.name, language))
    cpSync(language === 'en' && entry.name.endsWith('.md') && existsSync(english) ? english : source, target)
  }
}

export function materializeSkills(
  root: string,
  sources: readonly AgentSource[],
  language: Language = 'zh',
  inUse: ReadonlySet<string> = new Set(),
): AgentSkills | null {
  hiddenRoot(root)
  const skills = usableSkills(sources)
  if (!skills.length) {
    pruneSkillDirs(root, inUse)
    return null
  }
  const hash = createHash('sha256')
  hash.update(language)
  for (const skill of skills) {
    hash.update(skill.name)
    folderHash(skill.dir, hash)
  }
  const id = hash.digest('hex').slice(0, 16)
  const pluginDir = join(root, id)
  const skillsRoot = join(pluginDir, 'skills')
  if (!existsSync(pluginDir)) {
    const staging = join(root, `.${id}-${randomUUID()}`)
    mkdirSync(join(staging, '.claude-plugin'), { recursive: true })
    writeFileSync(
      join(staging, '.claude-plugin', 'plugin.json'),
      `${JSON.stringify({ name: SKILLS_PLUGIN_NAME, description: textOf(language).skillsPlugin, version: id }, null, 2)}\n`,
    )
    for (const skill of skills) copySkill(skill.dir, join(staging, 'skills', skill.name), language)
    try {
      renameSync(staging, pluginDir)
    } catch (error) {
      rmSync(staging, { recursive: true, force: true })
      if (!existsSync(pluginDir)) throw error
    }
  }
  pruneSkillDirs(root, new Set([...inUse, pluginDir]))
  return {
    pluginDir,
    skillsRoot,
    skills: skills.map((skill) => ({
      name: skill.name,
      description: skillIn(skill, language).description,
      file: join(skillsRoot, skill.name, AGENT_SKILL_FILE),
    })),
  }
}

export function clearSkills(root: string) {
  rmSync(root, { recursive: true, force: true })
}

function openingTopic(
  id: TopicId,
  text: string,
  language: Language,
  provider: OpeningTopicView['provider'] = null,
): OpeningTopicView {
  return {
    id,
    ...textOf(language).topics[id],
    source: null,
    provider,
    engines: null,
    text,
    chars: charCount(text),
    problem: null,
  }
}

function openingView(
  windows: readonly WindowKind[],
  sources: readonly AgentSource[],
  language: Language,
): OpeningTopicView[] {
  const text = textOf(language)
  const links = viewLinkInstructions(PREVIEW_THREAD, windows, language).replaceAll(
    `/t/${PREVIEW_THREAD}`,
    `/t/${text.previewThread}`,
  )
  const guided = sources.some((source) => guideOf(source, language).some((part) => !part.problem))
  const removed = removedNames(sources)
  return [
    openingTopic('identity', text.identity, language),
    openingTopic('reading', readingNote(language), language),
    openingTopic('work', workNote(language), language),
    openingTopic('links', links, language),
    openingTopic('permissions', codexSandboxNote(language), language, 'codex'),
    ...(guided ? [openingTopic('skills', text.guideIntro, language)] : []),
    ...(guided && removed.length ? [openingTopic('removed', removedNote(removed, language), language)] : []),
    ...placedGuide(sources, 'all', language).map(({ source, part, text: raw }) => {
      const marked = markRemoved(raw, removed, language)
      return {
        id: `${source.plugin}/${part.file}`,
        title: localized(part.title, language),
        summary: localized(part.summary, language),
        source: source.name,
        provider: null,
        engines: part.engines,
        text: marked,
        chars: charCount(marked),
        problem: part.problem,
      }
    }),
  ]
}

export function agentInstructionsView(
  windows: readonly WindowKind[],
  sources: readonly AgentSource[],
  language: Language = 'zh',
): AgentInstructionsView {
  return {
    language,
    skills: sources.flatMap((source) =>
      source.skills.map((skill) => {
        const shown = skillIn(skill, language)
        return {
          plugin: source.plugin,
          source: source.name,
          name: skill.name,
          title: shown.title,
          summary: shown.summary,
          text: shown.body,
          chars: charCount(shown.body),
          problem: skill.problem,
          removedAt: skill.removedAt,
        }
      }),
    ),
    opening: openingView(windows, sources, language),
    problems: sources.flatMap((source) =>
      source.problem ? [{ plugin: source.plugin, source: source.name, problem: source.problem }] : [],
    ),
  }
}
