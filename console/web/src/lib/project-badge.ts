const NUMBERED = /^(\d{3})(?:[_\-\s.]+(.*))?$/
const SEPARATORS = /[_\-\s.]+/

export function projectBadge(name: string) {
  const numbered = NUMBERED.exec(name)
  if (numbered?.[1]) return numbered[1]
  const chars = Array.from(name.trim().replace(/^[_\-\s.]+/, ''))
  return chars.slice(0, 2).join('').toUpperCase() || '?'
}

function firstLetter(text: string) {
  return Array.from(text.replace(/^[_\-\s.]+/, ''))[0]?.toUpperCase() ?? ''
}

function distinctBadge(name: string) {
  const numbered = NUMBERED.exec(name)
  if (numbered?.[1]) {
    const letter = firstLetter(numbered[2] ?? '')
    return letter ? `${numbered[1].slice(1)}${letter}` : numbered[1]
  }
  const words = name.trim().split(SEPARATORS).filter(Boolean)
  const last = words.length > 1 ? words[words.length - 1] : ''
  const letter = firstLetter(last ?? '')
  return letter ? `${firstLetter(name)}${letter}` : projectBadge(name)
}

export const PROJECT_BADGE_TONES = 6

function mixedHash(text: string) {
  let hash = 0x811c9dc5
  for (const char of text) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193)
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  return hash >>> 0
}

export interface BadgeOf {
  id: string
  name: string
}

export interface BadgeLook {
  label: string
  tone: number
}

function preferredTone(project: BadgeOf) {
  return (mixedHash(project.name.trim().toLowerCase()) % PROJECT_BADGE_TONES) + 1
}

export function projectBadges(projects: readonly BadgeOf[]) {
  const looks = new Map<string, BadgeLook>()
  const unique = [...new Map(projects.map((project) => [project.id, project])).values()].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  )
  const used = new Map<number, number>()
  const labels = new Map<string, number>()
  for (const project of unique) {
    const label = projectBadge(project.name)
    labels.set(label, (labels.get(label) ?? 0) + 1)
  }
  for (const project of unique) {
    const preferred = preferredTone(project)
    const fewest = Math.min(...Array.from({ length: PROJECT_BADGE_TONES }, (_, index) => used.get(index + 1) ?? 0))
    let tone = preferred
    for (let step = 0; step < PROJECT_BADGE_TONES; step++) {
      const candidate = ((preferred - 1 + step) % PROJECT_BADGE_TONES) + 1
      if ((used.get(candidate) ?? 0) === fewest) {
        tone = candidate
        break
      }
    }
    used.set(tone, (used.get(tone) ?? 0) + 1)
    const plain = projectBadge(project.name)
    const label = (labels.get(plain) ?? 0) > 1 ? distinctBadge(project.name) : plain
    looks.set(project.id, { label, tone })
  }
  return looks
}

export function projectBadgeLook(project: BadgeOf, looks: ReadonlyMap<string, BadgeLook> | null = null): BadgeLook {
  return looks?.get(project.id) ?? { label: projectBadge(project.name), tone: preferredTone(project) }
}

export function labelBesideBadge(label: string) {
  return NUMBERED.exec(label)?.[2]?.trim() || label
}
