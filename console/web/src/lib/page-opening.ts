import { useEffect, useState, useSyncExternalStore } from 'react'
import type { PluginState } from '../../../shared/api'
import { openGlobalPlugin } from './global-plugins'

export type OpenAsk = 'none' | 'asking' | 'refused'

export function showsOpening(state: PluginState | null, ask: OpenAsk) {
  return (state === 'stopped' && ask !== 'refused') || (state === 'failed' && ask === 'asking')
}

function subscribeVisible(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

const isVisible = () => document.visibilityState === 'visible'

export function usePageOpening(pluginId: string, state: PluginState | null, shown: boolean) {
  const [ask, setAsk] = useState<OpenAsk>('asking')
  const visible = useSyncExternalStore(subscribeVisible, isVisible)
  const known = state !== null
  const idle = state === 'stopped' && shown && visible

  useEffect(() => {
    if (!known) return
    let current = true
    setAsk('asking')
    openGlobalPlugin(pluginId)
      .then(() => current && setAsk('none'))
      .catch(() => current && setAsk('refused'))
    return () => {
      current = false
    }
  }, [known, pluginId])

  useEffect(() => {
    if (state === 'running') setAsk('none')
  }, [state])

  useEffect(() => {
    if (!idle || ask !== 'none') return
    setAsk('asking')
    openGlobalPlugin(pluginId)
      .then(() => setAsk('none'))
      .catch(() => setAsk('refused'))
  }, [idle, ask, pluginId])

  return showsOpening(state, ask)
}
