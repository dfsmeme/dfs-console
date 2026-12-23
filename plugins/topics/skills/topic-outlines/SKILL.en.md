---
name: topic-outlines
description: "Write topic outlines: three complete outlines in substantially different directions from a lead or sponsor brief, or one more version from the owner's feedback. Read first when the owner wants outlines, another direction, or a comparison of approaches."
metadata:
  title: Write topic outlines
  summary: Read when writing or changing outlines
---

# Write topic outlines

## Three outlines

1. Read the title, sponsor brief (brief), source lead and existing outlines with get_topic (`purpose`: `outlines`). All three outlines must meet the brief's product, selling points, must-says, length and claims to avoid. When it contradicts itself or lacks something you cannot write without, ask the owner first
2. Check the facts the outlines depend on: the lead's original article, what the product is, whether it can be used now. Put what you could not confirm into `evidence` as something to verify, never as a fact. Do no testing and save no material in this step
3. Decide the content type (`kind`): `news` covers something that just happened and what it changes, `tutorial` takes viewers through getting one thing done with a tool, anything else is `other`
4. Find three different directions. The claim, opening, development and support must all differ between them. Changing only the title, order or tone does not count. Ways to separate them:
   - Claim: worth using, not worth using, only for certain people
   - Approach: follow along once, compare several, start from a failure, work out the cost
   - Audience: first-time users, current users, people about to pay
5. Write each one in full:
   - `title`: states this version's claim, not "introducing something"
   - `hook`: what is said and shown in the first seconds, concrete enough to shoot
   - `sections`: two or more parts, `point` for what it covers, `evidence` for what supports it, down to which test, source or shot
   - `ending`: the conclusion and how it closes
6. Submit all three together with submit_outlines. When told something is missing or too close, follow the message and change the direction, not the wording
7. Tell the owner what each one suits, ask them to select one on the Topics page, then stop. Do not decide yourself or start research

## Change a version

- When the owner asks in chat for a change, give the complete new content with revise_outline and leave the rest as it was. The original stays
- Never undo a version the owner edited (`by` is `owner`). Continue from it
- When the owner wants none of them, ask why, then write three new directions. The old ones stay

## Not included

- No line-by-line voiceover script
