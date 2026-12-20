import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { RESTORE_WINDOW_FLAG } from '../src/launch.ts'
import { APP_ID } from './stage-plan.ts'

function runAppKit(script: string, ...args: string[]) {
  execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...args], {
    timeout: 30_000,
    stdio: 'inherit',
  })
}

const windowRequest = `
function run(args) {
  ObjC.import('AppKit')
  const target = $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(args[1]))
  if (!ObjC.unwrap(target) || ObjC.unwrap(target.bundleIdentifier) !== args[2] ||
      ObjC.unwrap(target.bundleURL.path) !== args[0])
    throw Error('无法确认窗口锁属于这份应用，没有请求退出')
  if (!target.finishedLaunching) throw Error('窗口尚未启动完成，请稍后再装')
  if (args[3] === 'quit' && !target.terminate) throw Error('未能请求窗口正常退出')
}`

export function requestMacWindow(app: string, pid: number, action: 'check' | 'quit') {
  runAppKit(windowRequest, app, String(pid), APP_ID, action)
}

const restore = `
function run(args) {
  ObjC.import('AppKit')
  const config = $.NSWorkspaceOpenConfiguration.configuration
  config.activates = false
  config.addsToRecentItems = false
  config.promptsUserIfNeeded = false
  config.allowsRunningApplicationSubstitution = false
  config.arguments = $([args[1]])
  let result
  $.NSWorkspace.sharedWorkspace.openApplicationAtURLConfigurationCompletionHandler(
    $.NSURL.fileURLWithPath(args[0]), config, (app, error) => { result = { app, error } })
  while (!result) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05))
  if (!ObjC.unwrap(result.app)) throw Error(ObjC.unwrap(result.error.localizedDescription))
}`

export function restoreMacWindow(app: string) {
  runAppKit(restore, app, RESTORE_WINDOW_FLAG)
}

const exchange = `
function run(paths) {
  ObjC.bindFunction('renamex_np', ['int', ['char *', 'char *', 'unsigned int']])
  const RENAME_SWAP = 2
  if ($.renamex_np(paths[0], paths[1], RENAME_SWAP) !== 0) throw Error('无法交换应用内容')
}`

export function swapMacApp(app: string, staged: string, previous: string) {
  if (!lstatSync(app, { throwIfNoEntry: false })) return renameSync(staged, app)
  for (const dir of [app, staged]) {
    if (
      !lstatSync(dir).isDirectory() ||
      !lstatSync(join(dir, 'Contents')).isDirectory() ||
      readdirSync(dir).length !== 1
    )
      throw new Error(`应用目录结构异常，没有换版：${dir}`)
  }

  const contents = join(app, 'Contents')
  const old = lstatSync(contents, { bigint: true }).ino
  renameSync(staged, previous)
  try {
    execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', exchange, contents, join(previous, 'Contents')])
  } catch (error) {
    if (lstatSync(contents, { bigint: true }).ino === old) renameSync(previous, staged)
    throw error
  }
}
