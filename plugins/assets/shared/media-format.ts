export function formatDuration(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return null
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const mm = hours ? String(minutes).padStart(2, '0') : String(minutes)
  return `${hours ? `${hours}:` : ''}${mm}:${String(rest).padStart(2, '0')}`
}

export function formatResolution(width: number | null, height: number | null) {
  return width && height ? `${width}×${height}` : null
}
