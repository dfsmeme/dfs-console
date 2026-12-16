import { createContext, useContext } from 'react'
import type { PanelMode } from '@/lib/layout-prefs'

export interface ShellControls {
  wide: boolean
  closeDrawer: () => void
  openDrawer: () => void
  chatShown: boolean
  showChat: (shown: boolean) => void
  panelShown: boolean
  panelMode: PanelMode
  panelRestore: 'restore' | 'open'
  showPanel: () => void
  setPanelMode: (mode: PanelMode) => void
  openLibrary: (projectId: string) => void
}

const noop = () => {}

export const SHELL_DEFAULTS: ShellControls = {
  wide: true,
  closeDrawer: noop,
  openDrawer: noop,
  chatShown: false,
  showChat: noop,
  panelShown: false,
  panelMode: 'collapsed',
  panelRestore: 'open',
  showPanel: noop,
  setPanelMode: noop,
  openLibrary: noop,
}

export const ShellContext = createContext<ShellControls>(SHELL_DEFAULTS)

export function useShell() {
  return useContext(ShellContext)
}
