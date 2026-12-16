---
name: shotlist-animatic
description: "Build the sample: read first when turning the shot list's shots and motions into one continuous animation of the whole video in the project's engine, continuing it, or changing the sample's animation, timing or joins."
metadata:
  title: Build the sample
  summary: Read when writing the sample animation
---

# Build the sample

The whole video is written as one continuous animation in the project's engine, and from then on this engine is changed step by step into the finished video. The project's engine is read from .dfs/project.json; when engine in get_shot_list says there's no engine, first ask the user to choose the project folder in the timeline.

## Style

- Read "Build the sample" (animatic) as in "Main style and hard rules"
- Copy the fonts, libraries and sound effects the style asks for into the engine with copy_material; don't load them from the web

## Where to start and stop

- First read the project's engine (engine), the shots' order and lines, and the motions with get_shot_list, then get the keyframes with get_shots; read the materials and the voiceover takes with the storyboard plugin's get_panels
- Work forward in order: first find the shot markers already in the engine, start from the shot after the last one with a marker and go as far as the user says ("continue up to panel 6" means up to the last shot returned by get_shots for panel 6, including silent shots), or to the end if they didn't say. Don't skip around or build only some shots in the middle: when the user points at a later one, first fill in the unbuilt ones before it and note that you did
- Changing shots or motions already built: change their part on the existing timeline, moving the joins and the later timing along with it; don't start a new copy or rewrite the whole video
- When some lines are in no shot (uncoveredLines), first add shots covering them with add_shots (no keyframe), then build them from the visual description; build shots without keyframes from the panel's visual description and note which have no keyframes

## How to write it

- Engine: as engine in get_shot_list says. In HyperFrames, time is driven by the root composition's GSAP main timeline, using the GSAP installed in the engine (the project's AGENTS.md gives the path), not loaded from the web; no CSS animations or transitions. Remotion uses its own frame-based style (interpolate, spring and the like), no CSS animations or transitions
- Other libraries (three.js and the like that the style asks for): copy them into the project's engine, and draw every frame from the main timeline's time (in HyperFrames, hook onto the GSAP main timeline and draw a frame at its current time; in Remotion, draw from the current frame); don't run your own loops (requestAnimationFrame, timers, a library's own clock), so scrubbing previews and frame-by-frame rendering stay exact
- Size: as size in get_shot_list (default 1080×1920 portrait); if the composition in the project's engine isn't that size, change it first
- One timeline: in HyperFrames, one GSAP main timeline on the root composition; in Remotion, one composition. Everything's entrances, changes and exits are placed on this timeline in whole-video time; don't split sub-compositions or wrapping sequences per shot, and nothing lives inside a shot
- Shot markers: shots are only markers on the timeline, named shot: plus the shot ID (e.g. shot:s12). In HyperFrames, a label on the main timeline at the moment the shot starts, lasting until the next shot's label, the last one until the end; in Remotion, a Sequence that only takes time and holds nothing, named with the marker name, its start and end being the shot's. Markers only carry the shot ID and timing, no visual content; in shot order, end to end, no overlaps, no gaps. The editor's ruler, "View in editor" and commenting at a moment all find shots by marker
- Motion markers: each motion marks the moment it starts and ends. In HyperFrames, a label on the main timeline at its start named motion: plus the motion ID (e.g. motion:m3), and one at its end named motion: plus the motion ID plus :end; in Remotion, a Sequence that only takes time and holds nothing, named motion: plus the motion ID, which may overlap others. The editor's motions row is drawn from these markers
- When the voiceover has takes (a line in script from get_shot_list carries take: asset ID, start and end): the voiceover is these takes joined end to end in sentence order; add the recording to the project's engine with add_asset and place each part the engine's way, once per sentence. Adjacent shots sharing a line change visuals at startText without splitting the recording. Treat estimated or ~ as design estimates. Resolve unmatched starts and realign after replacing a take. For mid-line cuts and visuals triggered by speech use the word starts from the assets plugin's transcribe_asset (words: the time in the recording minus this part's start, plus where this sentence starts in the video). When only some sentences have takes, estimate the others by length as below, and note which sentences still have no take
- Timing: without takes, where the style gives a shot length, follow it, but let the voiceover finish if it runs longer; otherwise estimate from the voiceover's length at about 4–5 characters per second (each Chinese character counts as one, each English word or number as two; that's how voiceSeconds per shot in get_shot_list is estimated); a shot without voiceover uses its seconds, or 1–2 s if it has none. Once the user has recorded the voiceover, first give every sentence its take as in "Starting from a recording" in the storyboard plugin's skill "Split into panels", then retime by the takes
- Captions: place a placeholder bar reading "caption" at the position and size of data-caption in the keyframe
- Hold points: at the moment each shot's voiceover finishes, the picture matches its keyframe (position, size, text, images); a data-name in the keyframe is the name of that thing in the code

## How things move

Follow the motions' text: each motion runs from the first shot it spans to the last, doing what it says to that thing, at those moments, in that way; for one with a reference effect (effect), read it first with the styles plugin's get_effect and follow the skill "Reference an effect" (effect-reference). Where the main style's usage says how things move and join, use it by its tier (e.g. its transition verbs and duration bands: follow the musts; follow prefer by default, and the motion's text or the panel's visual description when they ask for something else); where none says, follow these:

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
- Markers: every shot built has one marker, its name matching the shot ID, end to end in order; every motion in this stretch has start and end markers matching the shots it spans

If any item is off, fix it and grab again; once all pass, report which shot you built up to.
