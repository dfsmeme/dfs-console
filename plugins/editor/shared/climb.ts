import type { HostClimb } from '@dfs/contracts'

export const CLIMB_PATH = 'climb'
export const CLIMB_WINDOW = 'climb'
export const CLIMB_PARAM = 'climb'
export const CLIMB_A_PARAM = 'a'
export const CLIMB_B_PARAM = 'b'

export interface ClimbsResponse {
  climbs: HostClimb[]
}

export interface ClimbPlayResponse {
  pass: string
  renewed: boolean
  path: string
}
