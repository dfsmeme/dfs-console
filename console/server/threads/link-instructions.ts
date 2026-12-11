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

function exampleFile(window: WindowKind) {
  const files = window.files
  if (!files) return null
  return `${files.dirs?.[0] ?? ''}example/clip.${files.extensions[0] ?? 'mp4'}`
}

export function viewLinkInstructions(threadId: string, windows: readonly WindowKind[], language: Language = 'zh') {
  const text = instructionsAgentText[language].links
  const fileWindow = windows.find((window) => window.files && window.key)
  const example = fileWindow ? exampleFile(fileWindow) : null
  const conversation = `/t/${encodeURIComponent(threadId)}`
  return [
    text.heading,
    '',
    text.intro,
    text.toolLinks,
    text.files(`${NEW_ENGINE_DIR}/index.html:12`),
    text.thread(conversation),
    ...(windows.length ? [text.windows, ...windows.map((window) => describeWindow(window, language))] : []),
    ...(fileWindow && example
      ? [
          text.example(
            localized(fileWindow.name, language),
            example,
            threadViewLink(threadId, { window: fileWindow.id, key: example }),
          ),
        ]
      : []),
  ].join('\n')
}
