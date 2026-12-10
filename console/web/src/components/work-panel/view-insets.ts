import { createContext, useContext } from 'react'

export const ViewBottomInsetContext = createContext(0)

export function useViewBottomInset() {
  return useContext(ViewBottomInsetContext)
}
