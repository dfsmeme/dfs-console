import {
  type Language,
  localized,
  NEW_ENGINE_DIR,
  type PluginManifest,
  threadViewLink,
  type WindowKind,
  windowKinds,
} from '@dfs/contracts'
import { instructionsAgentText } from '../agent-text/threads/instructions.ts'

export function panelWindows(manifests: readonly PluginManifest[]): WindowKind[] {
  return manifests.filter((manifest) => manifest.panel).flatMap((manifest) => windowKinds(manifest))
}

const EXTENSION_PREVIEW_LIMIT = 8
const EXTENSION_PREVIEW_SHOWN = 6

function formatExtensions(extensions: readonly string[], language: Language) {
  const text = instructionsAgentText[language].links
  if (extensions.length <= EXTENSION_PREVIEW_LIMIT) return extensions.join(text.listSeparator)
  const shown = extensions.slice(0, EXTENSION_PREVIEW_SHOWN).join(text.listSeparator)
  return text.moreExtensions(shown, extensions.length)
}

function describeWindow(window: WindowKind, language: Language) {
  const text = instructionsAgentText[language].links
  const name = localized(window.name, language)
  if (window.files) {
    return text.fileWindow(
      window.id,
      name,
      window.files.dirs ? window.files.dirs.join(text.listSeparator) : '',
      formatExtensions(window.files.extensions, language),
    )
  }
  if (window.key) return text.keyWindow(window.id, name, window.key)
  return text.window(window.id, name)
}

export function viewLinkInstructions(threadId: string, windows: readonly WindowKind[], language: Language = 'zh') {
  const text = instructionsAgentText[language].links
  const conversation = `/t/${encodeURIComponent(threadId)}`
  const lines = [text.heading, '', text.intro, text.toolLinks, text.files(`${NEW_ENGINE_DIR}/index.html:12`)]
  if (windows.length) lines.push(text.windows, ...windows.map((window) => describeWindow(window, language)))
  lines.push(text.thread(conversation))
  const viewer = windows.find((window) => window.files)
  if (viewer?.files) {
    const file = `clip.${viewer.files.extensions[0]}`
    const key = `${viewer.files.dirs?.[0] ?? ''}example/${file}`
    lines.push(
      text.example(localized(viewer.name, language), file, threadViewLink(threadId, { window: viewer.id, key })),
    )
  }
  return lines.join('\n')
}
