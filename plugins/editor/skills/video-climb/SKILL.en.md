---
name: video-climb
description: "Sample hill climb: read before creating the setup card when the user wants a hill climb on the sample (they say “hill climb” or clicked “Hill climb” in the editor: several rounds of improving and reviewing, then pick one round to merge back); the side improving the sample in a hill climb also reads it before starting."
metadata:
  title: Sample hill climb
  summary: Read when running a hill climb on the sample or improving the sample inside one
---

# Sample hill climb

## Creating the setup card

Use the console's hill_climb_prepare with target video:
- Dimensions: ui (UI: text hierarchy, layout, brightness, platform overlay zones), motion (motion: transitions, pacing, frozen frames and flashes), alignment (material alignment: cuts against pauses, screen recording parts matching what's said); pick as the user says, several are fine
- Scope: panel or shot IDs (in the storyboard's get_storyboard and the shot list's get_shot_list); leave out when the user says the whole video
- Each criterion (criteria) is one sentence that can be judged right or wrong, tagged with source and dimension:
  - style: read the main style's "Build the sample" (animatic) and "Edit in the editor" (edit) with the styles plugin's get_usage (the overview comes along), pick out the red lines and checks related to the chosen dimensions, copying numbers as they are; skip this kind when there's no main style
  - rule: the hard rules from "Main style and hard rules", only the ones related to the chosen dimensions
  - owner: what the user asked for this time, written into request without splitting it up
- Once created, don't wait or poll; reply with one sentence saying the card is in place; after the user picks a round, merge it back as the console's message says

## Improving inside a hill climb

- Grab frames with the editor's grab_frames, which grabs this worktree's copy; the measured checks tool looks at the main folder, not this worktree
- Each round only fixes the severe and moderate issues the previous round's review wrote, plus the user's comments; leave suggestion-level ones alone
