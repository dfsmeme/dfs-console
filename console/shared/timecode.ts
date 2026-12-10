function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function timecode(frame: number, fps: number) {
  const rate = Math.max(1, Math.round(fps))
  const totalSeconds = Math.floor(frame / rate)
  const frames = frame - totalSeconds * rate
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  return `${pad(hours)}:${pad(minutes)}:${pad(totalSeconds % 60)}:${pad(frames)}`
}

export function frameSeconds(frame: number, fps: number) {
  return (frame / fps).toFixed(2)
}
