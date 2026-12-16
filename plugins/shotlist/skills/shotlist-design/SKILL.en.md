---
name: shotlist-design
description: "Design shots: read first when cutting shots along the voiceover, drawing keyframes (frame drafts), writing motions that cover the seams, or changing shots, redrawing keyframes or changing motions. Always read it before drawing keyframes."
metadata:
  title: Design shots
  summary: Read when cutting shots, drawing keyframes or writing motions
---

# Design shots

## Cutting shots

- First look at the whole voiceover, the panel boundaries and the existing shots with get_shot_list, then read the panels handed to you plus one before and one after with the storyboard plugin's get_panels (visual description, materials, style). When what's handed to you isn't a panel (just a sentence or an idea), first add a panel from it in the storyboard (voiceover in the original words) and note that you did
- Cut shots following the visual description (where the main style's "Design shots" says how to cut or how long a shot runs, use it by its tier): one subject per shot; things appearing one after another in the visual description, a push-in, a change of scene are each a shot. When the picture runs from the second half of one panel into the start of the next, cut one shot spanning both panels instead of cutting hard at the panel boundary
- List consecutive line IDs in script order in lines. Cover all speech, including across panels. At a sentence boundary move the ID to the new shot. Only adjacent shots may share a line. Each continuation repeats the previous last ID first and sets startText to unique opening words copied from inside that line. Move forward at every cut. If unmatched reread the script, and if ambiguous include more words. Never guess, store timestamps, split lines or change takes for a cut
- For silence set lines to [] and give seconds. Follow the previous last panel or the next first panel for opening shots. Set panelId for visual-only panels or overrides. Use update_shot with also to reassign related shots together (shot and version each). Null clears startText or panelId. Check uncoveredLines, emptyPanels, lineProblemShots and noSecondsShots with get_shot_list and review with get_shots by panel. Stay in scope
- Draw one keyframe per shot ("Layout"); the subject, position and colour of neighbouring shots must flow, and the same thing carried across shots uses the same data-name in both keyframes
- Name a block after the thing it shows in the picture (e.g. "insight report base card"), without numbers or positions; the same name means the same thing carried on
- When some lines are in no shot (uncoveredLines), put them in a shot; when a shot shows lineProblem (the storyboard's voiceover changed or a panel was split), match it to the current voiceover again and update the keyframe to match
- When the user picks one or a few shots or motions and says how to change them, change only those

## Style

- Read "Design shots" (design) as in "Main style and hard rules" and apply its tiers and priority: layouts or elements asked for by the panel's visual description (e.g. big type, cards laid out, a title board) outrank style prefer — draw what it asks and note it in one sentence
- Apply the style layers from the storyboard plugin's get_panels highest first and by tier within a layer; when a layer carries seeExamples, read look with get_usage and view examples with view_example as reference
- Must ask the user first if a layer cannot be fetched; follow the user when they explicitly make an exception in chat

## Layout

A keyframe shows the shot when it holds still, with real text and real materials (materials that don't exist yet use a material: placeholder). Don't invent material IDs: use material:<id> only for materials attached in the storyboard. When the size is taller than wide (portrait), follow these rules where the style says nothing about layout; the area covered by platform UI in rule 1 is a hard rule and applies even if the style says otherwise. Values are for 1080×1920; scale other sizes by width.

1. The content area is x 40–1040, y 200–1500. The top 200 and bottom 420 are covered by TikTok's top bar, caption and buttons, and right of x 930 is the column of like and comment buttons: put only backgrounds, textures and the parts of the subject that bleed off frame there. Text to be read (labels, numbers, key lines) goes within x 60–930, y 200–1500
2. Captions are placeholders only: write an empty element with data-caption in the keyframe, within y 1300–1500, x 60–930; don't draw the voiceover text
3. One subject per frame: the thing the shot's voiceover talks about (a screenshot, a result, a person, a number). At most two supporting elements, attached to the subject (overlapping a corner, hugging an edge, stacked on top), never taking a block of their own
4. Pick one layout per frame; vary layouts across the video, and don't use the same layout for more than 3 shots in a row unless the visual description asks for it:
   - Single subject: subject centred, 85%–100% of the content area's width
   - Subject plus zoom: subject as in single subject; a detail magnified 2–3× as a second block, overlapping the subject off to one side and covering 20%–40% of it, may bleed off frame
   - Stack or spread: 3–7 cards offset into a stack (each rotated −12° to 12°, each showing 15%–30%, the front one largest and straightest), or spread as a grid of touching cells; the group spans over 90% of the content area's width
   - Top/bottom comparison: two blocks, each about half the content area, at most 60 apart, with a label or arrow saying which is which
   - Number or key line: one number or a line of at most about six words, font size 160–280, over 70% of the content area's width, with at most one line of small text beside it
5. Spacing:
   - The subject together with its attached supporting elements takes over 40% of the content area
   - At most 3 groups to read, the subject counting as one and captions not counting
   - Things in one group touch or overlap (at most 24 apart), different groups are at least 80 apart; don't line blocks up in an evenly spaced column
   - Text to be read is at least 44px; text to be read in one frame totals at most about ten words (captions and text inside screenshots don't count)
6. Don't draw document structure: no "small section label + big headline + column of bullet cards + paragraph" layout, no bullet lists, icon cards, flow boxes or paragraphs of text

## Motions

- Write all movement, between shots and within them, as motions (add_motions): a piece of text over a contiguous run of shots saying which thing changes, from which moment to which, how, and on which voiceover word. Several motions may span the same shots and overlap. Write three kinds by what they handle; each motion handles one kind, and they don't repeat each other:
  - Within a shot: spans that one shot and says what in it comes out on which word and how it changes (e.g. "on 'key finding' a zoom card presses out and two lines light up"). Write one only when something in the shot moves; don't pad a one- or two-second bridging shot
  - Seam: spans two adjacent shots; a seam's motion says which block passes through: which block of the previous keyframe (give its data-name) becomes which block of the next one (the same data-name), and how it changes from which moment to which. Don't write whole-page changes such as sliding the page out, clearing the screen or cutting in from the right; when the two keyframes have nothing that can pass through, change the keyframes first so they do; only when changing to full-frame live footage or a screen recording, cut hard at a pause in the voiceover and state the hard cut in the motion
  - Long motion: when one thing stays from one shot through several later shots and keeps changing, write one motion over those shots. Only say which thing is kept all the way (data-name) and how the whole stretch changes (e.g. "keeps scrolling down, pushing closer, finally tucks into the top right"), plus at most two or three turns on voiceover words. Don't say what pops up in a given shot or how a given seam joins: write those as the two kinds above, overlapping the long motion. A long motion's text has no shot IDs and no "when X joins Y". Whatever it says runs throughout is in every keyframe it spans, with the same data-name
- Every seam between two adjacent shots needs a seam motion spanning just those two shots, seams inside a long motion too: whether a seam is covered counts only motions spanning those two shots, not long motions
- After designing or changing shots (adding, deleting, moving, or changing their lines), look at openSeams and brokenMotions in the write result, cover the open seams and fix the misplaced motions
- When a motion has a reference effect (effect), read the effect with the styles plugin's get_effect before changing it, follow the skill "Reference an effect" (effect-reference), and say in your reply that you followed that effect. When the user's comment names a reference effect for changing this stretch, attach the effect to the motion with update_motion; when none is named, don't use the effect library

## Self-check

After drawing or changing keyframes, look at these shots together with look_at_keyframes, shrunk to phone feed size (about 360 wide), and check item by item; if any item fails, fix it and look again, and confirm neighbouring shots flow:

1. You can say at a glance what the focus is
2. No empty area in the content area larger than the subject
3. No text too small to read
4. No document structure, and everything to be read is in the content area
5. get_shot_list shows no openSeams or uncoveredLines, and the shots you worked on have no lineProblem
6. Neighbouring keyframes (leaving out backgrounds, textures and captions) share at least one block with the same name: seams and unrelayedSeams in get_shot_list and look_at_keyframes say whether each seam relays; fix broken ones in the keyframes first, and where they can't relay, state the hard cut in the motion covering the seam. Whatever a long motion says runs throughout can be found in every keyframe (its keptThrough in get_shot_list). A long motion's text has no shot IDs and is not a string of seams; if it is, split those sentences into seam motions and within-shot motions

## Static sample

Only in a film plan with more than 6 panels: with the main style settled (if there isn't one, ask first as in "Style"), first cut the whole video into shots (only deciding which lines each covers) and write the long motions that span several shots (as in "Motions", only the thing kept all the way and how the whole stretch changes, not the plan for each shot); then pick a representative run of consecutive shots (about 3–5, whose visual description and voiceover length are common in this video, not something special like the opening hook or the ending), draw their keyframes and check them as in "Self-check" (skip the motions not written yet). Don't write within-shot or seam motions in this step.

## Many shots

Do this when more than 6 panels are to be designed, without stopping to wait for review; with 6 or fewer, finish them yourself as above.

1. Settle the look: with a static sample, first finish it with the motion for every seam and the within-shot motions, then the self-check; without one, first cut the whole stretch handed to you into shots and write the long motions (as in "Static sample"), then pick 3–5 consecutive shots and draw keyframes, write the motion for every seam and the within-shot motions, and self-check. These shots settle how all three kinds of motion are written; the rollout follows them
2. Roll out: split the rest into groups of about 10 consecutive shots (not by panel) and send each group to a child chat with the console's delegate_task, isolation shared, leaving assistant and model empty (yours are used). Write the task in full, since the child chat can't see this chat: read the skill "Design shots" first; design only shots so-and-so (give the shot IDs), drawing keyframes and writing the motion for every seam inside the group (seams inside a long motion too) and the within-shot motions, without changing their lines or the long motions; match the sample's keyframes for spacing and layout (look at the sample's shots with look_at_keyframes); for seams inside the group, write which block passes through as in "Motions", with the same data-name in both keyframes, and at the group's first and last shots use the names the long motions and the sample settled; the shots before and after are read-only; other child chats are writing the shot list at the same time, so on a conflict read again and write again; when done, only report which shots were designed and anything uncertain
3. Wrap up: the subtasks' results come back one by one; if not all are back, end this turn and wait. Once all are back, add motions for the seams between groups, look at the shots on either side of each boundary with look_at_keyframes to see whether they flow (subject, position, colour), fix what's off yourself, then note which groups had something uncertain and which boundaries you changed
