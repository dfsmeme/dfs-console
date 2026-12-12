import { readAssetPick } from '@dfs/contracts'
import { blockNativeMenu } from '@dfs/ui/lib/use-context-menu'
import { useEffect } from 'react'
import { AssetPicker } from './library/asset-picker'
import { Library } from './library/library'

const PICK = readAssetPick(window.location.search)

export function App() {
  useEffect(blockNativeMenu, [])
  return PICK ? <AssetPicker media={PICK.media} /> : <Library />
}
