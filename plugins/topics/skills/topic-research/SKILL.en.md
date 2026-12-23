---
name: topic-research
description: "Research and testing: find sources for the selected outline, read authorized notes, perform real operations with a screen recording, and handle what the owner supplies. Read first when the owner wants research or a test, supplies material, or a video lacks support."
metadata:
  title: Research and testing
  summary: Read when researching, testing or handling supplements
---

# Research and testing

Start with get_topic (`purpose`: `research`) for the selected outline (`outline`) and existing material. When nothing is selected, stop and ask the owner to select one. The `evidence` of each part is what has to be gathered. Work through it and do not gather what is already there.

## Supplements first

Items in `materials` whose `state` is `pending` came from the owner. Handle each one:

1. Actually read it: open the link and read the original, look at images and videos with the asset tools, never guess from the name
2. Find what helps this outline: product facts, selling points, limits, usable footage
3. Record the outcome with handle_supplement. When useful, set `used` to true, put the extracted content in `text` and the part it serves in `note`. When it does not help, cannot be opened or conflicts with the outline, set false and give the reason in `note`
4. Tell the owner when a supplement changes what the outline assumes. Do not change the outline yourself

## News: find sources

- Search actively instead of waiting for the owner. Go to primary sources first: official announcements, documentation, pricing pages, repositories, papers. Use secondary coverage only to find leads
- Check numbers, dates, prices and who said what against the original. Find two independent sources for important conclusions
- Put the date found, version and region in `scope`. When sources disagree, state both sides instead of picking the nicer one
- When the owner's own experience is needed, use search_notes with words from the outline and read only the relevant notes (read_note), never the whole vault. When it says nothing is authorized, carry on and tell the owner it can be authorized on the Topics page. Never read those files any other way
- Save each piece once with save_material: conclusion and basis in `text`, origin in `source` and `url`, the part it supports in `note`

## Tutorials: real operations

- Use open_test for anything that works in a web page. Verify one thing per test, with a `goal` that can be judged as met or not
- Look at the latest screenshot before each act_in_test to decide coordinates. Say what the step does in `why`, since the owner will follow it. Use `wait` when waiting for a result
- Prepare demo content that is easy to understand and contains no real personal information
- Stop when it needs a sign-in, a payment, a password, or would publish or message someone. Tell the owner what is missing and do not work around it. Never solve a captcha
- End with finish_test and write what was actually seen at each step in `results`. Save failures too, with `passed` false and where it got stuck
- For desktop software, open an installed app in a separate desktop with the `app` argument of open_test. Operating, recording and saving work as for web pages. It runs as a brand-new user without sign-ins or the owner's settings, so put sample files in the project first and list them in `files`
- When it says it is unsupported, lacks a program or the app is not installed, or the app needs a sign-in, a graphics card or lives in the owner's home folder, ask the owner to supply a recording and list the steps to record. Never substitute a web page, operate the owner's desktop another way or call it tested
- When finish_test says the recording is in the library but the material was not saved, save it as told and do not record again
- Conclude only what this test proved, and put version, platform and date in `scope`

## When finished

Go through the outline part by part: what supports it, what is missing and how to get it. When a test contradicts the outline, say so and let the owner decide whether to change it
