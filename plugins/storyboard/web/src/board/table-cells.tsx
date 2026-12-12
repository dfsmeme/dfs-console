import { localized } from '@dfs/contracts'
import { EditCell as SharedCell } from '@dfs/ui/components/cell-edit'
import type { ComponentProps } from 'react'
import { CELL_LABELS, type CellKey } from './cell-edit'

export function EditCell(props: Omit<ComponentProps<typeof SharedCell<CellKey>>, 'label' | 'oneLine'>) {
  return <SharedCell<CellKey> {...props} label={localized(CELL_LABELS[props.field])} oneLine={props.field === 'name'} />
}
