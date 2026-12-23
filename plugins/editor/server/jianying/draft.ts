import { randomUUID } from 'node:crypto'

export const DRAFT_CONTENT = 'draft_content.json'
export const DRAFT_META = 'draft_meta_info.json'
export const DRAFT_COVER = 'draft_cover.jpg'
export const DRAFT_MATERIALS = 'materials'

const PHOTO_SPAN = 10_800_000_000
const TEXT_FADES = {
  in: { name: '\u6e10\u663e', id: '1644304', resource_id: '6724916044072227332' },
  out: { name: '\u6e10\u9690', id: '1644600', resource_id: '6724919382104871427' },
}

export type TrackKind = 'video' | 'audio' | 'text'

export interface DraftFile {
  kind: 'video' | 'photo' | 'audio'
  file: string
  name: string
  seconds: number | null
  width: number
  height: number
}

export interface Crop {
  left: number
  top: number
  right: number
  bottom: number
}

interface Piece {
  start: number
  duration: number
  fadeIn: number
  fadeOut: number
}

export interface MediaPiece extends Piece {
  kind: 'media'
  file: DraftFile
  from: number
  speed: number
  volume: number
  picture: { opacity: number; scale: number; x: number; y: number; crop: Crop | null } | null
}

export interface TextPiece extends Piece {
  kind: 'text'
  text: string
  size: number
  color: string
  bold: boolean
  align: 0 | 1 | 2
  outline: string | null
  background: string | null
  opacity: number
  lineWidth: number
  x: number
  y: number
}

export interface DraftTrack {
  kind: TrackKind
  name: string
  pieces: (MediaPiece | TextPiece)[]
}

export interface Draft {
  name: string
  width: number
  height: number
  fps: number
  duration: number
  tracks: DraftTrack[]
}

export const micros = (seconds: number) => Math.round(seconds * 1_000_000)
const newId = () => randomUUID().replaceAll('-', '')

export function span(start: number, duration: number) {
  const from = micros(start)
  return { start: from, duration: micros(start + duration) - from }
}

function rgb(color: string) {
  return [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255)
}

export function fadePoints({ duration, fadeIn, fadeOut }: Piece): [number, number][] {
  if (fadeIn <= 0 && fadeOut <= 0) return []
  const points: [number, number][] = [[0, fadeIn > 0 ? 0 : 1]]
  if (fadeIn + fadeOut > duration) {
    const peak = Math.min(1, duration / (fadeIn + fadeOut))
    const at = (duration * fadeIn) / (fadeIn + fadeOut)
    if (at > 0 && at < duration) points.push([at, peak])
    points.push([duration, fadeOut > 0 ? 0 : Math.min(1, duration / fadeIn)])
    return points
  }
  if (fadeIn > 0) points.push([fadeIn, 1])
  if (fadeOut > 0 && duration - fadeOut > fadeIn) points.push([duration - fadeOut, 1])
  if (fadeIn < duration) points.push([duration, fadeOut > 0 ? 0 : 1])
  return points
}

function alphaFrames(piece: Piece, opacity: number) {
  const points = fadePoints(piece)
  if (!points.length) return []
  return [
    {
      id: newId(),
      keyframe_list: points.map(([at, value]) => ({
        curveType: 'Line',
        graphID: '',
        left_control: { x: 0, y: 0 },
        right_control: { x: 0, y: 0 },
        id: newId(),
        time_offset: micros(at),
        values: [value * opacity],
      })),
      material_id: '',
      property_type: 'KFTypeAlpha',
    },
  ]
}

function cropCorners(crop: Crop | null) {
  const { left, top, right, bottom } = crop ?? { left: 0, top: 0, right: 1, bottom: 1 }
  return {
    upper_left_x: left,
    upper_left_y: top,
    upper_right_x: right,
    upper_right_y: top,
    lower_left_x: left,
    lower_left_y: bottom,
    lower_right_x: right,
    lower_right_y: bottom,
  }
}

function pictureMaterial({ file, picture }: MediaPiece, id: string, pathOf: (file: string) => string) {
  return {
    audio_fade: null,
    category_id: '',
    category_name: 'local',
    check_flag: 63487,
    crop: cropCorners(picture?.crop ?? null),
    crop_ratio: 'free',
    crop_scale: 1,
    duration: file.kind === 'photo' ? PHOTO_SPAN : micros(file.seconds ?? 0),
    height: file.height,
    id,
    local_material_id: '',
    material_id: id,
    material_name: file.name,
    media_path: '',
    path: pathOf(file.file),
    type: file.kind,
    width: file.width,
  }
}

function soundMaterial({ file }: MediaPiece, id: string, pathOf: (file: string) => string) {
  return {
    app_id: 0,
    category_id: '',
    category_name: 'local',
    check_flag: 3,
    copyright_limit_type: 'none',
    duration: micros(file.seconds ?? 0),
    effect_id: '',
    formula_id: '',
    id,
    local_material_id: id,
    music_id: id,
    name: file.name,
    path: pathOf(file.file),
    source_platform: 0,
    type: 'extract_music',
    wave_points: [],
  }
}

