---
name: storyboard-animatic
description: "Build the sample: read first when turning the storyboard's shots into one continuous animation of the whole video in the project's engine, continuing it, or changing the sample's animation, timing or transitions."
metadata:
  title: Build the sample
  summary: Read when writing the sample animation
---

# Build the sample

The whole video is written as one continuous animation in the project's engine, and from then on this engine is changed step by step into the finished video. The project's engine is read from .dfs/project.json; when engine in get_storyboard says there's no engine, first ask the user to choose the engine folder in the editor.

## Style

- Read "Build the sample" (animatic) as in "Main style and hard rules"
- Copy the fonts, libraries and sound effects the style asks for into the engine with copy_material; don't load them from the web

## Where to start and stop

- First read the project's engine (engine) and how far each shot has got with get_storyboard, then get the shots' html, motion, transition, voiceSeconds and the panels' materials with get_panels
- Work forward in order: start from the first unbuilt shot and go as far as the user says ("continue up to panel 6" means up to the last shot of panel 6), or to the end if they didn't say. Don't skip around or build only some panels in the middle: when the user points at a later panel, first fill in the unbuilt ones before it and note that you did
- Shots whose visuals need an update (changes in builds says what changed in the keyframe, motion or transition): change their part on the existing timeline, moving the joins and the later timing along with it; don't start a new copy or rewrite the whole video
- For panels without shots, first add one shot covering all of the voiceover with add_shots (no keyframe), then build it from the visual description; build shots without keyframes from the visual description and note which panels have no keyframes

## How to write it

- Engine: as engine in get_storyboard says. In HyperFrames, time is driven by the root composition's GSAP main timeline, using the GSAP installed in the engine (the project's AGENTS.md gives the path), not loaded from the web; no CSS animations or transitions. Remotion uses its own frame-based style (interpolate, spring and the like), no CSS animations or transitions
- Other libraries (three.js and the like that the style asks for): copy them into the project's engine, and draw every frame from the main timeline's time (in HyperFrames, hook onto the GSAP main timeline and draw a frame at its current time; in Remotion, draw from the current frame); don't run your own loops (requestAnimationFrame, timers, a library's own clock), so scrubbing previews and frame-by-frame rendering stay exact
- Size: as size in get_storyboard (default 1080×1920 portrait); if the composition in the project's engine isn't that size, change it first
- One timeline: in HyperFrames, one GSAP main timeline on the root composition; in Remotion, one composition. Everything's entrances, changes and exits are placed on this timeline in whole-video time; don't split sub-compositions or wrapping sequences per shot, and nothing lives inside a shot
- Shot markers: shots are only markers on the timeline, named shot: plus the shot ID (e.g. shot:p4_s2). In HyperFrames, a label on the main timeline at the moment the shot starts, lasting until the next shot's label, the last one until the end; in Remotion, a Sequence that only takes time and holds nothing, named with the marker name, its start and end being the shot's. Markers only carry the shot ID and timing, no visual content; in shot order, end to end, no overlaps, no gaps. The editor's ruler, "View in editor" and commenting at a moment all find shots by marker
- When the voiceover has takes (a sentence in lines from get_panels carries take: asset ID, start and end): the voiceover is these takes joined end to end in sentence order; add the recording to the project's engine with add_asset and place each part the engine's way, without picking takes again or rechecking the transcript. Each shot starts at the take of its first sentence and ends at the take of its last, so its length is those parts added up (that's how voiceSeconds is worked out); the moments things appear on words use the word starts from the assets plugin's transcribe_asset (words: the time in the recording minus this part's start, plus where this sentence starts in the video). When only some sentences have takes, estimate the others by length as below, and note which sentences still have no take
- Timing: without takes, where the style gives a shot length, follow it, but let the voiceover finish if it runs longer; otherwise estimate from the voiceover's length at about 4–5 characters per second (each Chinese character counts as one, each English word or number as two; that's how voiceSeconds per shot in get_panels is estimated), and 1–2 s for shots without voiceover; a panel without voiceover uses its seconds. Once the user has recorded the voiceover, first give every sentence its take as in "Starting from a recording" in the skill "Split into panels", then retime by the takes
- Captions: place a placeholder bar reading "caption" at the position and size of data-caption in the keyframe
- Hold points: at the moment each shot's voiceover finishes, the picture matches its keyframe (position, size, text, images); a data-name in the keyframe is the name of that thing in the code

## Motion

Where the main style's usage says how things move and join, use it by its tier (e.g. its transition verbs and duration bands: follow the musts; follow prefer by default, and the visual description when this panel asks for something else); otherwise follow these:

1. Things stay by default: once something appears it stays on screen until it's due to leave; it doesn't vanish or restart just because the next shot begins. A block with the same data-name in neighbouring keyframes is the same thing: don't rebuild it or fade it out and back in; change it straight from where, how big, at what angle and in what colour it held in the previous shot to the next
2. At least one thing carries across every pair of shots: it stays on screen through the join and turns from how it looked in the previous shot into part of the next — scaling up to fill the frame as the next shot's background, shrinking into a corner badge, moving aside to make room, becoming a piece of the next subject. Things not in the next keyframe leave during the join (pushed off frame or shrunk away by the next subject), not all at once on the shot boundary: within 0.3 s either side of a boundary, no more than half the things on screen leave at the same time
3. One main change per beat: only one thing moves a lot at a time (moving or scaling more than 20% of its own size), the rest hold still or push in slowly by at most 5%; when several things appear in turn, they come one by one, 0.1–0.2 s apart
4. Ease in and out: no linear motion and no springs overshooting more than 5%. Entrances decelerate, exits accelerate, moves within the frame are slow at both ends. Small elements 0.3–0.5 s, big moves and scales 0.6–1.0 s, joins between shots 0.5–0.8 s
5. Follow the voiceover's words: something appears or changes only when its word is spoken (at that word's start when there's a take; otherwise work out from the length which second the word falls on, and start 0.1–0.2 s early), rather than everything being laid out at the start of the shot; hold still 0.5 s before the voiceover finishes. When nothing moves for over 2 s in a shot, give the subject a slow 2%–5% push-in
6. No slideshow-style switches: no whole-page fades, whole-page slides, fly-ins, spinning entrances, page turns or blinds, and don't scale the whole frame to change shots. Hard cuts only when switching to full-frame footage like the presenter on camera or a full-screen recording, cut on a pause in the voiceover

## Self-check

When done, grab frames with the editor's grab_frames and look yourself: the hold point of every shot built this time with shots, with seconds the moments key words are spoken and the halfway point of every join between shots, then a few frames sampled evenly from start to end (at most 16 per call), looked at in a row. Check:

- Hold points match the keyframes
- Halfway through a join, at least one thing from the previous shot is still on screen and turning into part of the next; no two semi-transparent pages on top of each other, nothing on screen vanishing all at once on a boundary
- Looked at in a row, it reads as one continuous animation, not flipping pages
- Text isn't covered and stays in the content area; caption placeholders are where the keyframes put them
- Markers: every shot built has one marker, its name matching the shot ID, end to end in order

If any item is off, fix it and grab again. Once built and checked, mark the shots as built with mark_built (picture is what you read while building).
