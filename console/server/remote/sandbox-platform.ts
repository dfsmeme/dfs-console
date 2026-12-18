import { posix, win32 } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { remoteCopy } from '../copy/remote.ts'
import type { SandboxLaunch, SandboxPlaces } from './sandbox.ts'

const LINUX_ARCH = {
  x64: { audit: 0xc000003e, clone: 56, fork: [57, 58] },
  arm64: { audit: 0xc00000b7, clone: 220, fork: [] },
}

export const BWRAP = '/usr/bin/bwrap'
export const SEATBELT = '/usr/bin/sandbox-exec'
export const WSL_CODEX = '/usr/local/bin/codex'

export function wslCommand(root = process.env.SystemRoot || 'C:\\Windows') {
  return win32.join(root, 'System32', 'wsl.exe')
}

const BPF = { load: 0x20, equals: 0x15, set: 0x45, ret: 6 }
const SECCOMP = { deny: 0x50001, unavailable: 0x50026, allow: 0x7fff0000 }
const CLONE_THREAD = 0x10000

export function threadFilter(arch: string) {
  const cpu = arch === 'x64' || arch === 'arm64' ? LINUX_ARCH[arch] : null
  if (!cpu) throw new Error(copyOf(remoteCopy).sandboxPlatform)
  const instructions: Buffer[] = []
  const emit = (code: number, value: number, yes = 0, no = 0) => {
    const instruction = Buffer.alloc(8)
    instruction.writeUInt16LE(code)
    instruction[2] = yes
    instruction[3] = no
    instruction.writeUInt32LE(value, 4)
    instructions.push(instruction)
  }
  emit(BPF.load, 4)
  emit(BPF.equals, cpu.audit, 1)
  emit(BPF.ret, SECCOMP.deny)
  emit(BPF.load, 0)
  emit(BPF.set, 0x40000000, 0, 1)
  emit(BPF.ret, SECCOMP.deny)
  for (const fork of cpu.fork) {
    emit(BPF.equals, fork, 0, 1)
    emit(BPF.ret, SECCOMP.deny)
  }
  emit(BPF.equals, 435, 0, 1)
  emit(BPF.ret, SECCOMP.unavailable)
  emit(BPF.equals, cpu.clone, 0, 3)
  emit(BPF.load, 16)
  emit(BPF.set, CLONE_THREAD, 1)
  emit(BPF.ret, SECCOMP.deny)
  emit(BPF.ret, SECCOMP.allow)
  return Buffer.concat(instructions)
}

export const WSL_EXEC = ['--cd', '/', '--exec']
const LINUX_BOOT = `
set -eu
filter=$1
shift
exec 3< <(printf '%b' "$filter")
exec /usr/bin/bwrap --seccomp 3 "$@"
`

const WSL_BOOT = `
set -eu
home=$(/usr/bin/wslpath -u "$1")
work=$(/usr/bin/wslpath -u "$2")
shift 2
test -d "$home" && test -d "$work" || exit 1
if [ "$1" != token ]; then unset ACCESS_TOKEN; fi
if [ "$1" != key ]; then unset OPENAI_API_KEY; fi
shift
while IFS= read -r name; do export -n "$name"; done < <(compgen -e)
export HOME=/work TMPDIR=/tmp PATH=/bin CODEX_HOME=/data CODEX_SQLITE_HOME=/data/codex-state
export ACCESS_TOKEN OPENAI_API_KEY LANG LC_ALL LC_CTYPE TZ
filter=$1
shift
exec 3< <(printf '%b' "$filter")
exec /usr/bin/bwrap --seccomp 3 --bind "$home" /data --ro-bind "$work" /work "$@"
`

const RUNTIME_FILES = [
  '/etc/hosts',
  '/etc/resolv.conf',
  '/etc/nsswitch.conf',
  '/etc/ssl/certs/ca-certificates.crt',
  '/etc/pki/tls/certs/ca-bundle.crt',
  '/etc/localtime',
]

