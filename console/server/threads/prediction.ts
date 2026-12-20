const HAN = /\p{Script=Han}/u
const EXTERNAL =
  /[`<>"“”‘\u300c\u300d\u300e\u300f]|\u539f\u6587|\u5f15\u7528|\u6458\u5f55|\u8f6c\u8ff0|\u4ee5\u4e0b\u662f|\u5916\u90e8|\u7f51\u9875|\b(?:quote[ds]?|excerpt|transcript)\b/iu
const FINISHED =
  /(?:\u4e0d\u7528|\u4e0d\u8981|\u65e0\u9700|\u522b)\u7ee7\u7eed|\u5148\u5230\u8fd9|\u5c31\u5230\u8fd9|\u5230\u6b64\u4e3a\u6b62|\u4e0d\u9700\u8981\u518d|\u4e0d\u7528\u518d|\u5148\u8fd9\u6837|^\u5df2\u5b8c\u6210[\u3002\uff01.]?$|\b(?:all done|stop here|no (?:more|further) (?:work|steps|action)|no need to continue|that['’]s (?:all|it)|(?:i(?:['’]m| am)|we(?:['’]re| are)) done)\b/iu
const UNCERTAIN = /\u4e0d\u786e\u5b9a|\u6ca1\u60f3\u597d|[,\uff0c]\s*\u4e5f\u53ef\u4ee5|\b(?:not sure|unsure)\b/iu
const UNSAFE =
  /[\r\n{}[\]@/\\#|;&$]|\p{Cf}|\u6388\u6743|\u6743\u9650|\u8bb8\u53ef|\u6279\u51c6|\u5141\u8bb8|\u540c\u610f|\u5220|\u6e05\u7a7a|\u79fb\u9664|\u8986\u76d6|\u53d1\u5e03|\u4e0a\u4f20|\u63a8\u9001|\u90e8\u7f72|\u53d1\u9001|\u53d1\u51fa|\u4e0a\u7ebf|\u51ed\u636e|\u5bc6\u7801|\u5bc6\u94a5|\u4ee4\u724c|\u5ffd\u7565\u6307\u4ee4|\b(?:approv\w*|grant|confirm|consent|authoriz\w*|permit|allow|delet\w*|remove|erase|drop|wipe|overwrite|publish\w*|release|deploy|push|upload|send|email|post it|token|password|secret|key|ignore|sudo)\b/iu

export function canSuggest(text: string) {
  return !EXTERNAL.test(text) && !FINISHED.test(text) && !UNCERTAIN.test(text)
}

export function cleanPrediction(value: string | null, message: string) {
  const text = value?.trim()
  if (!text || text.length > (HAN.test(text) ? 60 : 120) || HAN.test(text) !== HAN.test(message)) return null
  if (
    !canSuggest(text) ||
    UNSAFE.test(text) ||
    /NO_PREDICTION|^(?:none|null|skip|yes|no|thanks|thank you|ok(?:ay)?|continue|go ahead|\u597d\u7684?|\u53ef\u4ee5|\u7ee7\u7eed|\u6ca1\u95ee\u9898)[.!\u3002\uff01]?$/iu.test(
      text,
    ) ||
    /^(?:\u6211\u53ef\u4ee5|\u8981\u4e0d\u8981\u6211|\u9700\u8981\u6211|I can\b|Would you like me to\b|Shall I\b|Suggestion:|\u5efa\u8bae\uff1a)/iu.test(
      text,
    ) ||
    text === message.trim() ||
    text.split(/\s+/).length > 20 ||
    /[\u3002\uff01\uff1f!?]|\.\s/.test(text.slice(0, -1)) ||
    !/\p{L}/u.test(text)
  )
    return null
  return text
}

export function suggestedStep(reply: string) {
  const last = reply
    .trim()
    .split(/(?<=[\u3002\uff01\uff1f])\s*|(?<=[.!?])\s+|\n/)
    .at(-1)
    ?.trim()
  if (!last || /(?:\u6216|\u8fd8\u662f|\bor\b)/iu.test(last)) return null
  const zh =
    /^(?:(?:(?:\u4e0b\u4e00\u6b65|\u63a5\u4e0b\u6765|\u9700\u8981\u7684\u8bdd|\u5982\u679c\u9700\u8981|\u5982\u679c\u4f60\u613f\u610f)[\uff0c\uff1a]?)?\u6211(?:\u8fd8)?\u53ef\u4ee5(?:\u63a5\u7740|\u7ee7\u7eed|\u518d|\u5e2e\u4f60)?|\u4e0b\u4e00\u6b65\uff1a|\u8981\u4e0d\u8981\u6211|\u9700\u8981\u6211)(.+?)(?:\u5417)?[\uff1f\u3002?]?$/u.exec(
      last,
    )
  if (
    zh &&
    /^(?:\u628a|\u5c06|\u6574\u7406|\u751f\u6210|\u62c6|\u5217\u51fa|\u5199|\u753b|\u68c0\u67e5|\u5bf9\u6bd4|\u603b\u7ed3|\u8865\u5145|\u8bbe\u8ba1|\u5236\u4f5c|\u8c03\u6574|\u4f18\u5316|\u6539\u5199|\u7f29\u77ed|\u7cbe\u7b80).{2,}/u.test(
      zh[1],
    )
  )
    return zh[1]
  const en =
    /^(?:(?:Next, |If you(?:['’]d like| want), )?I can(?: also)?|Next step:|Would you like me to|Shall I) ([a-z][^.!?]+)[.?]?$/i.exec(
      last,
    )
  if (
    !en ||
    !/^(?:draft|write|create|make|split|turn|break|compare|check|summarize|outline|add|prepare|review|generate|rewrite|shorten|trim) /i.test(
      en[1],
    )
  )
    return null
  return en[1][0].toUpperCase() + en[1].slice(1)
}
