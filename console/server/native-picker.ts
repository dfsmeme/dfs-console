import { spawn } from 'node:child_process'
import { findExecutable } from '@dfs/contracts/process'

export const NATIVE_PICK_TIMEOUT_MS = 120_000

type Env = Record<string, string | undefined>

export interface PickerCommand {
  command: string
  args: string[]
  env: Env
  cancelCodes: number[]
}

export type PickerTool = 'powershell' | 'osascript' | 'zenity' | 'kdialog'

const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DfsFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog {}
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint count, IntPtr specs);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void SetDefaultFolder(IShellItem item);
    void SetFolder(IShellItem item);
    void GetFolder(out IShellItem item);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem item);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr bc, ref Guid handler, ref Guid iid, out IntPtr result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr bc, ref Guid iid, out IShellItem item);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static string Pick(string start, string title) {
    IFileDialog dialog = (IFileDialog)new FileOpenDialog();
    uint options;
    dialog.GetOptions(out options);
    dialog.SetOptions(options | 0x20 | 0x40 | 0x800);
    if (!String.IsNullOrEmpty(title)) dialog.SetTitle(title);
    if (!String.IsNullOrEmpty(start)) {
      try {
        Guid iid = typeof(IShellItem).GUID;
        IShellItem folder;
        SHCreateItemFromParsingName(start, IntPtr.Zero, ref iid, out folder);
        dialog.SetFolder(folder);
      } catch {}
    }
    if (dialog.Show(GetForegroundWindow()) != 0) return null;
    IShellItem result;
    dialog.GetResult(out result);
    string path;
    result.GetDisplayName(0x80058000, out path);
    return path;
  }
}
'@
$picked = [DfsFolderPicker]::Pick($env:DFS_PICK_START, $env:DFS_PICK_TITLE)
if ($picked) { [Console]::Out.Write($picked); exit 0 }
exit 1
`

function encodePowerShell(script: string) {
  return Buffer.from(script, 'utf16le').toString('base64')
}

function appleString(value: string) {
  return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

export function pickerTool(
  platform: NodeJS.Platform = process.platform,
  env: Env = process.env,
  find: (name: string) => string | null = (name) => findExecutable(name, { env, platform }),
): { tool: PickerTool; path: string } | null {
  if (platform === 'win32') {
    const root = env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows'
    return { tool: 'powershell', path: `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` }
  }
  if (platform === 'darwin') return { tool: 'osascript', path: '/usr/bin/osascript' }
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return null
  for (const tool of ['zenity', 'kdialog'] as const) {
    const path = find(tool)
    if (path) return { tool, path }
  }
  return null
}

export function pickerCommand(
  picker: { tool: PickerTool; path: string },
  start: string,
  title: string,
  env: Env,
): PickerCommand {
  switch (picker.tool) {
    case 'powershell':
      return {
        command: picker.path,
        args: [
          '-NoProfile',
          '-NonInteractive',
          '-STA',
          '-ExecutionPolicy',
          'Bypass',
          '-EncodedCommand',
          encodePowerShell(WINDOWS_SCRIPT),
        ],
        env: { ...env, DFS_PICK_START: start, DFS_PICK_TITLE: title },
        cancelCodes: [1],
      }
    case 'osascript':
      return {
        command: picker.path,
        args: [
          '-e',
          `POSIX path of (choose folder with prompt ${appleString(title)} default location (POSIX file ${appleString(start)}))`,
        ],
        env,
        cancelCodes: [1],
      }
    case 'zenity':
      return {
        command: picker.path,
        args: [
          '--file-selection',
          '--directory',
          `--title=${title}`,
          `--filename=${start.endsWith('/') ? start : `${start}/`}`,
        ],
        env,
        cancelCodes: [1],
      }
    case 'kdialog':
      return { command: picker.path, args: ['--getexistingdirectory', start, '--title', title], env, cancelCodes: [1] }
  }
}

export function pickedPath(output: string, platform: NodeJS.Platform = process.platform) {
  const line = output.replace(/\r?\n$/, '')
  if (!line) return null
  if (platform === 'darwin' && line.length > 1) return line.replace(/\/$/, '')
  return line
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

export function isLoopbackHost(host: string | undefined) {
  if (!host) return false
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.replace(/:\d+$/, '')
  return LOOPBACK.has(name.toLowerCase())
}

export type NativePickResult = { ok: true; path: string | null } | { ok: false; error: string; busy?: boolean }

export class NativePicker {
  readonly #picker: { tool: PickerTool; path: string }
  readonly #env: Env
  readonly #timeoutMs: number
  #busy = false

  constructor(picker: { tool: PickerTool; path: string }, options: { env?: Env; timeoutMs?: number } = {}) {
    this.#picker = picker
    this.#env = options.env ?? process.env
    this.#timeoutMs = options.timeoutMs ?? NATIVE_PICK_TIMEOUT_MS
  }

  get busy() {
    return this.#busy
  }

  pick(start: string, title: string): Promise<NativePickResult> {
    if (this.#busy) return Promise.resolve({ ok: false, error: '', busy: true })
    this.#busy = true
    const command = pickerCommand(this.#picker, start, title, this.#env)
    return new Promise<NativePickResult>((resolve) => {
      const child = spawn(command.command, command.args, {
        env: command.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: false,
      })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-2000)
      })
      const timer = setTimeout(() => child.kill(), this.#timeoutMs)
      child.on('error', (error) => {
        clearTimeout(timer)
        resolve({ ok: false, error: error.message })
      })
      child.on('close', (code, signal) => {
        clearTimeout(timer)
        if (code === 0) return resolve({ ok: true, path: pickedPath(stdout) })
        if (signal || (code !== null && command.cancelCodes.includes(code))) return resolve({ ok: true, path: null })
        resolve({ ok: false, error: stderr.trim().split('\n').at(-1) || String(code) })
      })
    }).finally(() => {
      this.#busy = false
    })
  }
}
