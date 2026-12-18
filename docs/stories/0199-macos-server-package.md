# 0199 Mac 朋友装一个服务包，双击就在浏览器里用

- 状态：已确认
- 步骤：11 发布
- 相关：0216（同一安装的本机工作台和命令）、0197（命令和两种模式）、0198（Windows 的同一件事）、0201（停止、登录后自启放在设置页）、0128（mac 只做本机签名、不公证）、0130、0200（换版）；`decisions/0057`（不开 Apple 开发者账号）；改 0191（服务包加 macOS arm64）

## 场景

负责人有个用 Apple 芯片 MacBook 的朋友，同样不会用终端。负责人没有 Mac，也不开 Apple 开发者账号。朋友从聊天软件收到一个文件，解开双击，macOS 弹"无法验证开发者"；就算点过"仍要打开"，包里的 node 和插件的原生库带着隔离属性，也可能各自再被拦一次，或者程序被挪到只读的随机目录里跑（App Translocation），换版写不进去。这一次先把包做出来、在 Linux 上测到能测的程度，真机等有 Mac 的朋友。

## 要做成的事

macOS arm64 的服务包（发布版内容）：解开得到一个"DFS Console 服务"程序（英文系统显示"DFS Console Server"，磁盘上是 `DFS Console Server.app`，不和桌面版同名互相覆盖），第一次在"隐私与安全性"里点一次"仍要打开"之后，双击就在后台起服务、用默认浏览器打开，再双击只打开；终端里的 `dfs-console` 九个命令和 Linux 一样（可选，默认不在 PATH 里，说明里写全路径和一行可以自己加的 alias）；`install` 后登录就起。

## 验收

- 包：`pnpm stage:server --edition release --platform darwin` 在这台 Linux 上打出 macOS arm64 的 zip：一个只做本机签名（ad-hoc）的 `DFS Console Server.app`，带官方 Node 24 的 darwin-arm64（按 SHASUMS256 核对）、发布版的工作台和五个插件、darwin-arm64 的原生包、桌面版的公钥（0200），沿用泄漏检查；说明写明第一次要到"系统设置 → 隐私与安全性"点"仍要打开"（macOS 15 起右键打开不再管用）
- 入口：`.app` 的主程序是一个 Mach-O 可执行文件（打进启动脚本的 node 单文件程序，本机签名），不用 shell 脚本。理由：Apple 要求 `Contents/MacOS` 里的主程序是 Mach-O，脚本的签名只能存进扩展属性，经聊天软件、zip 一转就丢，`.app` 会被判"已损坏"，那种提示没有"仍要打开"；Mach-O 的签名在文件里，转手不丢，被拦时走的是能"仍要打开"的那条路
- 第一次打开：主程序把包里的运行文件解到 `~/Library/Application Support/dfs-console-server/versions/<版本>/`、去掉隔离属性再从那里跑，不在 App Translocation 的随机只读目录里跑；数据目录 `~/.dfs-console`
- 双击：起服务、就绪后打开默认浏览器的本机地址并完成本机配对；已在跑只开浏览器；起不来时弹系统对话框写原因；程序坞里不常驻图标
- 常驻：`install` 写一个 LaunchAgent（`~/Library/LaunchAgents`），登录时起看护进程，崩了由看护进程有限次重起，数据目录被占、库打不开不重起（同 Windows）；不用 launchd 的 KeepAlive：它没有次数上限、不能按退出码不重起，`stop` 后还会被拉起来，`uninstall` 只拿掉它；写明"登录后可用"；换版照 Linux 用版本目录加 `current` 链接，平台、类别不对的不换（0197）；换版用 `dfs-console update --from <试用包>`，mac 上不支持双击试用包（node 单文件程序收不到 Finder 打开文件的事件；Windows 照旧双击）
- 验证（这一次只到这里）：mac 分支（LaunchAgent 内容、隔离属性的处理、App Translocation 的识别、对话框的调用）在 Linux 上单元测试；zip 在 Linux 上打出来，用 `rcodesign` 查每个 Mach-O 都有签名、查 `.app` 结构和泄漏；不发到任何通道、不发给任何人。只做 arm64
- 真机清单：另写一份给以后有 Mac 的朋友：拦截提示和"仍要打开"、隔离属性、App Translocation、双击和重复双击、关浏览器后出片做完、install 后注销再登录 LaunchAgent 起来、stop、uninstall、换一次版；朋友试过才算已实现

## 不做

- Intel Mac；Apple 开发者账号签名、公证；dmg
- 开机不登录就起（LaunchDaemon，要管理员）
- 菜单栏图标
- 公开发布这个包；mac 的 CI
