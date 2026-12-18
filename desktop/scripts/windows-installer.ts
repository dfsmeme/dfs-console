import { releaseOf, splitRelease } from '@dfs/updater/server-manifest'
import { distOf } from './server-package-plan.ts'

export const INSTALL_DIR_NAME = 'dfs-console-server'
export const UNINSTALL_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\dfs-console-server'
export const LOGIN_ITEM_NAME = 'DFS Console Server'
export const TRIAL_EXTENSION = '.dfs-trial'
export const TRIAL_PROG_ID = 'DfsConsole.Trial'
export const SHORTCUT_NAMES = { zh: 'DFS Console 服务', en: 'DFS Console Server' }
export const DESKTOP_APP_SHORTCUT = 'DFS Console'

export function nsisString(text: string) {
  if (/[\r\n\0]/.test(text)) throw new Error(`NSIS 字符串里不能有换行：${JSON.stringify(text)}`)
  return `"${text.replaceAll('$', '$$$$').replaceAll('"', '$\\"')}"`
}

export function versionQuad(version: string) {
  const parts = version
    .split(/[.+-]/)
    .slice(0, 3)
    .map((part) => (/^\d+$/.test(part) ? Number(part) : 0))
  while (parts.length < 4) parts.push(0)
  return parts.join('.')
}

const LANGS = [
  { id: 'English', file: 'English.nlf', key: 'en' },
  { id: 'SimpChinese', file: 'SimpChinese.nlf', key: 'zh' },
] as const

const STRINGS: Record<string, { zh: string; en: string }> = {
  AppName: SHORTCUT_NAMES,
  ShortcutName: SHORTCUT_NAMES,
  TrialFileType: { zh: 'DFS Console 试用包', en: 'DFS Console trial package' },
  Configuring: { zh: '正在设置 DFS Console 服务……', en: 'Setting up DFS Console Server...' },
  UpdateCheckFailed: {
    zh: '上次换版尚未结束，或无法确认换版记录。安装已停止，请联系提供安装包的人。',
    en: 'An update is unfinished or its record could not be verified. Setup stopped. Contact the person who provided the installer.',
  },
  LegacyLayout: {
    zh: '发现带 dfs-console-server- 前缀的旧版本目录。安装已停止，原安装和数据未改动。请联系提供安装包的人。',
    en: 'Found an older version folder with the dfs-console-server- prefix. Setup stopped without changing your installation or data. Contact the person who provided the installer.',
  },
  SetupFailed: {
    zh: 'DFS Console 服务安装未完成。',
    en: 'DFS Console Server setup did not finish.',
  },
  Stopping: { zh: '正在停止 DFS Console 服务……', en: 'Stopping DFS Console Server...' },
  TeardownFailed: {
    zh: '停不下 DFS Console 服务，卸载没有进行。',
    en: 'Could not stop DFS Console Server. Nothing was uninstalled.',
  },
  PathTooLong: {
    zh: '用户 PATH 太长，没有改动。要在终端里用 dfs-console，请手动把这个目录加进 PATH：',
    en: 'The user PATH is too long and was left unchanged. To use dfs-console in a terminal, add this folder to PATH yourself:',
  },
  PathLeft: {
    zh: '用户 PATH 太长，没有改动。请手动从 PATH 里去掉：',
    en: 'The user PATH is too long and was left unchanged. Remove this folder from PATH yourself:',
  },
  DataKept: {
    zh: '数据目录（%USERPROFILE%\\.dfs-console）没有删除。',
    en: 'The data folder (%USERPROFILE%\\.dfs-console) was kept.',
  },
}

function langStrings() {
  const lines: string[] = []
  for (const [name, text] of Object.entries(STRINGS)) {
    for (const lang of LANGS)
      lines.push(`LangString ${name} \${LANG_${lang.id.toUpperCase()}} ${nsisString(text[lang.key])}`)
  }
  return lines
}

function pathFunction(prefix: '' | 'un.') {
  return `Function ${prefix}PathWithout
  Exch $R1
  Exch
  Exch $R0
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  Push $R7
  StrCpy $R2 ""
  StrCpy $R3 ""
  StrCpy $R7 0
  StrLen $R4 $R0
  StrCpy $R5 0
  \${Do}
    \${If} $R5 >= $R4
      StrCpy $R6 ";"
    \${Else}
      StrCpy $R6 $R0 1 $R5
    \${EndIf}
    \${If} $R6 == ";"
      \${If} $R3 != $R1
      \${AndIf} $R3 != "$R1\\"
        \${If} $R7 == 1
          StrCpy $R2 "$R2;$R3"
        \${Else}
          StrCpy $R2 $R3
          StrCpy $R7 1
        \${EndIf}
      \${EndIf}
      StrCpy $R3 ""
    \${Else}
      StrCpy $R3 "$R3$R6"
    \${EndIf}
    IntOp $R5 $R5 + 1
  \${LoopUntil} $R5 > $R4
  StrCpy $R0 $R2
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Exch $R0
FunctionEnd`
}

function deleteShortcuts() {
  return Object.values(SHORTCUT_NAMES).map((name) => `  Delete "$SMPROGRAMS\\${name}.lnk"`)
}

