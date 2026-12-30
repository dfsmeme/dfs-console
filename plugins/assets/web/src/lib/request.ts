import { copyOf } from '@dfs/contracts'
import { pluginRequests } from '@dfs/ui/lib/request'
import { requestCopy } from '../copy/lib/request'

export const UNREACHABLE = (): string => copyOf(requestCopy).unreachable
export const BAD_RESPONSE = (): string => copyOf(requestCopy).badResponse

export const { getJson, sendJson } = pluginRequests(UNREACHABLE, BAD_RESPONSE)
