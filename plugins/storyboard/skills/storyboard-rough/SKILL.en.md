---
name: storyboard-rough
description: "Split into panels: read first when splitting a video into panels from the script, or when adding to or changing panels (voiceover, visual description, image materials, notes)."
metadata:
  title: Split into panels
  summary: Read when splitting the script into panels
---

# Split into panels

Panels are about getting the logic straight and staying easy to change.

## Style

- Read "Split into panels" (rough) as in "Main style and hard rules": split the way it says; where it says nothing, follow "What each panel holds"
- When the user changes the main style after the split, don't split again automatically: look over the existing panels with the new style and note which panels may need splitting again and why

## Starting from a recording

When the user recorded the voiceover first and wants you to take the script from the recording:

- First transcribe the recording with the assets plugin's transcribe_asset (find the asset ID with find_assets); when it returns progress, call again with the same parameters to keep waiting; with many sentences, page to the end with the from given at the top
- Write the script as the recording says it (script in update_storyboard): only fix misrecognized words, directly when the context makes them clear (homophones, proper nouns, how tool names are written), and keep the uncertain ones as they are; don't polish, drop sentences or reorder
- Sentences said again, flubbed or left half-finished: pick the take to keep (usually the last one said completely without flubs), and leave the others out of the script and the voiceover (several takes count as one sentence, not as dropped sentences); don't stop over them
- When there are retakes, flubs, half sentences or long dead pauses, cut before splitting: give the pieces to keep, in the order of the video, to the assets plugin's cut_voiceover, which joins them into a new recording. To cut down to a word, see each word's start with words in transcribe_asset, and leave 0.05–0.1 s around each sentence. When the recording is already clean, is the finished audio, or the user says not to cut, use it as is
- Once the script is written, go on to split it; don't wait for the user to check the script first
- Give every voiceover sentence its take: after a cut, the new recording's asset ID with the new start and end returned by cut_voiceover, never the times in the original; without a cut, the start and end in the original, avoiding flubs and retakes. One sentence matches one part only; a sentence with its middle cut out is split in two there. To find the place in the original later, see cutFrom in get_asset for the new recording
- Don't link the recording as an image material; image materials are visuals only
- Note that the script is machine-transcribed, listing which words you changed and which you're unsure of; where you couldn't decide which take to use (several complete, differing only in tone), state which sentences, which take you picked and where the other is, and ask the user to check

## Without a recording

Use the script already in the storyboard. When there is none either, see whether the project's screen recordings, screenshots and the materials that came with the topic can carry the visuals; split what can be done and state what is missing. Unless the user asks, don't write a voiceover yourself and don't stop to ask for a recording. When get_storyboard carries topic, check the brief and outline for anything left out and say so in your reply; don't change the voiceover to match it

## What each panel holds

- Each panel only holds voiceover, visual description, image materials and notes; shots live in the shot list and are cut during design
  - Voiceover: one or more sentences taken word for word from the script, not rewritten, skipped or repeated. When starting from a recording, each sentence carries its take (see above); when changing the voiceover's words, the take stays if only punctuation or a few typos changed and is removed for bigger changes (removed in the result says so); write it again from the recording
  - Visual description: what is on screen in this part and what appears at which word, e.g. the presenter on camera, which step of the screen recording to cut to, labels for a few tools popping up
  - Image materials: which image or which part of a screen recording goes with it; link the ones the project or the asset library has; for images, videos and audio that are only in the project, first save them with the assets plugin's save_to_library, then link the returned asset ID; for ones that don't exist yet, say what to shoot or record
  - Notes: pacing, things to watch
- After splitting or changing, every sentence of the script must land in some panel's voiceover (the result's and get_storyboard's unplaced lists the ones that haven't); fill in any missing ones first. Without a script, write what the user says, using the user's own words for the voiceover

## A part of an image material

When an image material is a long screen recording or footage in the asset library, write the part this panel uses, with start and end pinned down as in "Finding assets" in "Video workflow and guide index"; several parts of one asset are several image materials. When unsure, write the most likely part, and doubt says why and lists the candidates (e.g. "the action is at both 3:59 and 12:10, 3:59 is more complete"); once pinned down, clear doubt. When the user says the start or end should move earlier, later or to another part, still look first, then change it; fix any segmentProblem you read.

## Making missing visuals

Look first: only when nothing suitable is in the asset library, the project or the topic's materials, write make on the image material, with what saying what must appear and for how long:

- code: things that can be drawn accurately, such as data, flows, comparisons, interface callouts and text emphasis, as code animation. Check numbers and interfaces against the materials; never make them up
- footage: things viewers must believe, such as real operation, product interfaces and results, as screen recordings, filmed or collected footage; say which step to record and up to which result. Never pass animation or generated visuals off as a real test
- model: moods, metaphors and filler shots that can't be filmed and state no facts, with request_visual on the video platform the user chose (the prompt covers content, camera move and light; no longer than needed). When it answers that no platform or key is set, write the prompt and duration and note that the user can set one in settings, or generate it and save it to the asset library

On-camera footage of the user (A-roll) is filmed by the user by default. When the user wants it generated from a photo and a recording, use request_visual with aroll, giving the photo, recording and purpose; first cut the recording down to the sentences said on camera.

request_visual only makes a request: you must stop until the user confirms on the storyboard. After that the console submits it, saves the result to the asset library and links it back; never upload the photo or recording any other way. A "yes" in chat or an earlier confirmation doesn't count. Changing the photo, recording or platform, or generating once more, needs a new request. See results with get_visuals and report state and problem as they are; while cancel is asked or accepted, don't say it was canceled. On-camera footage carries its own voice: when editing, keep only one of it and the recording audible.

## Changing panels

When the user comments on the storyboard, change only what they mention; for comments on the whole storyboard, read all of it first, then pick the panels to change; voiceover is only taken from the script, and don't rewrite its words unless the user says so; split, merge, move and delete with the storyboard tools. Shots, keyframes and motions live in the shot list; change them following the skill "Design shots" (shotlist-design).
