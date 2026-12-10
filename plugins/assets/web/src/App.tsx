import { readAssetPick } from '@dfs/contracts'
import { useEffect } from 'react'
import { blockNativeMenu } from '@/lib/use-context-menu'
import { AssetPicker } from './library/asset-picker'
import { Library } from './library/library'

const PICK = readAssetPick(window.location.search)

export function App() {
  useEffect(blockNativeMenu, [])
  return PICK ? <AssetPicker media={PICK.media} /> : <Library />
}
