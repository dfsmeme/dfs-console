---
name: storyboard-design
description: "Design shots: read first when splitting panels into shots, drawing keyframes, writing motion and transitions, or changing shots and redrawing keyframes. Always read it before drawing keyframes."
metadata:
  title: Design shots
  summary: Read when drawing keyframes or splitting into shots
---

# Design shots

## Splitting into shots

- First read the panels handed to you plus one before and one after with get_panels, and read the voiceover as a whole. When what's handed to you isn't a panel (just a sentence or an idea), first add a panel from it (voiceover in the original words) and note that you did
- Split each panel into shots following its visual description (where the main style's "Design shots" says how to split or how long a shot runs, use it by its tier): one subject per shot; things appearing one after another in the visual description, a push-in, a change of scene are each a shot
- Each shot says which sentences it covers (lines): every voiceover sentence of the panel must land in a shot, and each sentence in only one shot
- Draw one keyframe per shot ("Layout"), write how it moves (motion) and how it joins the next shot (transition: which kind of transition, which part stays on screen and changes over, at which voiceover word, e.g. "the card stays and scales up to fill the frame, on 'but'")
- The subject, position and colour of neighbouring shots must flow; the same thing carried across shots uses the same data-name in both keyframes
- When design needs update (designChanges), follow it: redraw the keyframes of shots needing an update (write the html back unchanged if nothing needs to change), put sentences not yet in a shot into one, and draw shots not drawn yet
- When the user picks one or a few shots and says how to change them, change only those

## Style

- Read "Design shots" (design) as in "Main style and hard rules" and apply its tiers and priority: layouts or elements asked for by this panel's visual description (e.g. big type, cards laid out, a title board) outrank style prefer — draw what it asks and note it in one sentence
- Apply `style` layers from `get_panels` highest first and by tier within a layer (structure in "Storyboard data model"); when a layer carries `seeExamples`, read `look` with `get_usage` and view examples with `view_example` as reference
- Must ask the user first if a layer cannot be fetched; follow the user when they explicitly make an exception in chat

## Layout

A keyframe shows the shot when it holds still, with real text and real materials (materials that don't exist yet use a material: placeholder). When the size is taller than wide (portrait), follow these rules where the style says nothing about layout; the area covered by platform UI in rule 1 is a hard rule and applies even if the style says otherwise. Values are for 1080×1920; scale other sizes by width.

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

## Self-check

After drawing or changing keyframes, look at these panels together with look_at_keyframes, shrunk to phone feed size (about 360 wide), and check item by item; if any item fails, fix it and look again, and confirm neighbouring shots flow:

1. You can say at a glance what the focus is
2. No empty area in the content area larger than the subject
3. No text too small to read
4. No document structure, and everything to be read is in the content area

## When many panels come at once

Do this when more than 6 panels are handed to you; with 6 or fewer, finish them yourself as above.

1. Sample panel: with the main style settled (if there isn't one, ask first as in "Style"), pick one representative panel to do first: one whose visual description and voiceover length are common in this batch, not something special like the opening hook or the ending. Finish splitting it into shots, drawing keyframes and the self-check, then stop and report the link to the sample, why you picked it and how many groups you plan for the rest, asking the user to look and say to continue. Only go on when the user says to continue; if it needs changes, fix the sample first, then roll out
2. Roll out: split the rest into groups of 4 consecutive panels and send each group to a child chat with the console's delegate_task, isolation shared, leaving assistant and model empty (yours are used). Write the task in full, since the child chat can't see this chat: read the skill "Design shots" first; design only panels so-and-so (give the panel IDs); match the sample's keyframes for spacing and layout (look at the sample's shots with look_at_keyframes); the panels before and after are read-only; other child chats are writing the storyboard at the same time, so on a conflict read again and write again; when done, only report which shots were designed and anything uncertain
3. Wrap up: the subtasks' results come back one by one; if not all are back, end this turn and wait. Once all are back, look at the shots on either side of each boundary between groups with look_at_keyframes to see whether they flow (subject, position, colour, transition), fix what's off yourself, then note which groups had something uncertain and which boundaries you changed
