import { bilingual } from '@dfs/contracts'

type Value = string | number | null | undefined

export const serviceCopy = bilingual({
  zh: {
    desktopUsage:
      'dfs-console start | status | open | pair | codex <install | remove | status> | stop [--wait | --force] | restart | install | uninstall | help\n--data <目录> 选择本机工作台，--port <端口> 设置端口。install 开启登录自启，uninstall 只关闭自启。',
    desktopFailed: (reason: Value, file: Value) => `工作台启动失败（${reason}），请查看 ${file}`,
    legacyService: '旧版本未提供工作台身份和受保护的停止命令。请从原安装停止并升级服务。',
    missingData: (path: string) => `找不到上次选择的数据目录 ${path}。请重新连接磁盘，或用 --data 指定其他位置。`,
    chooseData: '找到多份数据，请用 --data 选择一个位置',
    workspace: (name: Value, id: Value, projects: string[], peers: string[]) =>
      `本机工作台：${name} · ${id}\n项目（${projects.length}）：${projects.join('、')}\n连接（${peers.length}）：${peers.join('、')}`,
    desktopMode: (resident: boolean): string => (resident ? '模式：常驻' : '模式：普通'),
    login: (on: boolean): string => (on ? '登录后自启已开启' : '登录后自启已关闭'),

    usage: [
      '用法：dfs-console <命令>',
      '',
      '  start      起服务，等它起来后打印地址；已在跑就只打印地址',
      '  stop       停服务；有活在跑时不停并列出来，--wait 等它们做完再停，--force 立刻停',
      '  restart    停了再起，--wait、--force 同 stop',
      '  status     看运行状态、模式、版本、地址',
      '  open       没在跑就先起，再在浏览器里打开本机地址',
      '  pair       问正在跑的工作台要一个配对链接和短码',
      '  codex      install 把 DFS 装进 Codex，remove 卸下，status 查看，background-on|off 开关自动启动；--data 数据目录',
      '  update     从自用通道换上新版；--check 只查不换，--confirm 确认要在主机上确认的版本，',
      '             --leave-recovery 库对上后离开恢复模式，--auto on|off 开关自动安装，--hour 时段的开始整点',
      '  install    常驻模式：开机就起。从解开的服务包运行时先装到程序目录、写用户级 systemd 单元',
      '             --prefix 程序目录  --unit 单元名  --state 状态目录  --unit-dir 单元文件目录',
      '             --data 数据目录  --port 端口  --link 命令链接目录  --channel 自用通道  --no-link  --no-start',
      '  uninstall  回到普通模式：开机不再起；程序、数据、配置都留着',
      '',
      '没装过时 start 先装（不设开机启动）；--prefix 给别的程序目录',
    ].join('\n'),
    unknownCommand: (command: Value) => `没有这个命令：${command}`,
    badUnit: (value: Value) => `单元名不对：${value}`,
    badPort: (value: Value) => `端口不对：${value}`,
    noVersion: (file: Value) => `服务包里没有版本信息：${file}`,
    notLinux: '服务包只能装在 Linux x64 上',
    windowsOnly: '这个命令只在 Windows 和 macOS 上用',
    setupOutside: (root: Value, prefix: Value) => `${root} 不在 ${prefix}\\versions 下，安装程序没放对`,
    setupBlocked: (file: Value) =>
      `上次换版尚未结束，或无法确认换版记录。安装已停止，请联系提供安装包的人。检查位置：${file}`,
    setupDone: (version: Value, data: Value) => `已装好 ${version}，数据目录 ${data}`,
    teardownDone: '已停下并拿掉登录项，数据目录留着',
    copying: (from: Value, to: Value) => `拷贝程序：${from} → ${to}`,
    reused: (dir: Value) => `这一版已经装过：${dir}`,
    current: (dir: Value) => `当前版本：${dir}`,
    unitWritten: (file: Value) => `单元文件：${file}`,
    linked: (link: Value) => `命令：${link}`,
    linkSkipped: (link: Value) => `${link} 已经存在且不是这个程序的链接，没有动它`,
    lockedBy: (pid: Value, command: Value) =>
      `数据目录正被另一个工作台占着（进程 ${pid}：${command}），先停掉它再启动单元；单元已设为开机启动，这次没有启动`,
    noStart: '按 --no-start 没有启动单元',
    started: (unit: Value) => `已启动 ${unit}`,
    startFailed: (unit: Value, detail: Value) =>
      `${unit} 没起来：${detail}\n看日志：journalctl --user -u ${unit} -n 100`,
    waiting: '等工作台起来……',
    ready: (origin: Value) => `工作台起来了：${origin}。要配对新设备时运行 dfs-console pair`,
    notReady: (unit: Value) => `一分钟内没等到工作台回应，看日志：journalctl --user -u ${unit} -n 100`,
    systemctlFailed: (args: Value, detail: Value) => `systemctl --user ${args} 失败：${detail}`,
    managerFailed: (action: Value, detail: Value) => `${action} 没做成：${detail}`,
    invalidServiceLayout: (prefix: Value) =>
      `无法核实 ${prefix} 的服务安装信息，未打开工作台数据库。请核对安装记录、版本目录和服务设置。`,
    notInstalled: '还没装过：先运行 dfs-console install',
    notRunning: (dataDir: Value) => `数据目录 ${dataDir} 上没有在跑的工作台；先启动它再配对`,
    noControl: (message: Value) => `工作台在跑，但问它要配对链接没成功（${message}）；重启单元后再试`,
    statusPrefix: (value: Value) => `程序目录：${value}`,
    statusVersion: (version: Value, build: Value) => `当前版本：${version}（${build}）`,
    loginUnknown: '无法核实 Windows 登录启动项，请检查注册表读取权限。',
    supervisorUnknown: (file: Value) => `无法核实看护进程状态，请检查记录和读取权限：${file}`,
    statusManagerFailed: (detail: Value) => `无法核实服务状态或自启设置。管理器查询失败：${detail}`,
    statusUnit: (unit: Value, state: Value) => `单元：${unit}（${state}）`,
    statusData: (value: Value) => `数据目录：${value}`,
    statusPort: (value: Value) => `端口：${value}`,
    statusHolder: (pid: Value, command: Value) => `占着数据目录的工作台：进程 ${pid}：${command}`,
    statusNoHolder: '没有工作台占着数据目录',
    statusMode: (resident: boolean): string =>
      resident ? '模式：常驻（开机就起）' : '模式：普通（开机不起，dfs-console start 起）',
    statusRunning: (pid: Value) => `状态：运行中（进程 ${pid}）`,
    statusStopped: '状态：已停',
    statusLocal: (origin: Value) => `本机地址：${origin}`,
    alreadyRunning: '已经在跑',
    unitBusy: '正在更改服务单元或无法取得操作锁，请稍后重试。',
    mismatched: '当前实例与安装记录对不上，已停止操作。请核对数据目录、单元和启动记录。',
    notRunningStop: '没在跑',
    notOurs: (detail: Value) => `数据目录被另一个工作台占着，不是这份安装起的，没有动它：\n${detail}`,
    busy: (list: Value) =>
      `有活在跑：${list}。没停。\n等它们做完再停，或者加 --wait 等它们做完自动停，加 --force 立刻停（会打断它们）`,
    waitingFor: (list: Value) => `暂停接新活，等这些做完：${list}（Ctrl-C 放弃，不停）`,
    waitCancelled: '没停，已放开写入',
    forced: (list: Value) => `立刻停，打断了：${list}`,
    stopping: '正在停……',
    stopped: '已停',
    stopTimeout: (unit: Value) => `一分半内没停下来，看日志：journalctl --user -u ${unit} -n 100`,
    noControlStop: (message: Value) => `问不通正在跑的工作台（${message}），查不到有没有活在跑；要按进程停就加 --force`,
    byPid: (pid: Value) => `管理通道不通，按数据目录锁里的进程 ${pid} 停（命令行和启动时间都对得上）`,
    pidMismatch: (pid: Value) =>
      `数据目录锁里的进程 ${pid} 和记下的命令行或启动时间对不上，可能已经是别的进程，没有动它`,
    portTaken: (port: Value, owner: Value, command = 'install') =>
      `端口 ${port} 被${owner ? ` ${owner} ` : '别的程序'}占着，没有启动，也没有去停它。换端口：dfs-console ${command} --port <端口>`,
    portOwner: (name: Value, pid: Value) => `${name}（进程 ${pid}）`,
    resident: (unit: Value) => `常驻模式：开机就起（${unit}）`,
    residentWindows: '常驻模式：登录 Windows 后可用',
    residentMac: '常驻模式：登录后可用',
    alreadyResident: '本来就是常驻模式',
    noLinger: '这个用户没开 linger：登录以后才起。要开机就起，运行 loginctl enable-linger',
    onDemand: '回到普通模式：开机不再自己起。程序、数据、配置、配对都留着；这次在跑的照跑，要停运行 dfs-console stop',
    alreadyOnDemand: '本来就是普通模式',
    opened: (url: Value) => `已在浏览器打开 ${url}`,
    noBrowser: (url: Value) => `这台没有图形界面，没开浏览器。本机地址：${url}`,
    otherInstalled: (installed: Value, here: Value) =>
      `这台已经装了 ${installed}，和这一份（${here}）不一样；换版用 dfs-console update，要装这一份就用它的 dfs-console install`,
    newPrefixNeeds: (prefix: Value, missing: Value) =>
      `${prefix} 还没装过：装到别的程序目录时要写明 ${missing}，不会用这台默认的单元、数据目录和端口`,
  },
  en: {
    desktopUsage:
      'dfs-console start | status | open | pair | codex <install | remove | status> | stop [--wait | --force] | restart | install | uninstall | help\nUse --data <folder> to select a local console and --port <port> to set its port. Install starts it at login. Uninstall only disables startup.',
    desktopFailed: (reason: Value, file: Value) => `Console failed to start (${reason}). See ${file}`,
    legacyService:
      'This older service lacks workspace identity and guarded stop commands. Stop and upgrade it from its original installation.',
    missingData: (path: string) =>
      `The selected data folder ${path} is unavailable. Reconnect the drive or choose another folder with --data.`,
    chooseData: 'Multiple data folders found. Choose one with --data',
    workspace: (name: Value, id: Value, projects: string[], peers: string[]) =>
      `Local console: ${name} · ${id}\nProjects (${projects.length}): ${projects.join(', ')}\nConnections (${peers.length}): ${peers.join(', ')}`,
    desktopMode: (resident: boolean): string => (resident ? 'Mode: resident' : 'Mode: on-demand'),
    login: (on: boolean): string => (on ? 'Start at login is on' : 'Start at login is off'),

    usage: [
      'Usage: dfs-console <command>',
      '',
      '  start      Start the server, wait until it is up and print the addresses; if running, just print them',
      '  stop       Stop the server; if work is running, list it and do not stop. --wait stops once it is done,',
      '             --force stops now',
      '  restart    Stop, then start. --wait and --force as for stop',
      '  status     Show whether it is running, the mode, version and addresses',
      '  open       Start it if needed, then open the local address in the browser',
      '  pair       Ask the running console for a pairing link and code',
      '  codex      install adds DFS to Codex, remove takes it out, status checks it, background-on|off sets automatic start; --data data dir',
      '  update     Install the new version from the personal channel; --check only checks, --confirm confirms',
      '             a version that needs it, --leave-recovery leaves recovery mode once the databases match,',
      '             --auto on|off turns automatic install on or off, --hour sets the window start hour',
      '  install    Resident mode: start at boot. Run from an unpacked package, it installs into the program dir',
      '             and writes a user systemd unit first',
      '             --prefix program dir  --unit unit name  --state state dir  --unit-dir unit file dir',
      '             --data data dir  --port port  --link command link dir  --channel personal channel  --no-link  --no-start',
      '  uninstall  Back to on-demand mode: no start at boot; program, data and settings stay',
      '',
      'Before installing, start installs first (without starting at boot); --prefix picks another program dir',
    ].join('\n'),
    unknownCommand: (command: Value) => `No such command: ${command}`,
    badUnit: (value: Value) => `Bad unit name: ${value}`,
    badPort: (value: Value) => `Bad port: ${value}`,
    noVersion: (file: Value) => `The server package has no version info: ${file}`,
    notLinux: 'The server package only installs on Linux x64',
    windowsOnly: 'This command is only for Windows and macOS',
    setupOutside: (root: Value, prefix: Value) =>
      `${root} is not under ${prefix}\\versions; the installer put it in the wrong place`,
    setupBlocked: (file: Value) =>
      `An update is unfinished or its record could not be verified. Setup stopped. Contact the person who provided the installer. Checked: ${file}`,
    setupDone: (version: Value, data: Value) => `Installed ${version}; data folder ${data}`,
    teardownDone: 'Stopped and removed the sign-in item; the data folder stays',
    copying: (from: Value, to: Value) => `Copying the program: ${from} → ${to}`,
    reused: (dir: Value) => `This version is already installed: ${dir}`,
    current: (dir: Value) => `Current version: ${dir}`,
    unitWritten: (file: Value) => `Unit file: ${file}`,
    linked: (link: Value) => `Command: ${link}`,
    linkSkipped: (link: Value) => `${link} already exists and isn't a link to this program, so it was left alone`,
    lockedBy: (pid: Value, command: Value) =>
      `Another console is using the data folder (process ${pid}: ${command}). Stop it before starting the unit. The unit is enabled at boot but wasn't started now`,
    noStart: 'Not starting the unit (--no-start)',
    started: (unit: Value) => `Started ${unit}`,
    startFailed: (unit: Value, detail: Value) =>
      `${unit} didn't start: ${detail}\nSee the log: journalctl --user -u ${unit} -n 100`,
    waiting: 'Waiting for the console…',
    ready: (origin: Value) => `The console is up: ${origin}. To pair a new device, run dfs-console pair`,
    notReady: (unit: Value) =>
      `The console didn't answer within a minute. See the log: journalctl --user -u ${unit} -n 100`,
    systemctlFailed: (args: Value, detail: Value) => `systemctl --user ${args} failed: ${detail}`,
    managerFailed: (action: Value, detail: Value) => `${action} failed: ${detail}`,
    invalidServiceLayout: (prefix: Value) =>
      `Could not verify the service installation at ${prefix}. The console database was left closed. Check the installation record, version directories and service settings.`,
    notInstalled: 'Not installed yet: run dfs-console install first',
    notRunning: (dataDir: Value) => `No console is running on the data folder ${dataDir}. Start it before pairing`,
    noControl: (message: Value) =>
      `The console is running, but asking it for a pairing link failed (${message}). Restart the unit and try again`,
    statusPrefix: (value: Value) => `Program dir: ${value}`,
    statusVersion: (version: Value, build: Value) => `Current version: ${version} (${build})`,
    loginUnknown: 'Could not verify the Windows startup entry. Check registry read permissions.',
    supervisorUnknown: (file: Value) =>
      `Could not verify the supervisor status. Check the record and read permissions for ${file}.`,
    statusManagerFailed: (detail: Value) =>
      `Could not verify service status or startup settings. Service manager query failed: ${detail}`,
    statusUnit: (unit: Value, state: Value) => `Unit: ${unit} (${state})`,
    statusData: (value: Value) => `Data folder: ${value}`,
    statusPort: (value: Value) => `Port: ${value}`,
    statusHolder: (pid: Value, command: Value) => `Console using the data folder: process ${pid}: ${command}`,
    statusNoHolder: 'No console is using the data folder',
    statusMode: (resident: boolean): string =>
      resident ? 'Mode: resident (starts at boot)' : 'Mode: on-demand (not at boot; dfs-console start starts it)',
    statusRunning: (pid: Value) => `State: running (process ${pid})`,
    statusStopped: 'State: stopped',
    statusLocal: (origin: Value) => `Local address: ${origin}`,
    alreadyRunning: 'Already running',
    unitBusy: 'Could not lock the service unit. Another operation may be in progress. Try again later.',
    mismatched:
      'The running instance does not match the installation. Check the data folder, service unit and startup record.',
    notRunningStop: 'Not running',
    notOurs: (detail: Value) =>
      `Another console is using the data folder and wasn't started by this install, so it was left alone:\n${detail}`,
    busy: (list: Value) =>
      `Work is running: ${list}. Not stopped.\nStop once it is done, or add --wait to stop when it finishes, or --force to stop now (interrupting it)`,
    waitingFor: (list: Value) => `New work is paused. Waiting for: ${list} (Ctrl-C gives up without stopping)`,
    waitCancelled: 'Not stopped; saving is allowed again',
    forced: (list: Value) => `Stopping now, interrupting: ${list}`,
    stopping: 'Stopping…',
    stopped: 'Stopped',
    stopTimeout: (unit: Value) => `It didn't stop within 90 seconds. See the log: journalctl --user -u ${unit} -n 100`,
    noControlStop: (message: Value) =>
      `Couldn't reach the running console (${message}), so there is no way to see whether work is running. Add --force to stop the process`,
    byPid: (pid: Value) =>
      `The control socket doesn't answer; stopping process ${pid} from the data folder lock (command line and start time match)`,
    pidMismatch: (pid: Value) =>
      `Process ${pid} in the data folder lock doesn't match the recorded command line or start time. It may be another program now, so it was left alone`,
    portTaken: (port: Value, owner: Value, command = 'install') =>
      `Port ${port} is taken by ${owner || 'another program'}. Not started, and that program was left alone. To use another port: dfs-console ${command} --port <port>`,
    portOwner: (name: Value, pid: Value) => `${name} (process ${pid})`,
    resident: (unit: Value) => `Resident mode: starts at boot (${unit})`,
    residentWindows: 'Resident mode: available after you sign in to Windows',
    residentMac: 'Resident mode: available after you log in',
    alreadyResident: 'Already in resident mode',
    noLinger:
      'Linger is off for this user, so it starts after you log in. To start at boot, run loginctl enable-linger',
    onDemand:
      'Back to on-demand mode: it no longer starts at boot. Program, data, settings and pairings stay; the running one keeps running (dfs-console stop stops it)',
    alreadyOnDemand: 'Already in on-demand mode',
    opened: (url: Value) => `Opened ${url} in the browser`,
    noBrowser: (url: Value) => `No desktop here, so no browser was opened. Local address: ${url}`,
    otherInstalled: (installed: Value, here: Value) =>
      `${installed} is already installed here, which differs from this package (${here}). Use dfs-console update to switch versions, or this package's dfs-console install to install it`,
    newPrefixNeeds: (prefix: Value, missing: Value) =>
      `Nothing is installed at ${prefix} yet. To install into another program dir, give ${missing}; the default unit, data folder and port aren't used`,
  },
})
