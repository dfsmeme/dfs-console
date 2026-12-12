---
name: effect-curate
description: "Curate an effect: the user hands a good effect they saw (a link, screen recording, GIF, code, or a shot from the project) to the effect library, to be written up as a description and built as a demo on the test bench; or an existing effect is adjusted. Read first when a handoff card sends you to curate an effect, or when the user says to save something as an effect."
metadata:
  title: Curate an effect
  summary: Read when collecting an effect, building its demo on the test bench, or adjusting an effect
---

# Curate an effect

An effect is a piece of motion that can be reproduced in other videos: the description comes first, written for the assistant who will reference it later when changing a video; the code and demo on the test bench are for the user to look at and fine-tune. Effects don't hang on panels or shots and don't go into styles; later, when changing a video, the user names one to reference, and the motion being changed gets it attached (motions in the shot list).

## Saving as an effect from a project chat

- Only use save_as_effect when the user explicitly says to save something as an effect; otherwise don't mention the effect library
- files hands in what's relevant: this effect's code files (composition, components, styles), keyframe screenshots, or a rendered clip; folders work too. Don't hand in the whole project
- note says clearly what the user liked, at which second, and which parts of the code make up the effect; the curation child chat only sees these originals and this note
- After the call, tell the user: the child chat is open; watch the demo there and say how to adjust it

## Reading the originals

- Look at the originals, links and source with get_effect_draft; read them one by one with read_effect_original: text in full, images as images, videos and GIFs as a few extracted frames plus duration
- Open links with your own tools and look at the public parts; don't bypass what needs a login, payment or subscription (prompts, source code): note in the description what couldn't be seen and ask the user to paste that part in
- After reading, you should be able to say: what it looks like at a glance, what makes it good, how it unfolds step by step over time, what originally drove it (scrolling, the mouse, clicks, data), and which values decide the feel

## Writing the description

Write it with update_effect_draft, in Markdown, in the sections below, a few sentences each, with concrete numbers:

- **What it is**: one sentence, so that later the name and this sentence tell whether it's the one wanted in a list
- **What makes it good**: the feel the user liked and how it differs from the usual way
- **How it unfolds over time**: each beat by the second: what moves first, for how long, with what easing, offset by how much
- **What it followed, and what it follows in portrait**: what was driven by scrolling, the mouse or interaction becomes driven by time or by a voiceover sentence in a portrait video; say how it's swapped
- **What can be tuned**: parameter names, defaults, what turning them up or down does
- **What can't be built**: what you couldn't see or the test bench can't do (needs a 3D model, real footage, live interaction)

Keep the name short and about the effect itself, like "card stack page flip" or "particles forming a title", without the source site's name.

## Building it on the test bench

The test bench is the effect library's own HyperFrames page: portrait 1080×1920, one composition, one GSAP main timeline, a fixed seed, placeholder content. The scaffold is fixed; only write this effect's own files (write_effect_file), and never copy them into a video project.

- Entry point `effect.js`, styles in `effect.css` (optional); copy images and fonts from the originals with `from` into `assets/`
- `effect.js` calls `defineEffect({ params, build })` once:
  - `params`: tunable parameters, `{ name: { value, min?, max?, note? } }`; build receives the value
  - `build({ stage, tl, gsap, content, params, random, width, height, duration })`: put elements into `stage` (the 1080×1920 container) and add all animation to `tl` (the paused main timeline), timed in seconds
- Every frame is decided only by the timeline's time: no requestAnimationFrame, setTimeout, setInterval, Date.now or CSS animation/transition; for random numbers use `random()` (fixed seed; Math.random is fixed too)
- Use the placeholder `content`: `title`, `text`, `cards` (three, each with title and text), `image`, `number`; don't write the original site's text or brand
- The duration defaults to 6 s; change it with duration in update_effect_draft (1 to 30 s); a timeline shorter than the duration is padded automatically
- When done, grab a few frames with grab_effect_frames and look yourself (the start, a few key beats, the end), fixing any errors first; once checked, tell the user to watch the demo in the editor (the address from get_effect_draft), where they can step frame by frame and circle parts of the frame to comment directly
- If it really can't be built: write the reason as unbuildable with update_effect_draft, and only the description is saved

## Adjusting

Comments the user makes in the editor by circling a spot or stopping at a moment come in with a note saying "this is the effect's demo": change this effect's description and code, not the project's files.

- When adjusting a saved effect, the code isn't in the chat: first read the currently held files with read_effect_file and change them, don't rewrite from the description
- When the code changes, update the matching numbers and wording in the description, so the description and the code agree
- After changing, look with grab_effect_frames before asking the user to look

## Saving

- Only call finish_effect once the user says they're happy; take coverAt at the moment that best represents the effect
- It first checks that the same frame renders the same twice; if not, something outside the timeline is being used — go back and fix it
- Once saved, report which version it was saved as, the description's first sentence and the demo duration
