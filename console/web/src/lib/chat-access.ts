import { createContext } from 'react'

export const ChatAccessContext = createContext({ paused: false, idleHistory: false })