export function nsisScript(options: {
  version: string
  build: string
  packageDir: string
  launcherDir: string
  binDir: string
  icon: string
  outFile: string
}) {
  const release = releaseOf(options.version, options.build)
  if (!/^[\w.+-]+$/.test(release) || !splitRelease(release)) throw new Error(`版本目录名无效：${release}`)
  const dist = distOf('release')
  const versionDir = `$INSTDIR\\versions\\${release}`
  const node = `${versionDir}\\node\\node.exe`
  const service = `${versionDir}\\app\\console\\${dist}\\service.js`
  const launcherExe = '$INSTDIR\\launcher\\dfs-console.exe'
  const launchCjs = '$INSTDIR\\launcher\\launch.cjs'
  const iconFile = '$INSTDIR\\launcher\\dfs-console.ico'
  const quad = versionQuad(options.version)
  return `Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel user
!define UNINST_KEY "${UNINSTALL_KEY}"
Name "$(AppName)"
OutFile ${nsisString(options.outFile)}
InstallDir "$LOCALAPPDATA\\Programs\\${INSTALL_DIR_NAME}"
Icon ${nsisString(options.icon)}
UninstallIcon ${nsisString(options.icon)}
BrandingText "$(AppName) ${options.version}"
ShowInstDetails show
ShowUninstDetails show
AutoCloseWindow false

!include LogicLib.nsh
!include WinMessages.nsh
!include FileFunc.nsh

${LANGS.map((lang) => `LoadLanguageFile "\${NSISDIR}\\Contrib\\Language files\\${lang.file}"`).join('\n')}
${langStrings().join('\n')}

VIProductVersion ${quad}
VIFileVersion ${quad}
VIAddVersionKey /LANG=\${LANG_ENGLISH} ProductName "${SHORTCUT_NAMES.en}"
VIAddVersionKey /LANG=\${LANG_ENGLISH} FileDescription "${SHORTCUT_NAMES.en} Setup"
VIAddVersionKey /LANG=\${LANG_ENGLISH} ProductVersion ${nsisString(options.version)}
VIAddVersionKey /LANG=\${LANG_ENGLISH} FileVersion ${nsisString(options.version)}
VIAddVersionKey /LANG=\${LANG_ENGLISH} LegalCopyright "DFS Console"

Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

${pathFunction('')}

${pathFunction('un.')}

Section "Install"
  SetShellVarContext current
  \${If} \${FileExists} "$INSTDIR\\versions\\dfs-console-server-*"
    MessageBox MB_OK|MB_ICONSTOP "$(LegacyLayout)$\\r$\\n$INSTDIR\\versions" /SD IDOK
    Abort "$(LegacyLayout)"
  \${EndIf}
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\\check"
  File "/oname=node.exe" ${nsisString(`${options.packageDir}/node/node.exe`)}
  File "/oname=setup-check.cjs" ${nsisString(`${options.packageDir}/app/console/${dist}/setup-check.cjs`)}
  nsExec::ExecToStack '"$PLUGINSDIR\\check\\node.exe" "$PLUGINSDIR\\check\\setup-check.cjs" "$INSTDIR"'
  Pop $0
  Pop $1
  \${If} $0 S!= "0"
    DetailPrint $1
    MessageBox MB_OK|MB_ICONSTOP "$(UpdateCheckFailed)$\\r$\\n$\\r$\\n$1" /SD IDOK
    Abort "$(UpdateCheckFailed)"
  \${EndIf}
  SetOutPath "$INSTDIR\\launcher"
  SetOverwrite ifdiff
  File "/oname=dfs-console.exe" ${nsisString(`${options.launcherDir}/dfs-console.exe`)}
  File "/oname=launch.cjs" ${nsisString(`${options.launcherDir}/launch.cjs`)}
  File "/oname=dfs-console.ico" ${nsisString(`${options.launcherDir}/dfs-console.ico`)}
  SetOutPath "$INSTDIR\\bin"
  File "/oname=dfs-console.cmd" ${nsisString(`${options.binDir}/dfs-console.cmd`)}
  SetOutPath "${versionDir}"
  File /r ${nsisString(`${options.packageDir}/*`)}

  DetailPrint "$(Configuring)"
  SetOutPath "$INSTDIR"
  nsExec::ExecToStack '"${node}" "${service}" setup --prefix "$INSTDIR"'
  Pop $0
  Pop $1
  DetailPrint $1
  \${If} $0 != 0
    MessageBox MB_OK|MB_ICONSTOP "$(SetupFailed)$\\r$\\n$\\r$\\n$1" /SD IDOK
    Abort "$(SetupFailed)"
  \${EndIf}

${deleteShortcuts().join('\n')}
  CreateShortCut "$SMPROGRAMS\\$(ShortcutName).lnk" "${launcherExe}" '"${launchCjs}"' "${iconFile}" 0

  ClearErrors
  ReadRegStr $0 HKCU "Environment" "Path"
  StrLen $1 "$0;$INSTDIR\\bin"
  IntOp $2 \${NSIS_MAX_STRLEN} - 2
  \${If} $1 > $2
    DetailPrint "$(PathTooLong) $INSTDIR\\bin"
  \${Else}
    Push $0
    Push "$INSTDIR\\bin"
    Call PathWithout
    Pop $1
    \${If} $1 S== $0
      \${If} $0 == ""
        StrCpy $1 "$INSTDIR\\bin"
      \${Else}
        StrCpy $2 $0 1 -1
        \${If} $2 == ";"
          StrCpy $1 "$0$INSTDIR\\bin"
        \${Else}
          StrCpy $1 "$0;$INSTDIR\\bin"
        \${EndIf}
      \${EndIf}
      WriteRegExpandStr HKCU "Environment" "Path" $1
      SendMessage \${HWND_BROADCAST} \${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
    \${EndIf}
  \${EndIf}

  WriteRegStr HKCU "Software\\Classes\\${TRIAL_EXTENSION}" "" "${TRIAL_PROG_ID}"
  WriteRegStr HKCU "Software\\Classes\\${TRIAL_PROG_ID}" "" "$(TrialFileType)"
  WriteRegStr HKCU "Software\\Classes\\${TRIAL_PROG_ID}\\DefaultIcon" "" "${iconFile}"
  WriteRegStr HKCU "Software\\Classes\\${TRIAL_PROG_ID}\\shell\\open\\command" "" '"${launcherExe}" "${launchCjs}" --trial "%1"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  WriteUninstaller "$INSTDIR\\uninstall.exe"
  WriteRegStr HKCU "\${UNINST_KEY}" "DisplayName" "$(AppName)"
  WriteRegStr HKCU "\${UNINST_KEY}" "DisplayVersion" ${nsisString(options.version)}
  WriteRegStr HKCU "\${UNINST_KEY}" "Publisher" "DFS Console"
  WriteRegStr HKCU "\${UNINST_KEY}" "DisplayIcon" "${iconFile}"
  WriteRegStr HKCU "\${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "\${UNINST_KEY}" "UninstallString" '"$INSTDIR\\uninstall.exe"'
  WriteRegStr HKCU "\${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\\uninstall.exe" /S'
  WriteRegDWORD HKCU "\${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "\${UNINST_KEY}" "NoRepair" 1
  \${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "\${UNINST_KEY}" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  StrCpy $1 ""
  ClearErrors
  FileOpen $0 "$INSTDIR\\current" r
  \${IfNot} \${Errors}
    FileRead $0 $1
    FileClose $0
  \${EndIf}
  \${Do}
    StrCpy $2 $1 1 -1
    \${If} $2 == "$\\r"
    \${OrIf} $2 == "$\\n"
    \${OrIf} $2 == " "
      StrCpy $1 $1 -1
    \${Else}
      \${ExitDo}
    \${EndIf}
  \${Loop}
  \${If} $1 != ""
  \${AndIf} \${FileExists} "$INSTDIR\\versions\\$1\\node\\node.exe"
    DetailPrint "$(Stopping)"
    SetOutPath "$INSTDIR"
    nsExec::ExecToStack '"$INSTDIR\\versions\\$1\\node\\node.exe" "$INSTDIR\\versions\\$1\\app\\console\\${dist}\\service.js" teardown --prefix "$INSTDIR"'
    Pop $2
    Pop $3
    DetailPrint $3
    \${If} $2 != 0
      MessageBox MB_OK|MB_ICONSTOP "$(TeardownFailed)$\\r$\\n$\\r$\\n$3" /SD IDOK
      Abort "$(TeardownFailed)"
    \${EndIf}
  \${EndIf}
  DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "${LOGIN_ITEM_NAME}"

${deleteShortcuts().join('\n')}

  ClearErrors
  ReadRegStr $0 HKCU "Environment" "Path"
  StrLen $1 $0
  IntOp $2 \${NSIS_MAX_STRLEN} - 2
  \${If} $1 > $2
    DetailPrint "$(PathLeft) $INSTDIR\\bin"
  \${Else}
    Push $0
    Push "$INSTDIR\\bin"
    Call un.PathWithout
    Pop $1
    \${If} $1 S!= $0
      WriteRegExpandStr HKCU "Environment" "Path" $1
      SendMessage \${HWND_BROADCAST} \${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000
    \${EndIf}
  \${EndIf}

  ReadRegStr $0 HKCU "Software\\Classes\\${TRIAL_EXTENSION}" ""
  \${If} $0 == "${TRIAL_PROG_ID}"
    DeleteRegKey HKCU "Software\\Classes\\${TRIAL_EXTENSION}"
  \${EndIf}
  DeleteRegKey HKCU "Software\\Classes\\${TRIAL_PROG_ID}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  DeleteRegKey HKCU "\${UNINST_KEY}"
  SetOutPath "$TEMP"
  \${If} \${FileExists} "$INSTDIR\\launcher\\launch.cjs"
    RMDir /r "$INSTDIR"
  \${Else}
    Delete "$INSTDIR\\uninstall.exe"
    RMDir "$INSTDIR"
  \${EndIf}
  DetailPrint "$(DataKept)"
SectionEnd
`
}
