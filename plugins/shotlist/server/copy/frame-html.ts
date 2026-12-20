import { bilingual } from '@dfs/contracts'

export const frameHtmlCopy = bilingual({
  zh: {
    counted: (what: string | number | null | undefined, count: string | number | null | undefined) =>
      `${what}（${count} 处）`,
    cssImport: 'CSS 的 @import',
    cssUrl: (target: string | number | null | undefined) => `CSS 里的地址 ${target}`,
    cssOpenUrl: 'CSS 里未闭合的 url(',
    cssFunction: (value: string | number | null | undefined) => `CSS 的 ${value}()`,
    eventAttr: (name: string | number | null | undefined) => `事件属性 ${name}`,
    attr: (name: string | number | null | undefined) => `属性 ${name}`,
    tagUrl: (tag: string | number | null | undefined, value: string | number | null | undefined) =>
      `${tag} 的地址 ${value}`,
    svgStyle: 'SVG 里的 <style>',
    htmlBody: '<html>、<body> 标签（写片段，样式写在最外层的元素上）',
    badNesting: '整张画面稿：标签嵌套不合规，洗不稳定',
    removedText: (text: string | number | null | undefined) => `已移除${text}`,
    addedText: (text: string | number | null | undefined) => `已添加${text}`,
    quoted: (text: string | number | null | undefined) => `「${text}」`,
    image: (ref: string | number | null | undefined) => `图 ${ref}`,
    andMore: (changesCount: string | number | null | undefined) => ` 等 ${changesCount} 处`,
    nodeGone: '画面稿已更改，未找到对应内容',
    caption: '字幕',
    noFrame: '暂无画面稿',
  },
  en: {
    counted: (what: string | number | null | undefined, count: string | number | null | undefined) =>
      `${what} (${count})`,
    cssImport: 'CSS @import',
    cssUrl: (target: string | number | null | undefined) => `CSS address ${target}`,
    cssOpenUrl: 'Unclosed url( in CSS',
    cssFunction: (value: string | number | null | undefined) => `CSS ${value}()`,
    eventAttr: (name: string | number | null | undefined) => `Event attribute ${name}`,
    attr: (name: string | number | null | undefined) => `Attribute ${name}`,
    tagUrl: (tag: string | number | null | undefined, value: string | number | null | undefined) =>
      `${tag} address ${value}`,
    svgStyle: '<style> in SVG',
    htmlBody: '<html> and <body> tags (write a fragment, with styles on the outermost element)',
    badNesting: 'Whole frame: invalid tag nesting, cleanup is unstable',
    removedText: (text: string | number | null | undefined) => `Removed ${text}`,
    addedText: (text: string | number | null | undefined) => `Added ${text}`,
    quoted: (text: string | number | null | undefined) => `"${text}"`,
    image: (ref: string | number | null | undefined) => `Image ${ref}`,
    andMore: (changesCount: string | number | null | undefined) => ` and ${changesCount} more`,
    nodeGone: 'The frame changed. The selected content was not found',
    caption: 'Caption',
    noFrame: 'No frame yet',
  },
})
