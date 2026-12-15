export function timeCode(seconds: number, mark = '') {
  const whole = Math.round(seconds)
  return `${mark}${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

export function timeRange(start: number, end: number, mark = '') {
  return end > start ? `${timeCode(start, mark)}–${timeCode(end)}` : ''
}

export function itemCode(letter: string, at: number) {
  return `${letter}${String(at + 1).padStart(2, '0')}`
}

const CLOCK = /^(\d+):([0-5]\d)$/

export interface FindTarget {
  letter: string
  at: number
  start: number
  end: number
  timed: boolean
  texts: readonly string[]
}

export function findMatches({ letter, at, start, end, timed, texts }: FindTarget, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const code = q.startsWith(letter.toLowerCase()) ? q.slice(letter.length) : q
  if (/^\d+$/.test(code)) return at + 1 === Number(code)
  const clock = CLOCK.exec(q)
  if (clock) {
    const seconds = Number(clock[1]) * 60 + Number(clock[2])
    return timed && (timeCode(start) === timeCode(seconds) || (seconds >= start && seconds < end))
  }
  return texts.some((text) => text.toLowerCase().includes(q))
}
