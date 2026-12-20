import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { infoPlistStrings } from './mac-app.ts'
import { LINUX_INSTALL_NAME, PRODUCT_NAME } from './stage-plan.ts'

export const MAC_NAME_INFO = { CFBundleDisplayName: LINUX_INSTALL_NAME, LSHasLocalizedDisplayName: true }

export function writeMacDisplayName(resourcesDir: string) {
  const dirs = readdirSync(resourcesDir).filter((name) => name.endsWith('.lproj'))
  if (!dirs.includes('en.lproj')) throw new Error(`打包好的 mac 应用里没有语言目录：${resourcesDir}`)
  for (const dir of dirs) writeFileSync(join(resourcesDir, dir, 'InfoPlist.strings'), infoPlistStrings(PRODUCT_NAME))
}