function textMaterial(piece: TextPiece, id: string) {
  const fill = { alpha: 1, content: { render_type: 'solid', solid: { alpha: 1, color: rgb(piece.color) } } }
  const strokes = piece.outline ? [{ content: { solid: { alpha: 1, color: rgb(piece.outline) } }, width: 0.08 }] : []
  const style = {
    fill,
    range: [0, piece.text.length],
    size: piece.size,
    bold: piece.bold,
    italic: false,
    underline: false,
    strokes,
  }
  return {
    id,
    content: JSON.stringify({ styles: [style], text: piece.text }),
    typesetting: 0,
    alignment: piece.align,
    letter_spacing: 0,
    line_spacing: 0.02,
    line_feed: 1,
    line_max_width: piece.lineWidth,
    force_apply_line_max_width: false,
    check_flag: 7 | (piece.outline ? 8 : 0) | (piece.background ? 16 : 0),
    type: 'text',
    global_alpha: piece.opacity,
    ...(piece.background
      ? {
          background_style: 1,
          background_color: piece.background,
          background_alpha: 1,
          background_round_radius: 0.2,
          background_height: 0.14,
          background_width: 0.14,
          background_horizontal_offset: 0,
          background_vertical_offset: 0,
        }
      : {}),
  }
}

function textAnimations(piece: TextPiece) {
  const animation = (type: 'in' | 'out', start: number, seconds: number) => ({
    anim_adjust_params: null,
    platform: 'all',
    panel: '',
    material_type: 'sticker',
    ...TEXT_FADES[type],
    type,
    start: micros(start),
    duration: micros(seconds),
  })
  const fadeIn = Math.min(piece.fadeIn, piece.duration)
  const fadeOut = Math.min(piece.fadeOut, piece.duration - fadeIn)
  return [
    ...(fadeIn > 0 ? [animation('in', 0, fadeIn)] : []),
    ...(fadeOut > 0 ? [animation('out', piece.duration - fadeOut, fadeOut)] : []),
  ]
}

const MATERIAL_KINDS = [
  'ai_translates',
  'audio_balances',
  'audio_effects',
  'audio_fades',
  'audio_track_indexes',
  'audios',
  'beats',
  'canvases',
  'chromas',
  'color_curves',
  'common_mask',
  'digital_humans',
  'drafts',
  'effects',
  'flowers',
  'green_screens',
  'handwrites',
  'hsl',
  'images',
  'log_color_wheels',
  'loudnesses',
  'manual_deformations',
  'masks',
  'material_animations',
  'material_colors',
  'multi_language_refs',
  'placeholders',
  'plugin_effects',
  'primary_color_wheels',
  'realtime_denoises',
  'shapes',
  'smart_crops',
  'smart_relights',
  'sound_channel_mappings',
  'speeds',
  'stickers',
  'tail_leaders',
  'text_templates',
  'texts',
  'time_marks',
  'transitions',
  'video_effects',
  'video_trackings',
  'videos',
  'vocal_beautifys',
  'vocal_separations',
]

function content(draft: Draft, tracks: unknown[], materials: Record<string, unknown[]>) {
  const platform = { app_id: 3704, app_source: 'lv', app_version: '5.9.0', os: 'windows' }
  return {
    canvas_config: { width: draft.width, height: draft.height, ratio: 'original' },
    color_space: 0,
    config: {
      adjust_max_index: 1,
      attachment_info: [],
      combination_max_index: 1,
      export_range: null,
      extract_audio_last_index: 1,
      lyrics_recognition_id: '',
      lyrics_sync: true,
      lyrics_taskinfo: [],
      maintrack_adsorb: false,
      material_save_mode: 0,
      multi_language_current: 'none',
      multi_language_list: [],
      multi_language_main: 'none',
      multi_language_mode: 'none',
      original_sound_last_index: 1,
      record_audio_last_index: 1,
      sticker_max_index: 1,
      subtitle_keywords_config: null,
      subtitle_recognition_id: '',
      subtitle_sync: true,
      subtitle_taskinfo: [],
      system_font_list: [],
      video_mute: false,
      zoom_info_params: null,
    },
    cover: null,
    create_time: 0,
    duration: micros(draft.duration),
    extra_info: null,
    fps: draft.fps,
    free_render_index_mode_on: false,
    group_container: null,
    id: randomUUID().toUpperCase(),
    keyframe_graph_list: [],
    keyframes: {
      adjusts: [],
      audios: [],
      effects: [],
      filters: [],
      handwrites: [],
      stickers: [],
      texts: [],
      videos: [],
    },
    last_modified_platform: platform,
    platform,
    materials,
    mutable_config: null,
    name: '',
    new_version: '110.0.0',
    relationships: [],
    render_index_track_mode_on: false,
    retouch_cover: null,
    source: 'default',
    static_cover_image_path: '',
    time_marks: null,
    tracks,
    update_time: 0,
    version: 360000,
  }
}

