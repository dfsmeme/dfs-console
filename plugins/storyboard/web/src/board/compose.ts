import { compose } from '@dfs/ui/lib/compose'
import type { PanelView } from '../../../shared/api'
import { type Comment, commentsText } from './comments'

export { compose }

export function composeComments(comments: readonly Comment[], panels: readonly PanelView[]): Promise<boolean> {
  return compose(commentsText(comments, panels))
}
