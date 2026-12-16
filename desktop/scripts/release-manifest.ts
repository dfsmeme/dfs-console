import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { parseArgs } from 'node:util'
import { fingerprintOf, publicKeyOf, type TrustedKey, trustedKey } from '@dfs/updater/envelope'
import { DEFAULT_UPDATE_FEED } from '../src/updates.ts'
import { manifestStatus, publishRelease, renewRelease, signRelease, smoke } from './release-plan.ts'
import { githubStore, localStore } from './release-store.ts'

const USAGE = `用法：node scripts/release-manifest.ts <命令> [选项]

  keygen --out <私钥文件>              生成签名密钥：私钥写进文件（0600，不覆盖已有的），只打印公钥和指纹
  sign --tag vX.Y.Z                     核对草稿里的安装包和 SHA256SUMS.txt，签清单、上传、回读验证
  publish --tag vX.Y.Z                  再回读验证一次，发布草稿
  smoke [--tag vX.Y.Z]                  读公开直链：验签、核对每个安装包的地址能下、大小对
  renew --tag vX.Y.Z                    续签已发布的最新版：序号加一、新的有效期，替换清单、回读验证
  status                                只读：验签，打印还剩几天到期（不到 14 天退出码 1，读不到或验不过 2）

  --repo <owner/name>   发布仓库，默认 dfsmeme/dfs-console
  --site <目录>         改用本机目录当发布站（测试用，见 release-store.ts 的 localStore）
  --feed <地址>         清单直链，默认 ${DEFAULT_UPDATE_FEED}
  --key <私钥文件>      签名私钥（或环境变量 DFS_UPDATE_SIGNING_KEY）；换钥期间给两次，两把都签；口令从 DFS_UPDATE_SIGNING_PASSPHRASE 读
  --public-key <文件>   只信这把公钥（测试用），默认 desktop/update-keys.json
  --sequence <N>        指定序号（默认接着公开清单的加一）
  --migration <说明>    这一版迁移数据有风险时写一句说明
  --irreversible        迁移不可逆（要和 --migration 一起给）；装好的程序不自动装，等用户确认
  --manual-migration    要手动迁移（要和 --migration 一起给）；同上
  --permission <说明>   换新版要额外权限时写一句说明；同上`

const desktopDir = new URL('../', import.meta.url).pathname

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    tag: { type: 'string' },
    repo: { type: 'string', default: 'dfsmeme/dfs-console' },
    site: { type: 'string' },
    feed: { type: 'string', default: DEFAULT_UPDATE_FEED },
    key: { type: 'string', multiple: true },
    'public-key': { type: 'string' },
    sequence: { type: 'string' },
    migration: { type: 'string' },
    irreversible: { type: 'boolean' },
    'manual-migration': { type: 'boolean' },
    permission: { type: 'string' },
    out: { type: 'string' },
  },
})

const log = (line: string) => console.log(line)
const command = positionals[0]

function fail(message: string, code = 2): never {
  console.error(message)
  process.exit(code)
}

function trustedKeys(): TrustedKey[] {
  if (values['public-key']) return [trustedKey(readFileSync(values['public-key'], 'utf8').trim())]
  const file = JSON.parse(readFileSync(join(desktopDir, 'update-keys.json'), 'utf8')) as {
    keys: { publicKey: string }[]
  }
  if (!file.keys.length) fail('desktop/update-keys.json 里还没有公钥')
  return file.keys.map((key) => trustedKey(key.publicKey))
}

function privateKeys() {
  const paths = values.key?.length
    ? values.key
    : (process.env.DFS_UPDATE_SIGNING_KEY ?? '').split(delimiter).filter(Boolean)
  if (!paths.length) fail('要给签名私钥：--key <文件> 或 DFS_UPDATE_SIGNING_KEY')
  const passphrase = process.env.DFS_UPDATE_SIGNING_PASSPHRASE
  return paths.map((path) => {
    if (process.platform !== 'win32' && statSync(path).mode & 0o077) fail(`私钥文件别人也能读（${path}）：先 chmod 600`)
    return createPrivateKey({ key: readFileSync(path), ...(passphrase ? { passphrase } : {}) })
  })
}

function store() {
  return values.site ? localStore(values.site) : githubStore(values.repo)
}

function tag() {
  if (!values.tag) fail('要给 --tag vX.Y.Z')
  return values.tag
}

try {
  if (command === 'keygen') {
    if (!values.out) fail('要给 --out <私钥文件>')
    const { privateKey: key } = generateKeyPairSync('ed25519')
    const passphrase = process.env.DFS_UPDATE_SIGNING_PASSPHRASE
    const pem = key.export({
      format: 'pem',
      type: 'pkcs8',
      ...(passphrase ? { cipher: 'aes-256-cbc', passphrase } : {}),
    })
    writeFileSync(values.out, pem, { mode: 0o600, flag: 'wx' })
    const publicKey = publicKeyOf(key)
    log(`私钥写到了 ${values.out}（0600）${passphrase ? '，用口令加密' : ''}`)
    log(`公钥：${publicKey}`)
    log(`指纹：${fingerprintOf(publicKey)}`)
  } else if (command === 'sign') {
    if ((values.irreversible || values['manual-migration']) && !values.migration)
      fail('--irreversible、--manual-migration 要和 --migration <说明> 一起给')
    await signRelease({
      store: store(),
      tag: tag(),
      feed: values.feed,
      privateKeys: privateKeys(),
      trusted: trustedKeys(),
      fetch,
      now: new Date(),
      ...(values.sequence ? { sequence: Number(values.sequence) } : {}),
      migrationNote: values.migration ?? null,
      irreversible: values.irreversible ?? false,
      manualMigration: values['manual-migration'] ?? false,
      permissionNote: values.permission ?? null,
      log,
    })
  } else if (command === 'publish') {
    publishRelease({ store: store(), tag: tag(), feed: values.feed, trusted: trustedKeys(), now: Date.now(), log })
  } else if (command === 'smoke') {
    await smoke({
      feed: values.feed,
      trusted: trustedKeys(),
      fetch,
      now: Date.now(),
      ...(values.tag ? { version: values.tag.replace(/^v/, '') } : {}),
      log,
    })
    log('烟测通过')
  } else if (command === 'renew') {
    await renewRelease({
      store: store(),
      tag: tag(),
      feed: values.feed,
      privateKeys: privateKeys(),
      trusted: trustedKeys(),
      fetch,
      now: new Date(),
      log,
    })
    await smoke({ feed: values.feed, trusted: trustedKeys(), fetch, now: Date.now(), log })
    log('续签完成，烟测通过')
  } else if (command === 'status') {
    const status = await manifestStatus({ feed: values.feed, trusted: trustedKeys(), fetch, now: Date.now() })
    const { manifest } = status
    log(`v${manifest.version}，序号 ${manifest.sequence}，${manifest.issuedAt} 签发，${manifest.expiresAt} 到期`)
    if (status.expired) fail('已经过期：马上续签（renew）', 1)
    log(`还剩 ${status.daysLeft} 天`)
    if (status.renewDue) fail('不到 14 天：该续签了（renew）', 1)
  } else {
    fail(USAGE)
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
