---
name: storyboard-climb
description: "Storyboard hill climb: read before creating the setup card when the user wants a hill climb on a few panels or the whole storyboard (several rounds of improving and reviewing, results saved as suggestions); the side improving the storyboard in a hill climb also reads it before starting."
metadata:
  title: Storyboard hill climb
  summary: Read when running a hill climb on the storyboard or improving the storyboard inside one
---

# Storyboard hill climb

## Creating the setup card

Use the console's hill_climb_prepare with target storyboard:
- Pick dimensions as the user says, several are fine: subject (visual subject and splitting: one visual subject per panel, split what should be split, merge what should be merged), pacing (duration and pacing: how long each panel is, which parts drag and which rush), transition (transition mix: how panels join, not the same kind all the way), visual (whether visual descriptions are clear: could be drawn from), material (whether image materials are enough: whether the needed visuals have materials; missing ones say what to shoot or record)
- Scope: panel IDs (in get_storyboard); leave out when the user says the whole storyboard
- Each criterion (criteria) is one sentence that can be judged right or wrong, tagged with source and dimension:
  - style: read the main style's "Split into panels" (rough) and "Design shots" (design) with the styles plugin's get_usage (the overview comes along), pick out the red lines and checks related to the chosen dimensions, copying numbers as they are; skip this kind when there's no main style
  - rule: the hard rules from "Main style and hard rules", plus every sentence of the script landing in a panel, only the ones related to the chosen dimensions; voiceover may be split, merged and moved, but its words may not change
  - owner: what the user asked for this time, written into request without splitting it up
- Once created, don't wait or poll; reply with one sentence saying the card is in place. After it stops, the user adopts panels one by one under "Hill climb suggestions" on the storyboard; you don't merge anything back

## Improving inside a hill climb

- Don't write the storyboard (the writing tools are refused): first read what the previous round saved with get_climb_round (round 1 reads the original), and once improved, save the panels in scope as a whole, in order, as this round with save_climb_round; the same round can be saved again, and the latest counts
- Each panel: one that keeps an existing panel writes its id; split-off or new ones have no id, and from says which panels they come from; a panel to delete is left out
- Voiceover is one sentence per item, only taken word for word from the script: splitting, merging and moving are fine, changing words is not; every original sentence in scope must land in a panel. This is a hard rule, and suggestions that fail the check can't be adopted by the user
- Shots: kept ones write their old shot ID and the keyframe goes with them; lines are the original sentences of this panel's voiceover. Materials only move between these panels, existing ones by id; missing ones have no id, and what says what to shoot or record; don't pick from the asset library
- Changed panels write why: why it's changed this way, for the user, one or two sentences
- Each round only fixes the severe and moderate issues the previous round's review wrote, plus the user's comments; leave suggestion-level ones alone and copy panels without issues as they are
- After saving, look at the returned checks: failed ones are passed to the reviewer and keep the user from adopting; fix them and save again
