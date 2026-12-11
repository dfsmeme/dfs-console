## 改了什么

（发布前在这里写这一版改了什么：工作台的托盘和设置页"更新"会显示这一段。）

## 下载哪个

| 系统 | 文件 |
|---|---|
| Linux（推荐，能自动更新） | `dfs-console-<版本>-release-x86_64.AppImage` |
| Linux（Debian、Ubuntu） | `dfs-console-<版本>-release-amd64.deb`（不自动更新，有新版本时提醒你来下载） |
| macOS，Apple 芯片 | `dfs-console-<版本>-release-arm64.dmg` |
| macOS，Intel | `dfs-console-<版本>-release-x64.dmg` |
| Windows 10、11（能自动更新） | `dfs-console-<版本>-release-x64.exe` |

下载后可以核对校验和：Linux 在下载目录运行 `sha256sum -c SHA256SUMS.txt --ignore-missing`，macOS 运行 `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`，看到"OK"就对；Windows 在 PowerShell 里运行 `Get-FileHash dfs-console-*.exe`，和 `SHA256SUMS.txt` 里那一行比。

## macOS 第一次打开

程序没有用 Apple 开发者账号签名和公证，第一次打开时 macOS 会说无法验证开发者：

1. 把 DFS Console 拖进"应用程序"，双击打开，弹窗里点"完成"
2. 打开"系统设置 → 隐私与安全性"，往下找到写着"DFS Console"被阻止的那一条，点"仍要打开"
3. 再点一次"仍要打开"，输入密码确认

以后打开不用再点。mac 版不自动更新：有新版本时工作台会提醒，照上面的步骤下载新的 dmg 覆盖旧的，再点一次"仍要打开"。

## Linux 第一次打开

AppImage：`chmod +x dfs-console-*.AppImage` 后双击或在终端运行；系统没有 libfuse2 时在终端加 `--appimage-extract-and-run`。deb：`sudo apt install ./dfs-console-*.deb`。

## Windows 第一次打开

程序没有代码签名，双击安装包时 Windows 会弹"Windows 已保护你的电脑"：点"更多信息"，再点"仍要运行"。装好后自己打开，桌面和开始菜单里都有 DFS Console。以后的更新在程序里下载、点"重启并更新"装上，不会再弹这个提示。
