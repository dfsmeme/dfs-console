import { copyOf } from '@dfs/contracts'
import { timecodeCopy } from '../copy/editor/timecode'

function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function timecode(frame: number, fps: number) {
  const safeFrame = Math.max(0, Math.floor(frame))
  const totalSeconds = Math.floor(safeFrame / fps + 1e-9)
  const frames = Math.floor(safeFrame - totalSeconds * fps + 1e-9)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`
}

export function tenthsOf(seconds: number) {
  return Math.max(0, Math.round(seconds * 10 + 1e-6))
}

export function tenthsText(seconds: number) {
  return (tenthsOf(seconds) / 10).toFixed(1)
}

export function clockSeconds(seconds: number) {
  const tenths = tenthsOf(seconds)
  const hours = Math.floor(tenths / 36000)
  const minutes = Math.floor((tenths % 36000) / 600)
  const rest = ((tenths % 600) / 10).toFixed(1).padStart(4, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`
}

export function clockTime(frame: number, fps: number) {
  return clockSeconds(frame / fps)
}

export function clockSpan(from: number, to: number, fps: number) {
  return `${clockTime(from, fps)} – ${clockTime(to, fps)}`
}

export function durationText(seconds: number) {
  return copyOf(timecodeCopy).seconds(tenthsText(seconds))
}

export function clampFrame(frame: number, durationInFrames: number) {
  if (!Number.isFinite(frame)) return 0
  return Math.min(Math.max(0, Math.round(frame)), Math.max(0, durationInFrames - 1))
}

export function fitContain(boxWidth: number, boxHeight: number, width: number, height: number) {
  if (boxWidth <= 0 || boxHeight <= 0 || width <= 0 || height <= 0) return { width: 0, height: 0 }
  const scale = Math.min(boxWidth / width, boxHeight / height)
  return { width: Math.floor(width * scale), height: Math.floor(height * scale) }
}
