import { SMALL_CHANGE, SMALL_CHANGE_BYTES } from './recording.ts'

export const STAGE = String.raw`
imports.gi.versions.Gst = '1.0'
imports.gi.versions.GdkPixbuf = '2.0'
const { Gio, GioUnix, GLib, Gst, GdkPixbuf } = imports.gi
Gst.init(null)
const [width, height, shotWidth, shotHeight, app, ...files] = ARGV
const RD = 'org.gnome.Mutter.RemoteDesktop'
const SC = 'org.gnome.Mutter.ScreenCast'
const PROPS = 'org.freedesktop.DBus.Properties'
const TEXT_TYPES = ['text/plain;charset=utf-8', 'text/plain', 'UTF8_STRING']
const V = (type, value) => new GLib.Variant(type, value)
const out = new Gio.DataOutputStream({ base_stream: new GioUnix.OutputStream({ fd: 1 }) })
const say = (value) => out.put_string(JSON.stringify(value) + '\n', null)
const loop = GLib.MainLoop.new(null, false)
const later = (ms) => new Promise((done) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (done(), false)))
const run = (...args) => Gio.Subprocess.new(args, Gio.SubprocessFlags.STDOUT_SILENCE)
const call = (name, path, iface, method, args) =>
  Gio.DBus.session.call_sync(name, path, iface, method, args, null, Gio.DBusCallFlags.NONE, 20000, null)
const owned = async (name) => {
  for (let time = 0; time < 200; time += 1) {
    const asked = V('(s)', [name])
    const [yes] = call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'NameHasOwner', asked).deepUnpack()
    if (yes) return
    await later(100)
  }
  throw new Error(name + ' did not start')
}

const main = async () => {
  const system = GLib.getenv('XDG_RUNTIME_DIR') + '/system'
  GLib.setenv('DBUS_SYSTEM_BUS_ADDRESS', 'unix:path=' + system, true)
  run('dbus-daemon', '--session', '--nofork', '--address=unix:path=' + system)
  run('pipewire')
  await later(200)
  run('wireplumber')
  const shell = run('gnome-shell', '--headless', '--unsafe-mode', '--wayland', '--no-x11', '--virtual-monitor', width + 'x' + height, '--wayland-display', 'dfs')
  shell.wait_async(null, () => (say({ error: 'gnome-shell exited' }), loop.quit()))
  await owned(RD)
  await owned(SC)
  await owned('org.gnome.Shell')
  const [remote] = call(RD, '/org/gnome/Mutter/RemoteDesktop', RD, 'CreateSession', null).deepUnpack()
  const [id] = call(RD, remote, PROPS, 'Get', V('(ss)', [RD + '.Session', 'SessionId'])).recursiveUnpack()
  const [cast] = call(SC, '/org/gnome/Mutter/ScreenCast', SC, 'CreateSession', V('(a{sv})', [{ 'remote-desktop-session-id': V('s', id) }])).deepUnpack()
  const [stream] = call(SC, cast, SC + '.Session', 'RecordMonitor', V('(sa{sv})', ['', { 'cursor-mode': V('u', 1) }])).deepUnpack()
  const added = new Promise((done) =>
    Gio.DBus.session.signal_subscribe(SC, SC + '.Stream', 'PipeWireStreamAdded', stream, null, 0, (_bus, _from, _path, _iface, _name, args) => done(args.deepUnpack()[0])),
  )
  const send = (method, args) => call(RD, remote, RD + '.Session', method, args)
  send('Start', null)
  const node = await added
  const pipe = Gst.parse_launch(
    'pipewiresrc path=' + node + ' do-timestamp=true ! video/x-raw,max-framerate=30/1 ! videoconvert ! jpegenc quality=92 ! appsink name=out sync=false max-buffers=30 drop=true',
  )
  const sink = pipe.get_by_name('out')
  pipe.set_state(Gst.State.PLAYING)
  let last = null
  let live = false
  let changed = 0
  let settled = 0
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, 15, () => {
    for (let sample = sink.emit('try-pull-sample', 0); sample; sample = sink.emit('try-pull-sample', 0)) {
      const buffer = sample.get_buffer()
      const [mapped, info] = buffer.map(Gst.MapFlags.READ)
      if (!mapped) continue
      last = Uint8Array.from(info.data)
      buffer.unmap(info)
      if (Math.abs(last.length - settled) > Math.max(settled * ${SMALL_CHANGE}, ${SMALL_CHANGE_BYTES})) {
        settled = last.length
        changed = GLib.get_monotonic_time()
      }
      if (live) say({ frame: GLib.base64_encode(last) })
    }
    const problem = pipe.get_bus().pop_filtered(Gst.MessageType.ERROR | Gst.MessageType.EOS)
    if (problem) say({ error: 'The screen stream ended' }), loop.quit()
    return true
  })
  const shot = () => {
    if (!last) return ''
    const loader = GdkPixbuf.PixbufLoader.new_with_type('jpeg')
    loader.write(last)
    loader.close()
    const small = loader.get_pixbuf().scale_simple(Number(shotWidth), Number(shotHeight), GdkPixbuf.InterpType.BILINEAR)
    const [, bytes] = small.save_to_bufferv('jpeg', ['quality'], ['85'])
    return GLib.base64_encode(bytes)
  }
  let clip = ''
  Gio.DBus.session.signal_subscribe(RD, RD + '.Session', 'SelectionTransfer', remote, null, 0, (_bus, _from, _path, _iface, _name, args) => {
    const [, serial] = args.deepUnpack()
    try {
      const [reply, fds] = Gio.DBus.session.call_with_unix_fd_list_sync(RD, remote, RD + '.Session', 'SelectionWrite', V('(u)', [serial]), null, 0, 5000, null, null)
      const pipeOut = new GioUnix.OutputStream({ fd: fds.steal_fds()[reply.deepUnpack()[0]], close_fd: true })
      pipeOut.write_all(new TextEncoder().encode(clip), null)
      pipeOut.close(null)
      send('SelectionWriteDone', V('(ub)', [serial, true]))
    } catch {}
  })
  const copyText = (text) => {
    const offer = V('(a{sv})', [{ 'mime-types': V('as', TEXT_TYPES) }])
    if (!clip) send('EnableClipboard', offer)
    clip = text
    send('SetSelection', offer)
  }
  GLib.setenv('WAYLAND_DISPLAY', 'dfs', true)
  const tidy = 'const area = Main.panel.statusArea; for (const each of [area.quickSettings._unsafeMode, area.quickSettings._remoteAccess, area.screenSharing, area.screenRecording]) if (each) { each.hide(); each.connect("show", () => each.hide()) }'
  call('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell', 'Eval', V('(s)', [tidy]))
  const SHIFT = 0xffe1
  for (const down of [true, false]) send('NotifyKeyboardKeysym', V('(ub)', [SHIFT, down]))
  send('NotifyPointerMotionAbsolute', V('(sdd)', [stream, Number(width) / 2, Number(height) / 2]))
  const leaving = V('(ssv)', ['org.gnome.Shell', 'OverviewActive', V('b', false)])
  for (let time = 0; time < 20; time += 1) {
    call('org.gnome.Shell', '/org/gnome/Shell', PROPS, 'Set', leaving)
    await later(150)
    if (!call('org.gnome.Shell', '/org/gnome/Shell', PROPS, 'Get', V('(ss)', ['org.gnome.Shell', 'OverviewActive'])).recursiveUnpack()[0]) break
  }
  await later(400)
  const info = GioUnix.DesktopAppInfo.new_from_filename(app)
  if (!info) throw new Error('Cannot read ' + app)
  live = true
  if (last) say({ frame: GLib.base64_encode(last) })
  if (!info.launch(files.map((file) => Gio.File.new_for_path(file)), null)) throw new Error('Cannot start ' + app)
  const windows = () => {
    const [all] = call('org.gnome.Shell.Introspect', '/org/gnome/Shell/Introspect', 'org.gnome.Shell.Introspect', 'GetWindows', null).recursiveUnpack()
    return Object.values(all).filter((each) => !each['is-hidden'])
  }
  for (let time = 0; time < 200 && !windows().some((each) => each['has-focus'] && each.width > 1); time += 1) await later(100)
  await later(1500)
  for (let time = 0; time < 80 && GLib.get_monotonic_time() - changed < 1e6; time += 1) await later(100)
  const todo = {
    title: () => windows().find((each) => each['has-focus'])?.title ?? '',
    move: (to) => send('NotifyPointerMotionAbsolute', V('(sdd)', [stream, ...to])),
    button: (down) => send('NotifyPointerButton', V('(ib)', [272, down])),
    wheel: (steps) => send('NotifyPointerAxisDiscrete', V('(ui)', [0, steps])),
    key: (key) => send('NotifyKeyboardKeysym', V('(ub)', key)),
    clip: copyText,
    shot,
  }
  const input = new Gio.DataInputStream({ base_stream: new GioUnix.InputStream({ fd: 0 }) })
  const next = () =>
    input.read_line_async(0, null, (_stream, result) => {
      const [line] = input.read_line_finish_utf8(result)
      if (line === null) return loop.quit()
      const { id: number, name, value } = JSON.parse(line)
      try {
        say({ done: number, value: todo[name](value) ?? null })
      } catch (error) {
        say({ done: number, failed: error.message })
      }
      next()
    })
  next()
  say({ ready: true })
}

main().catch((error) => (say({ error: error.message }), loop.quit()))
loop.run()
`
