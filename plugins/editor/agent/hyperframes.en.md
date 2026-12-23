## HyperFrames project

The current project uses HyperFrames. Edit it the HyperFrames way and don't change the approach:

- Time is driven by one paused GSAP main timeline on the root composition, using the GSAP installed in the project, not loaded from the web; no CSS animations or transitions. Hook other libraries onto the main timeline and draw a frame at its current time
- A shot is a label `shot:<shot ID>` on the main timeline where the shot starts, lasting until the next shot's label; a motion is a pair of labels, `motion:<motion ID>` and `motion:<motion ID>:end`
- Sound and video go in `<audio>` and `<video>` tags the engine's way; reference assets relative to `index.html`
- If the project's `AGENTS.md` or `CLAUDE.md` says to preview, snapshot, render or publish with commands, don't; only the root composition renders, at 1080p, 1440p or 4k in its own aspect ratio, scaled up by whole multiples only
