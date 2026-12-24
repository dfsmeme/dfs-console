export const CHAT_BAR_HEIGHT = 112
export const CHAT_BUBBLE_HEIGHT = 56
export const CHAT_ATTACHED_HEIGHT = 244
const ROOM_KEY = 'dfs-chat-bar-minimized'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export function coveredHeight(rects: readonly Rect[], width: number, height: number) {
  const low = rects.filter((rect) => rect.y > height * 0.6 && rect.y + rect.height >= height * 0.8)
  if (!low.some((rect) => rect.width > width * 0.2)) return 0
  return Math.round(height - Math.min(...low.map((rect) => rect.y)))
}

export function guessedHeight(minimized: boolean, attached: boolean) {
  if (minimized) return CHAT_BUBBLE_HEIGHT
  return attached ? CHAT_ATTACHED_HEIGHT : CHAT_BAR_HEIGHT
}

export function readMinimized() {
  try {
    return localStorage.getItem(ROOM_KEY) === '1'
  } catch {
    return false
  }
}

export function keepMinimized(minimized: boolean) {
  try {
    localStorage.setItem(ROOM_KEY, minimized ? '1' : '0')
  } catch {}
}
