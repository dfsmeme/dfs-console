export const ACCESS_VERSION = 1
export const ACCESS_SCOPES = ['read', 'edit', 'render'] as const
export type AccessScope = (typeof ACCESS_SCOPES)[number]
export type UndoKind = 'records' | 'files' | null

export interface CodexTool {
  plugin: string
  tool: string
  scope: AccessScope
  writes: boolean
  undo: UndoKind
  library: boolean
}

const read = (plugin: string, tool: string, library = false): CodexTool => ({
  plugin,
  tool,
  scope: 'read',
  writes: false,
  undo: null,
  library,
})
const write = (plugin: string, tool: string, undo: UndoKind, scope: AccessScope = 'edit'): CodexTool => ({
  plugin,
  tool,
  scope,
  writes: true,
  undo,
  library: false,
})

export const CODEX_TOOLS: Readonly<Record<string, CodexTool>> = {
  find_assets: read('assets', 'find_assets'),
  get_asset: read('assets', 'get_asset'),
  look_at_asset: read('assets', 'look_at_asset'),
  get_topic: read('topics', 'get_topic'),
  get_storyboard: read('storyboard', 'get_storyboard'),
  get_panels: read('storyboard', 'get_panels'),
  add_panels: write('storyboard', 'add_panels', 'records'),
  update_panel: write('storyboard', 'update_panel', 'records'),
  update_storyboard: write('storyboard', 'update_storyboard', 'records'),
  arrange_storyboard: write('storyboard', 'arrange', 'records'),
  link_material: write('storyboard', 'link_material', 'records'),
  storyboard_history: read('storyboard', 'history'),
  list_styles: read('styles', 'list_styles', true),
  get_style: read('styles', 'get_style', true),
  get_usage: read('styles', 'get_usage', true),
  get_shot_list: read('shotlist', 'get_shot_list'),
  get_shots: read('shotlist', 'get_shots'),
  look_at_keyframes: read('shotlist', 'look_at_keyframes'),
  update_shot: write('shotlist', 'update_shot', 'records'),
  update_motion: write('shotlist', 'update_motion', 'records'),
  add_asset: write('editor', 'add_asset', 'files'),
  get_edit: read('editor', 'get_edit'),
  start_edit: write('editor', 'start_edit', 'files'),
  edit_layers: write('editor', 'edit_layers', 'files'),
  grab_frames: read('editor', 'grab_frames'),
  check_video: read('editor', 'check_video'),
  render: write('editor', 'render', null, 'render'),
  render_status: read('editor', 'render_status'),
  cancel_render: write('editor', 'cancel_render', null, 'render'),
  publishing_context: read('editor', 'publishing_context'),
  save_publishing: write('editor', 'save_publishing', null),
}

export function covers(granted: AccessScope, needed: AccessScope) {
  return ACCESS_SCOPES.indexOf(granted) >= ACCESS_SCOPES.indexOf(needed)
}
