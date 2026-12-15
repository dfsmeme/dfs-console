import type { HostContextChanged } from '@dfs/contracts'
import { createContext, useContext } from 'react'

export const ViewBottomInsetContext = createContext(0)

export function useViewBottomInset() {
  return useContext(ViewBottomInsetContext)
}

export type WindowBar = HostContextChanged['params']['windowBar']
export const WindowBarContext = createContext<WindowBar>(undefined)