export function draftContent(draft: Draft, pathOf: (file: string) => string) {
  const materials: Record<string, unknown[]> = Object.fromEntries(MATERIAL_KINDS.map((kind) => [kind, []]))
  const add = (kind: string, material: { id: string }) => {
    materials[kind]?.push(material)
    return material.id
  }
  const media = (piece: MediaPiece) => {
    const id = newId()
    if (piece.picture) return add('videos', pictureMaterial(piece, id, pathOf))
    return add('audios', soundMaterial(piece, id, pathOf))
  }
  const tracks = draft.tracks.map((track, index) => ({
    attribute: 0,
    flag: 0,
    id: newId(),
    is_default_name: !track.name,
    name: track.name,
    type: track.kind,
    segments: track.pieces.map((piece) => {
      const target = span(piece.start, piece.duration)
      const refs: string[] = []
      const speed = piece.kind === 'media' ? piece.speed : 1
      refs.push(add('speeds', { curve_speed: null, id: newId(), mode: 0, speed, type: 'speed' } as { id: string }))
      if (piece.kind === 'media' && piece.volume > 0 && piece.fadeIn + piece.fadeOut > 0) {
        const fade = {
          id: newId(),
          fade_in_duration: micros(piece.fadeIn),
          fade_out_duration: micros(piece.fadeOut),
          fade_type: 0,
          type: 'audio_fade',
        }
        refs.push(add('audio_fades', fade))
      }
      const animations = piece.kind === 'text' ? textAnimations(piece) : []
      if (animations.length)
        refs.push(
          add('material_animations', {
            id: newId(),
            type: 'sticker_animation',
            multi_language_current: 'none',
            animations,
          } as { id: string }),
        )
      const picture = piece.kind === 'media' ? piece.picture : { opacity: 1, scale: 1, x: piece.x, y: piece.y }
      return {
        enable_adjust: true,
        enable_color_correct_adjust: false,
        enable_color_curves: true,
        enable_color_match_adjust: false,
        enable_color_wheels: true,
        enable_lut: true,
        enable_smart_color_adjust: false,
        last_nonzero_volume: 1,
        reverse: false,
        track_attribute: 0,
        track_render_index: 0,
        visible: true,
        id: newId(),
        material_id: piece.kind === 'text' ? add('texts', textMaterial(piece, newId())) : media(piece),
        target_timerange: target,
        common_keyframes: piece.kind === 'media' && picture ? alphaFrames(piece, picture.opacity) : [],
        keyframe_refs: [],
        source_timerange:
          piece.kind === 'text'
            ? null
            : { start: micros(piece.from), duration: Math.round(target.duration * piece.speed) },
        speed,
        volume: piece.kind === 'media' ? piece.volume : 1,
        extra_material_refs: refs,
        is_tone_modify: false,
        ...(picture
          ? {
              clip: {
                alpha: picture.opacity,
                flip: { horizontal: false, vertical: false },
                rotation: 0,
                scale: { x: picture.scale, y: picture.scale },
                transform: { x: picture.x, y: picture.y },
              },
              uniform_scale: { on: true, value: 1 },
            }
          : { clip: null, hdr_settings: null }),
        render_index: index,
      }
    }),
  }))
  return content(draft, tracks, materials)
}

export function draftMeta(draft: Draft, place: { root: string; folder: string }, now: number) {
  return {
    cloud_package_completed_time: '',
    draft_cloud_capcut_purchase_info: '',
    draft_cloud_last_action_download: false,
    draft_cloud_materials: [],
    draft_cloud_purchase_info: '',
    draft_cloud_template_id: '',
    draft_cloud_tutorial_info: '',
    draft_cloud_videocut_purchase_info: '',
    draft_cover: DRAFT_COVER,
    draft_deeplink_url: '',
    draft_enterprise_info: {
      draft_enterprise_extra: '',
      draft_enterprise_id: '',
      draft_enterprise_name: '',
      enterprise_material: [],
    },
    draft_fold_path: place.folder,
    draft_id: randomUUID().toUpperCase(),
    draft_is_ai_packaging_used: false,
    draft_is_ai_shorts: false,
    draft_is_ai_translate: false,
    draft_is_article_video_draft: false,
    draft_is_from_deeplink: 'false',
    draft_is_invisible: false,
    draft_materials: [0, 1, 2, 3, 6, 7, 8].map((type) => ({ type, value: [] })),
    draft_materials_copied_info: [],
    draft_name: draft.name,
    draft_new_version: '',
    draft_removable_storage_device: '',
    draft_root_path: place.root,
    draft_segment_extra_info: [],
    draft_type: '',
    tm_draft_cloud_completed: '',
    tm_draft_cloud_modified: 0,
    tm_draft_create: now * 1000,
    tm_draft_modified: now * 1000,
    tm_draft_removed: 0,
    tm_duration: micros(draft.duration),
  }
}
