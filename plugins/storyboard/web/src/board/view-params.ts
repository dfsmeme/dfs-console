import { STORYBOARD_PANEL_PARAM, VIEW_LOCATE_PARAM, type ViewParams } from '@dfs/contracts'
import { CLIMB_PARAM } from '../../../shared/climb'

const SECTION_PARAM = 'section'
const STYLE_SECTION = 'style'
const OWN_PARAMS = [SECTION_PARAM, STORYBOARD_PANEL_PARAM, VIEW_LOCATE_PARAM, CLIMB_PARAM]

export function givenParams(search: string): ViewParams {
  return Object.fromEntries([...new URLSearchParams(search)].filter(([name]) => OWN_PARAMS.includes(name)))
}

export function paramsShown(given: ViewParams, styleOpen: boolean): ViewParams {
  const { [SECTION_PARAM]: _, ...others } = given
  return styleOpen ? { ...others, [SECTION_PARAM]: STYLE_SECTION } : others
}
