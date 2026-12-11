---
name: style-reinforce
description: "Reinforce a style: when feedback the user keeps giving while making videos applies to the style in general, turn it into style proposals for the user to adopt in the chat; run a retrospective on an engine; check adopted reinforcements after the materials get a new version. Read first when the user's feedback repeats, a retrospective is asked for, or the usage is being checked."
metadata:
  title: Reinforce a style
  summary: Read when proposing style changes from the user's feedback or running a retrospective
---

# Reinforce a style

Some of the feedback the user gives while making videos only holds for that video; some is a pitfall of the style that the next video will hit again. Turn the latter into style proposals (propose_style_changes): a card appears in the chat, and the user adopts it, adopts it with edits or declines; adopting records a new version of the style, and projects using it follow the new version from then on.

## When to propose

- The user has said the same thing twice or more (in different words counts too), or said "always like this from now on" or "every video needs it", or the same kind of change was undone as a whole round twice or more, or the same item checked against the usage failed on several panels or shots
- First tell whether it applies to the style in general:
  - Holds only for this video (this video's script, materials, the content of some shot; the user said "this one" or "here"): write it into this engine's whole-storyboard style notes with the storyboard plugin's update_storyboard (`style.notes`), or for one panel only into that panel's style notes with update_panel; don't propose it
  - Holds for every video using this style (colours, type, pacing, layout, transitions, thresholds to check): propose it
  - When unsure, ask the user one question and hold off proposing
- Before proposing, look at this style with list_style_proposals: don't propose again what the user declined, even reworded; don't repeat what's already waiting to be adopted; don't propose what the usage already says
- Propose what should be proposed directly, without asking the user whether to: on the card the user adopts or declines it themselves; changes to the video this round go ahead as usual
- Propose what you noticed in one round together as one batch, not a card after every comment
- Only change it directly with update_style when the user explicitly says "write it into the style" in the chat, noting which section and text changed; otherwise only propose — "always like this from now on" is a proposal too, not a direct change

## How to write it

- Before proposing, read the style's whole usage with get_usage: if a section already has a line about the same thing (say with another value), change that line with `find` instead of adding one in another section; otherwise the assistant doing that step still reads the old one
- One proposal says one thing and hangs on the section used for the step it applies to (`usage` in get_style lists the sections; e.g. caption font size hangs on "Design shots"); only what holds for every stage goes in the overview (`overview`), and what's about the look goes in `look`
- A rule (`rule`) says how to do it; a check item (`check`) says what to check afterwards, with values where it can be measured. Follow the section's existing style: one short sentence per line, list items starting with `- `
- Give rules and check items a tier (`tier`): what the user called a must or a never, check items and brand pieces are `must`; practices and defaults the user approved are `prefer`; feel and what to learn from are `reference`. When unsure use `prefer`; the user can change it when adopting
- Changing existing text: `find` copies the passage exactly as get_usage gives it, `text` is the replacement; to remove a passage, `text` is an empty string; to insert after a sentence, `find` is that sentence and `text` is that sentence plus the new line; to only add at the end of the section, leave out `find`
- When it disagrees with a chapter of the materials, write `conflict` (which chapter, what the materials say); the adopted text automatically gets "differs from that chapter in the materials; this takes precedence", so don't write it in `text`
- An example (`example`) is a keyframe the user approved or a frame from a rendered video; a counter-example (`counter`) is a keyframe or frame the user rejected, with a caption saying "Don't do this:" and why. Point to the image with `example`: `shot` is a shot ID in the storyboard (add `version` when it was an older version of that shot that was rejected), `file` is an image or video in the project (add `at`, in seconds, for a video)
- Changing or removing an existing example or counter-example: `find` is the example ID (`examples` in get_style; adopted example proposals carry `exampleId` in list_style_proposals), `text` is the new caption or an empty string to remove it, with no `example`; examples from the materials can only have their caption changed
- `reason`, one or two sentences: why it applies to the style in general (how many times it was said, on which panels)
- `sources`, at least one per item, which the user can open:
  - `message`: which message from the user, `label` quoting it, `link` to that chat `/t/<chat ID>` (not needed when it's the current chat)
  - `feedback`: a comment on the storyboard or a keyframe, `label` giving the panel, shot and comment, `link` copied from the address the storyboard tools return
  - `undo`: which round was undone as a whole, `label` giving the note written when undoing, `link` to that chat (as above)
  - `check`: which item failed against the usage (the editor's check_video), `label` saying which panels failed and the measured values
  - `render`: which rendered version
- Only the usage and examples change, never the materials; the console's own skills and general rules aren't governed by styles; to change those, only suggest it in your reply

## Retrospective

When the user clicks "Retrospective" in the render history or the storyboard's "⋯" menu, a card comes asking you to run a retrospective on this engine.

- Read this engine's chats: thread_list lists them, thread_read reads them with `items`; `[Undo]` before a user message is the note written when that round was undone, `[From the view]` is feedback handed over by a view such as the storyboard
- Read the comments and history on the storyboard (the storyboard's get_panels and history) and the results checked against the usage (the editor's check_video)
- Read the usage of the styles this engine uses (the storyboard's main style and brand styles) and list_style_proposals
- Pick what should be proposed following "When to propose" and "How to write it", one batch per style
- Report how many items were proposed, and what you noticed but didn't propose with reasons (only for this video and where it was written, already in the usage, previously declined by the user)

## When the materials get a new version

After checking the usage as in "Checking the usage" in the skill "Curate a style" (style-package), look at the adopted reinforcements with list_style_proposals and `status: adopted`, and compare each with the new materials:

- The new materials already have the same rule: propose removing this reinforcement (`find` is the reinforcement's current text in the usage, from get_usage; for examples and counter-examples, the `exampleId`; empty `text`), with `reason` saying which chapter of the new materials already has it
- It conflicts with the new materials: propose a change (follow the new materials, or keep the reinforcement and write `conflict`), with `reason` saying where the conflict is; examples and counter-examples are removed following the new materials, or kept with a changed caption and `conflict`
- Each is its own proposal, one batch per style; report how many reinforcements were checked and which need no change