export function linuxLaunch(
  places: SandboxPlaces,
  args: string[],
  env: SandboxLaunch['env'],
  windows: boolean,
  probe = false,
  arch = process.arch,
): SandboxLaunch {
  const filter = [...threadFilter(arch)].map((byte) => `\\x${byte.toString(16).padStart(2, '0')}`).join('')
  const work = windows ? '/work' : places.workDir
  const program = probe ? '/bin/bash' : windows ? WSL_CODEX : places.executable
  const target = probe ? '/bin/bash' : '/bin/codex'
  const triple = arch === 'arm64' ? 'aarch64-linux-gnu' : 'x86_64-linux-gnu'
  const probeLibraries = probe
    ? [
        arch === 'arm64' ? '/lib/ld-linux-aarch64.so.1' : '/lib64/ld-linux-x86-64.so.2',
        ...['libc.so.6', 'libtinfo.so.6', 'libtinfo.so.5', 'libdl.so.2', 'libpthread.so.0'].flatMap((name) => [
          `/lib/${triple}/${name}`,
          `/lib64/${name}`,
        ]),
      ]
    : []
  const runtime = [
    '--unshare-user',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--unshare-cgroup-try',
    '--die-with-parent',
    '--new-session',
    '--cap-drop',
    'ALL',
    '--as-pid-1',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
    ...[...RUNTIME_FILES, ...probeLibraries].flatMap((file) => ['--ro-bind-try', file, file]),
    '--ro-bind',
    program,
    target,
    ...(windows ? [] : ['--bind', places.home, places.home, '--ro-bind', work, work]),
    '--chdir',
    work,
    '--remount-ro',
    '/',
    '--',
    target,
    ...args,
  ]
  const bash = ['--noprofile', '--norc', '-c']
  if (!windows)
    return { command: '/bin/bash', cwd: places.workDir, args: [...bash, LINUX_BOOT, 'dfs', filter, ...runtime], env }
  return {
    command: wslCommand(),
    cwd: places.workDir,
    args: [
      ...WSL_EXEC,
      '/bin/bash',
      ...bash,
      WSL_BOOT,
      'dfs',
      places.home,
      places.workDir,
      env.ACCESS_TOKEN ? 'token' : env.OPENAI_API_KEY ? 'key' : 'none',
      filter,
      ...runtime,
    ],
    env: {
      ...env,
      SystemRoot: process.env.SystemRoot,
      WSLENV: 'ACCESS_TOKEN/u:OPENAI_API_KEY/u:LANG/u:LC_ALL/u:LC_CTYPE/u:TZ/u',
    },
  }
}

const MAC_POLICY = `
(version 1)
(deny default)
(allow process-exec (literal (param "PROGRAM")))
(allow file-read-data (literal "/"))
(allow file-read* (literal (param "PROGRAM")) (subpath (param "WORK"))
  (subpath "/usr/lib") (subpath "/System/Library")
  (literal "/private/etc/hosts") (literal "/private/etc/resolv.conf")
  (literal "/private/etc/ssl/cert.pem") (literal "/private/etc/localtime")
  (literal "/dev/random") (literal "/dev/urandom"))
(allow file-read* file-write* (subpath (param "DATA")) (literal "/dev/null"))
(allow file-read-metadata (literal "/etc"))
(allow sysctl-read)
(allow mach-lookup (global-name "com.apple.trustd.agent") (global-name "com.apple.trustd")
  (global-name "com.apple.SystemConfiguration.DNSConfiguration") (global-name "com.apple.system.opendirectoryd.libinfo"))
(allow network-outbound (remote ip) (literal "/private/var/run/mDNSResponder"))
`

function parentsOf(path: string) {
  const parents: string[] = []
  for (let dir = posix.dirname(path); !parents.includes(dir); dir = posix.dirname(dir)) parents.push(dir)
  return parents
}

export function macLaunch(places: SandboxPlaces, args: string[], env: SandboxLaunch['env']): SandboxLaunch {
  const parents = parentsOf(places.home)
  const parentRule = `(allow file-read-metadata ${parents.map((_, i) => `(literal (param "PARENT${i}"))`).join(' ')})\n`
  return {
    command: SEATBELT,
    args: [
      '-D',
      `PROGRAM=${places.executable}`,
      '-D',
      `WORK=${places.workDir}`,
      '-D',
      `DATA=${places.home}`,
      ...parents.flatMap((dir, i) => ['-D', `PARENT${i}=${dir}`]),
      '-p',
      MAC_POLICY + parentRule,
      places.executable,
      ...args,
    ],
    env: { ...env, TMPDIR: places.home, PATH: '' },
  }
}
