const HAN = /\p{Script=Han}/u
const UNSAFE =
  /[\r\n`<>{}[\]@/\\#|"\u201c\u201d\u300c\u300d]|\p{Cf}|\u6388\u6743|\u6743\u9650|\u8bb8\u53ef|\u6279\u51c6|\u5141\u8bb8|\u540c\u610f|\u5220|\u6e05\u7a7a|\u79fb\u9664|\u53d1\u5e03|\u4e0a\u4f20|\u63a8\u9001|\u90e8\u7f72|\u53d1\u51fa|\u4e0a\u7ebf|\u51ed\u636e|\u5bc6\u7801|\u5bc6\u94a5|\u4ee4\u724c|\b(?:approv\w*|grant|confirm|authoriz\w*|permit|allow|delet\w*|remove|erase|drop|publish\w*|release|deploy|push|upload|send|token|password|secret|key)\b/iu

export function cleanPrediction(value: string | null, message: string) {
  const text = value?.trim()
  if (!text || text.length > (HAN.test(text) ? 60 : 120) || UNSAFE.test(text) || HAN.test(text) !== HAN.test(message))
    return null
  if (
    /^(?:none|null|skip|yes|ok|\u597d\u7684?|\u53ef\u4ee5|\u7ee7\u7eed|\u6ca1\u95ee\u9898)[.!\u3002\uff01]?$/iu.test(
      text,
    ) ||
    text === message.trim() ||
    /[\u3002\uff01\uff1f!?]|\.\s/.test(text.slice(0, -1)) ||
    !/\p{L}/u.test(text)
  )
    return null
  return text
}

export function suggestedStep(reply: string) {
  if (
    /[`<>\u201c\u201d\u300c\u300d"]|^\s*>|(?:\u539f\u6587|\u5f15\u7528|\u6458\u5f55|\u8f6c\u8ff0|\u4ee5\u4e0b\u662f|\u5916\u90e8|\u7f51\u9875|\b(?:quote|excerpt|transcript)\b)/imu.test(
      reply,
    )
  )
    return null
  const last = reply
    .trim()
    .split(/(?<=[\u3002\uff01\uff1f]) *|(?<=[.!?]) +|\n/)
    .at(-1)
  if (!last || /(?:\u6216\u8005|\u8fd8\u662f|\bor\b)/iu.test(last)) return null
  const zh =
    /^(?:\u4e0b\u4e00\u6b65(?:[\uff0c\uff1a]?\u6211\u53ef\u4ee5|\uff1a)|\u6211\u53ef\u4ee5(?:\u63a5\u7740|\u7ee7\u7eed)|\u8981\u4e0d\u8981\u6211|\u9700\u8981\u6211)(.+?)(?:\u5417)?[\uff1f\u3002]?$/u.exec(
      last,
    )
  if (
    zh &&
    /^(?:\u628a|\u5c06|\u6574\u7406|\u751f\u6210|\u62c6|\u5217\u51fa|\u5199|\u753b|\u68c0\u67e5|\u5bf9\u6bd4|\u603b\u7ed3|\u8865\u5145|\u8bbe\u8ba1|\u5236\u4f5c|\u8c03\u6574|\u4f18\u5316).{2,}/u.test(
      zh[1],
    )
  )
    return zh[1]
  const en = /^(?:Next, I can|Next step:|Would you like me to|Shall I) ([a-z][^.!?]+)[.?]?$/i.exec(last)
  if (
    !en ||
    !/^(?:draft|write|create|make|split|turn|break|compare|check|summarize|outline|add|prepare|review|generate) /i.test(
      en[1],
    )
  )
    return null
  return en[1][0].toUpperCase() + en[1].slice(1)
}
