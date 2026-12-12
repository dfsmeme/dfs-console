import { pluginEvents } from '@dfs/ui/lib/plugin-events'
import type { ServerEvent } from '../../../shared/api'

export const subscribeEvents = pluginEvents<ServerEvent>()
