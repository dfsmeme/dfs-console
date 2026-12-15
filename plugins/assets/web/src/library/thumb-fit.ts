export type ThumbFit = 'cover' | 'contain' | 'top'

const COVER_FROM = 1.4
const COVER_TO = 2.2
const LONG_UNDER = 0.45

export function thumbFit(width: number | null, height: number | null): ThumbFit {
  if (!width || !height) return 'cover'
  const ratio = width / height
  if (ratio < LONG_UNDER) return 'top'
  return ratio >= COVER_FROM && ratio <= COVER_TO ? 'cover' : 'contain'
}
