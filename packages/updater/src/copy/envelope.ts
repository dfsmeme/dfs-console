import { bilingual } from '@dfs/contracts'

type Value = string | number | null | undefined

export const envelopeCopy = bilingual({
  zh: {
    badKey: '公钥不是 32 字节的 Ed25519 公钥（base64）',
    notInteger: (value: Value) => `清单里只能有整数：${value}`,
    notJsonValue: (kind: Value) => `清单里不能有 ${kind}`,
    notJson: '不是 JSON',
    notManifest: '不是版本清单',
    badSignature: '签名验证未通过',
    unknownKey: '签名所用公钥不受信任',
    missing: (field: Value) => `缺少 ${field}`,
    badField: (field: Value) => `${field} 无效`,
    expired: (at: Value) => `清单 ${at} 已过期`,
    notYet: (at: Value) => `尚未到清单签发时间 ${at}`,
    olderSequence: (got: Value, seen: Value) => `序号 ${got} 低于已记录的序号 ${seen}`,
    sameSequence: (sequence: Value) => `序号 ${sequence} 相同但内容不同`,
  },
  en: {
    badKey: 'Public key is not a 32-byte Ed25519 key (base64)',
    notInteger: (value: Value) => `Manifest numbers must be integers: ${value}`,
    notJsonValue: (kind: Value) => `Manifest can't contain ${kind}`,
    notJson: 'not JSON',
    notManifest: 'not an update manifest',
    badSignature: 'signature does not verify',
    unknownKey: 'not signed by a key this app trusts',
    missing: (field: Value) => `missing ${field}`,
    badField: (field: Value) => `invalid ${field}`,
    expired: (at: Value) => `manifest expired at ${at}`,
    notYet: (at: Value) => `manifest issued in the future (${at})`,
    olderSequence: (got: Value, seen: Value) => `sequence ${got} is lower than the recorded sequence ${seen}`,
    sameSequence: (sequence: Value) => `sequence ${sequence} reused with different content`,
  },
})
