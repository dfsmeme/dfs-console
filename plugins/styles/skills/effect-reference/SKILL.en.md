---
name: effect-reference
description: "Reference an effect: when the user, changing the video, names an effect from the effect library (the chat names the effect, or a comment says “reference effect ‘name’” with its ID), change the shots and sample following its description. Don't use it, read the effect library or recommend effects when the user hasn't named one."
metadata:
  title: Reference an effect
  summary: Read when the user names an effect to reference while changing the video
---

# Reference an effect

An effect is a piece of motion kept in the effect library: the description is the core (what it is, what makes it good, how it unfolds over time, what it originally followed and what it follows in portrait, what can be tuned), and the code and demo show how it was built on the effect library's own test bench. When the user names an effect, they want these shots changed the way it works; the first version is done freely in the style, and effects are only brought in as references when changing.

## When to use it

- Only when the user names one: the chat names the effect, or a comment says `reference effect "name"` (with the effect ID). Otherwise don't call list_effects or get_effect, don't mention the effect library, and don't recommend effects unprompted
- When a comment gives the ID, go straight to get_effect; when only a name is given, first find it by name with list_effects; if nothing matches or several look alike, list their names and first sentences and ask the user which one; don't guess
- Naming an effect only covers the shots mentioned this time; other shots stay as they were

## Reading the effect

- With get_effect, first read the full description and look at the demo frames: the description's key points (how it unfolds beat by beat over time, what moves first, how far things are offset, what it follows) are what must be kept
- Only read the code files listed in files when you need the details (they're paths on this computer; read them with your own file tools); the test bench scaffold bench/bench.js says what build receives (the stage, the paused main timeline, placeholder content, parameters, random with a fixed seed). These files are read-only references: don't change them or copy them into the project
- When the user wants to see the demo, give the demo address from get_effect to open in the editor

## Making the change

- Follow the description's key points, don't copy the demo's code and placeholder content one to one: the demo's title, body text, three cards and placeholder images are the test bench's placeholders; replace them with this shot's own voiceover, materials and visuals; the demo's 1080×1920 and duration belong to the test bench; retime it to this shot's size, start and end, and voiceover timing
- The effect leads, built with reference to this panel's stacked styles:
  - Keep the effect's key points: the structure of the animation, how it unfolds over time, how it follows the voiceover or time
  - What the key points don't cover (colours, fonts, texture, how tight the pacing is) follows this panel's stacked styles (main style, hung looks, style notes; read them the way the skills "Design shots" and "Build the sample" stack styles)
  - When the effect's signature is a colour, font or the like (the description says that's what makes it stand out), you judge whether to keep it: if kept, say why; if not, say what from the style replaced it
  - Brand styles and hard rules still can't be overridden: voiceover only taken word for word from the script, size as in the storyboard, nothing that must be seen where portrait platform UI covers it, the sample as one timeline for the whole video, shots with markers
- What changes is the project's own work (keyframes, the sample's code): change it the way shots and the sample are normally changed; don't start a separate copy
- Set the description's tunable parameters for this shot's content and duration, and say what values you used

## Different engines

The test bench is HyperFrames (one GSAP main timeline); the project's engine may not be:

- HyperFrames: put the animation on the project root composition's one GSAP main timeline, in whole-video time between these shots' markers, using the GSAP installed in the engine; randomness uses a fixed seed
- Remotion: port the description and demo to Remotion's style, computing every frame from the current frame (useCurrentFrame, interpolate, spring and the like), without GSAP playing by itself, CSS animations and transitions, requestAnimationFrame or timers; randomness uses Remotion's random(seed); convert each beat the demo times in seconds into frames (seconds × frame rate)
- For both: scrubbing previews and frame-by-frame rendering draw the same, and the same frame drawn twice is the same

## Reply

After the change, write these subsections separately in your reply (titles as below; leave out sections with nothing in them):

- Referenced effect: which effect (name) and which shots changed
- Kept from the effect: which things (e.g. "three cards stacking in one after another, each offset by 0.35 s, the previous one shrinking back")
- Changed to the style: which things (e.g. "the cards' colours and font switched to the main style's dark background and headline font", "the placeholder body text replaced by the three steps from the voiceover"); if the effect's signature was kept, say why
- Given up for brand and hard rules: what from the effect
