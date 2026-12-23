import { type Crop, type DraftTrack, type MediaPiece, micros, type TextPiece, type TrackKind } from './draft.ts'

export interface Frame {
  width: number
  height: number
}

export interface Box extends Frame {
  x: number
  y: number
}

const EDGE = 0.5
const unit = (value: number) => Math.round(value * 1e6) / 1e6

export function centerOf(box: Box, canvas: Frame) {
  return {
    x: unit((box.x + box.width / 2) / (canvas.width / 2) - 1),
    y: unit(1 - (box.y + box.height / 2) / (canvas.height / 2)),
  }
}

const WHOLE: Box = { x: 0, y: 0, width: 1, height: 1 }

export function pictureIn(file: Frame, box: Box, fit: 'contain' | 'cover', canvas: Frame, part: Box | null = null) {
  const kept = part ?? WHOLE
  const media = { width: file.width * kept.width, height: file.height * kept.height }
  const across = box.width / media.width
  const down = box.height / media.height
  const zoom = fit === 'cover' ? Math.max(across, down) : Math.min(across, down)
  const shown = { width: media.width * zoom, height: media.height * zoom }
  const over = { x: (shown.width - box.width) / 2, y: (shown.height - box.height) / 2 }
  const outside =
    (over.x <= EDGE || (box.x <= EDGE && box.x + box.width >= canvas.width - EDGE)) &&
    (over.y <= EDGE || (box.y <= EDGE && box.y + box.height >= canvas.height - EDGE))
  const cut = fit === 'cover' && !outside
  const off = cut ? { x: over.x / shown.width, y: over.y / shown.height } : { x: 0, y: 0 }
  const crop: Crop | null =
    cut || part
      ? {
          left: unit(kept.x + off.x * kept.width),
          right: unit(kept.x + (1 - off.x) * kept.width),
          top: unit(kept.y + off.y * kept.height),
          bottom: unit(kept.y + (1 - off.y) * kept.height),
        }
      : null
  const seen = cut ? { width: box.width / zoom, height: box.height / zoom } : media
  const scale = zoom / Math.min(canvas.width / seen.width, canvas.height / seen.height)
  return { scale: unit(scale), crop, ...centerOf(box, canvas) }
}

export function textSize(pixels: number, canvas: Frame) {
  return Math.round((pixels / Math.min(canvas.width, canvas.height)) * 1000) / 10
}

type Piece = MediaPiece | TextPiece
const kindOf = (piece: Piece): TrackKind => (piece.kind === 'text' ? 'text' : piece.picture ? 'video' : 'audio')
const ends = (piece: Piece) => micros(piece.start + piece.duration)
const meets = (a: Piece, b: Piece) => micros(a.start) < ends(b) && micros(b.start) < ends(a)

export function tracksOf(pieces: readonly Piece[], names: Record<TrackKind, string>): DraftTrack[] {
  const seen: DraftTrack[] = []
  const heard: DraftTrack[] = []
  for (const piece of pieces) {
    const kind = kindOf(piece)
    const tracks = kind === 'audio' ? heard : seen
    const under =
      kind === 'audio' ? -1 : tracks.findLastIndex((track) => track.pieces.some((other) => meets(other, piece)))
    const free = tracks.find(
      (track, index) => index > under && track.kind === kind && !track.pieces.some((other) => meets(other, piece)),
    )
    if (free) free.pieces.push(piece)
    else tracks.push({ kind, name: '', pieces: [piece] })
  }
  const counts = new Map<TrackKind, number>()
  return [...seen, ...heard].map((track) => {
    const count = (counts.get(track.kind) ?? 0) + 1
    counts.set(track.kind, count)
    return {
      ...track,
      name: `${names[track.kind]} ${count}`,
      pieces: track.pieces.toSorted((a, b) => a.start - b.start),
    }
  })
}
