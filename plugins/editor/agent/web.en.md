## Web project

The current project is a web page. How to build it is up to you and what the picture needs: DOM, SVG, Canvas, WebGL, shaders, frame-by-frame drawing, any library or your own code. The console only relies on this:

- `index.html` is the only entry and contains `<meta name="dfs-video" content="width=1080, height=1920, fps=30, duration=12">`; size, frame rate and length come from it
- The page sets `window.dfsVideo`:
  - `seek(seconds)`: puts the whole picture in its state at that moment; may return a Promise. Preview, frame grabs and rendering all use it, jump back and forth, and may split the work across several pages
  - `ready` (optional): a Promise for fonts, models and data being loaded
  - `media` (optional): the sound of the video, `[{ src, start, duration, from, volume }]`, in seconds; `from` is the offset into the file. Sound comes only from here, so list a `<video>`'s own sound too; make fades, ducking and synthesized sound into files with ffmpeg first. Do not list sound here again when it is in a layer
  - `marks` (optional): `{ name: seconds }`. Shots are `shot:<shot ID>`, back to back in order; motions are `motion:<motion ID>` and `motion:<motion ID>:end`
- The picture depends only on `seconds`, and drawing a moment twice gives the same result: don't rely on `requestAnimationFrame`, timers, the current time, self-playing animations or unseeded randomness. Pause CSS and Web Animations and set `currentTime` in `seek`; set a `<video>`'s `currentTime` in `seek` too, and the console waits for it to decode
- Keep libraries, fonts and assets in the project and load them by relative path; the page has no network and no `localStorage`. Use `type="module"` scripts, otherwise errors have no line numbers
- If you need a build, run it yourself and keep the output in the project: the console only opens `index.html` and never runs project commands
- Scale canvases by `devicePixelRatio`; the layout checks in `check_video` can't measure text drawn in a canvas, so check it in frame grabs
