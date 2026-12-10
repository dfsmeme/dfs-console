import { Fragment, jsxDEV as reactJsxDEV } from 'react/jsx-dev-runtime'
import { recordSource } from './sources'

export { Fragment }

export const jsxDEV: typeof reactJsxDEV = (type, props, key, isStaticChildren, source, self) => {
  const element = reactJsxDEV(type, props, key, isStaticChildren, source, self)
  recordSource((element as { props?: unknown }).props, source)
  return element
}
