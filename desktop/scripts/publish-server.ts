import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fingerprintOf, publicKeyOf, trustedKey } from '@dfs/updater/envelope'
import { TRIAL_EXTENSION } from '@dfs/updater/server-manifest'
import { channelStatus, publishServer, renewServer } from './server-channel.ts'
import { signTrial } from './trial-package.ts'

const USAGE = `用法：pnpm publish:server [命令] [选项]（路径写绝对路径）

  （不写命令）--package <服务包>     签名、回读验签、核对大小和 sha256，放进自用通道
  keygen --out <私钥文件>             生成自用签名密钥：私钥写进文件（0600，不覆盖已有的），只打印公钥和指纹
  renew                               续签通道里的清单：同一个包、序号加一、新的有效期
  status                              只读：验签，打印通道里的版本和还剩几天到期（不到 14 天退出码 1）
  trial --package <发布版服务包> …     用桌面签名密钥把发布版的服务包签成试用包（${TRIAL_EXTENSION}），回读验签；
        [--out <目录或文件>]          --package 可以给多个（同一版、不同平台），--out 默认当前目录

  --channel <目录>       自用通道，默认 ~/.local/share/dfs-console-channel
  --key <私钥文件>       自用签名私钥（或环境变量 DFS_SERVER_SIGNING_KEY），默认 ~/.config/dfs-console-release/server-signing.key；
                         trial 用桌面签名私钥（或 DFS_UPDATE_SIGNING_KEY，口令在 DFS_UPDATE_SIGNING_PASSPHRASE）
  --public-key <文件>    status 用的公钥（base64 一行），默认 desktop/server-keys.json
  --notes <说明>         这一版改了什么
  --migration <说明>     迁移数据有风险时写一句；--irreversible 不可逆、--manual-migration 要手动迁移、
  --permission <说明>    要额外权限：这几种主机上不自动换，要在主机上 dfs-console update --confirm
  --allow-dirty          允许发从有没提交改动的工作区打的包`

const desktopDir = new URL('../', import.meta.url).pathname

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    package: { type: 'string', multiple: true },
    channel: { type: 'string', default: join(homedir(), '.local', 'share', 'dfs-console-channel') },
    key: { type: 'string' },
    'public-key': { type: 'string' },
    out: { type: 'string' },
    notes: { type: 'string', default: '' },
    migration: { type: 'string' },
    irreversible: { type: 'boolean' },
    'manual-migration': { type: 'boolean' },
    permission: { type: 'string' },
    'allow-dirty': { type: 'boolean' },
  },
})

const log = (line: string) => console.log(line)
const packages = (values.package ?? []).map((file) => resolve(file))

function fail(message: string, code = 2): never {
  console.error(message)
  process.exit(code)
}

function privateKeys() {
  const path =
    values.key ??
    process.env.DFS_SERVER_SIGNING_KEY ??
    join(homedir(), '.config', 'dfs-console-release', 'server-signing.key')
  let mode: number
  try {
    mode = statSync(path).mode
  } catch {
    fail(`找不到自用签名私钥：${path}（--key 或 DFS_SERVER_SIGNING_KEY）`)
  }
  if (mode & 0o077) fail(`私钥文件别人也能读（${path}）：先 chmod 600`)
  return [createPrivateKey({ key: readFileSync(path) })]
}

function desktopKeys() {
  const path = values.key ?? process.env.DFS_UPDATE_SIGNING_KEY
  if (!path) fail('试用包要用桌面签名私钥：--key <文件> 或 DFS_UPDATE_SIGNING_KEY')
  let mode: number
  try {
    mode = statSync(path).mode
  } catch {
    fail(`找不到桌面签名私钥：${path}`)
  }
  if (process.platform !== 'win32' && mode & 0o077) fail(`私钥文件别人也能读（${path}）：先 chmod 600`)
  const passphrase = process.env.DFS_UPDATE_SIGNING_PASSPHRASE
  return [createPrivateKey({ key: readFileSync(path), ...(passphrase ? { passphrase } : {}) })]
}

function trustedKeys() {
  if (values['public-key']) return [trustedKey(readFileSync(values['public-key'], 'utf8').trim())]
  const file = JSON.parse(readFileSync(join(desktopDir, 'server-keys.json'), 'utf8')) as {
    keys: { publicKey: string }[]
  }
  if (!file.keys.length) fail('desktop/server-keys.json 里还没有自用公钥')
  return file.keys.map((key) => trustedKey(key.publicKey))
}

const command = positionals[0] ?? 'publish'
const channel = resolve(values.channel)

try {
  if (command === 'keygen') {
    if (!values.out) fail('要给 --out <私钥文件>')
    const out = resolve(values.out)
    mkdirSync(dirname(out), { recursive: true, mode: 0o700 })
    chmodSync(dirname(out), statSync(dirname(out)).mode & 0o700)
    const { privateKey } = generateKeyPairSync('ed25519')
    writeFileSync(out, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' })
    const publicKey = publicKeyOf(privateKey)
    log(`私钥写到了 ${out}（0600）`)
    log(`公钥：${publicKey}`)
    log(`指纹：${fingerprintOf(publicKey)}`)
  } else if (command === 'publish') {
    if (packages.length !== 1) fail(USAGE)
    if ((values.irreversible || values['manual-migration']) && !values.migration)
      fail('--irreversible、--manual-migration 要和 --migration <说明> 一起给')
    await publishServer({
      channel,
      packageFile: packages[0] as string,
      privateKeys: privateKeys(),
      now: new Date(),
      notes: values.notes,
      migrationNote: values.migration ?? null,
      irreversible: values.irreversible ?? false,
      manualMigration: values['manual-migration'] ?? false,
      permissionNote: values.permission ?? null,
      allowDirty: values['allow-dirty'] ?? false,
      log,
    })
  } else if (command === 'trial') {
    if (!packages.length) fail(USAGE)
    if ((values.irreversible || values['manual-migration']) && !values.migration)
      fail('--irreversible、--manual-migration 要和 --migration <说明> 一起给')
    await signTrial({
      packageFiles: packages,
      out: resolve(values.out ?? '.'),
      privateKeys: desktopKeys(),
      now: new Date(),
      notes: values.notes,
      migrationNote: values.migration ?? null,
      irreversible: values.irreversible ?? false,
      manualMigration: values['manual-migration'] ?? false,
      permissionNote: values.permission ?? null,
      allowDirty: values['allow-dirty'] ?? false,
      log,
    })
  } else if (command === 'renew') {
    await renewServer({ channel, privateKeys: privateKeys(), now: new Date(), log })
  } else if (command === 'status') {
    const status = channelStatus({ channel, trusted: trustedKeys(), now: Date.now() })
    const { manifest } = status
    log(`${manifest.version}+${manifest.build}，序号 ${manifest.sequence}，${manifest.expiresAt} 到期`)
    if (status.expired) fail('已经过期：马上续签（renew）', 1)
    log(`还剩 ${status.daysLeft} 天`)
    if (status.renewDue) fail('不到 14 天：该续签了（renew）', 1)
  } else {
    fail(USAGE)
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
