import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchMediaTags, useServerEvent } from '@/lib/api'
import { lengthLookup, usePathLengthMap } from '@/timeline/use-media-lengths'
import type { MediaTag } from '../../../shared/api'
import { frameRelOf } from './frame-media'
import {
  type FrameFacts,
  type FrameSources,
  type FrameTimeline,
  type FrameTracks,
  frameTracks,
} from './timeline-message'

export const NO_TRACKS: FrameTracks = { panels: [], rows: [], tracks: [] }

function useMediaTags(slug: string, dir: string) {
  const [tags, setTags] = useState<readonly MediaTag[]>([])
  const [revision, setRevision] = useState(0)
  useServerEvent('hyperframes', (event) => {
    if (event.dir === dir) setRevision((value) => value + 1)
  })
  const request = useMemo(() => ({ slug, revision }), [slug, revision])
  useEffect(() => {
    const controller = new AbortController()
    fetchMediaTags(request.slug, controller.signal)
      .then((response) => setTags(response.tags))
      .catch(() => {})
    return () => controller.abort()
  }, [request])
  return tags
}

function mediaRels(timeline: FrameTimeline | null, relOf: FrameSources['relOf']) {
  if (!timeline) return []
  const rels = new Set<string>()
  for (const clip of timeline.clips) {
    if (clip.kind !== 'video' && clip.kind !== 'audio') continue
    const rel = relOf(clip.assetUrl)
    if (rel) rels.add(rel)
  }
  return [...rels].sort()
}

export function useFrameTracks(
  slug: string,
  dir: string,
  page: string | null,
  timeline: FrameTimeline | null,
  facts: FrameFacts | null,
) {
  const tags = useMediaTags(slug, dir)
  const relOf = useCallback(
    (assetUrl: string | null) => (page ? frameRelOf(assetUrl, page, window.location.origin) : null),
    [page],
  )
  const rels = useMemo(() => mediaRels(timeline, relOf), [timeline, relOf])
  const lengths = usePathLengthMap(rels)
  const lengthOf = useCallback((rel: string | null) => (rel ? (lengths.get(rel) ?? null) : null), [lengths])
  const sources = useMemo<FrameSources>(() => ({ relOf, tags, lengthOf }), [relOf, tags, lengthOf])
  const tracks = useMemo(
    () => (timeline ? frameTracks(timeline, facts?.clips, facts?.markers, sources) : NO_TRACKS),
    [timeline, facts, sources],
  )
  const lookup = useMemo(() => lengthLookup(rels, lengths), [rels, lengths])
  return { tracks, lookup }
}
