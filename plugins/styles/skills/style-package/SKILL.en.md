---
name: style-package
description: "Curate a style: read first when an import or new version import is handed to you for curation (curating the video editor's originals into materials and writing the usage), when checking the usage after the materials get a new version, or when changing a style's usage or example captions."
metadata:
  title: Curate a style
  summary: Read when curating an import, or drafting, checking or changing a style's usage for the console
---

# Curate a style

A style is a whole set: the originals are the files exactly as the video editor gave them (a read-only archive); the materials are the copy curated from the originals and used in the console, written in the editor's own chapters, not aimed at the console; the usage for the console is written for the assistant, in sections following the console's stages of making a video, saying which materials to read at that step, how to do it and what to check afterwards. The usage points to the materials and draws out the key points; it doesn't rewrite them.

## Read all the materials first

- Read everything, write it up and save it within one turn; don't stop halfway through reading
- Use get_style for the name, the usage sections (`usage`: section key, name, which plugin's stage) and the materials' top-level folders; list every file with list_materials
- Read index or overview files first (file names with "index", "README", "overview" or their Chinese equivalents), in the order they give; where split chapters and a combined edition repeat each other, read the chapters and use the combined edition only to cross-check
- Read every chapter in full (read_material, paging long ones); look at reference images and rendered videos with read_material; for audio, look at the duration
- Read code, scripts and reference engines to know what's there and what it's for; to run them to confirm, follow the chat's permission mode and note what you ran and the result
- Take notes as you read: what each chapter covers, which things the editor explicitly marks as required, forbidden or a gate or gives a way to check, which files can be used directly (fonts, libraries, sound effects)

## Importing

The card handing over an import or new version import gives the style ID: this style is being curated, everything you write is held and unreadable elsewhere until finish_curation saves it as a version. The materials start out the same as the originals, and you decide what goes in them.

- Finish curating and call finish_curation within one turn; when a card is handed over again to continue curating, first see how far it got with get_curation and don't redo what's done
- With get_curation, look at the top-level folders of the originals and materials, every current entry of the curation log, and the usage sections; read the originals as in "Read all the materials first": list_materials and read_material with `originals: true`
- Deciding what goes in the materials is one decision per change, each with one sentence on why (`reason`: this is what the user reads in the curation log; say what it is and why it's handled this way):
  - Used as is (no change): the editor's chapters, reference images, sample videos, fonts, libraries, sound effects, reference engines that work directly
  - Removed (remove_material; a folder ending in `/` goes whole): combined editions duplicating the chapters; leftovers from self-checks and debugging (renders, frames, logs, mixes, gate records, often with paths from the editor's own machine); of several trial versions of the same thing, keep only the one in actual use (look at file names and what references it; if you can't tell, keep them all and say in the usage which to use)
  - Changed (write_material), technical fixes only: non-UTF-8 text (GB18030 and the like) is rewritten as UTF-8; machine-specific paths hard-coded in scripts (`C:\…`, `E:\…`) become commands on PATH or relative paths; references to removed files, wrong paths and placeholder file names point to files really in the materials. Only change what makes it usable in the console, never the meaning of the editor's text: their methods, values and wording stay, and no notes, paragraphs or "this chapter takes precedence" remarks are added to the materials (the tool refuses an original .md that ends up with sentences the original didn't have)
  - Added (write_material with `text`): notes the materials lack and the console needs, e.g. how to run a Windows-only self-check on Linux, or how to copy a reference engine into the project
  - Moving folders, renaming: write_material with `from` copies the original to the new path, then remove_material removes the old one
- Where chapters disagree (different colour values, durations or methods): leave the materials as they are, and say in the usage which chapter wins and why (newer, or explicitly overriding); ask the user to decide what you can't
- Keep what you're unsure about removing; the user can restore anything removed or changed to the original on the style page
- When something removed did a job that making videos still needs (e.g. a self-check script or a checking tool), write one sentence in the usage on what it did and how to do it in the console (check it yourself following some chapter, or copy it into the project and how to run it)
- When reference engines or scripts reference other folders of the package (relative paths like `../assets/`): change the references so they work when copied alone, or say in the overview which folders must be copied together keeping their relative positions
- Then write with update_draft: `usage`, each section as in "How to write each section" (naming paths in the curated materials); for each stage, following what this step does (`about`) in `sections` from get_curation, point to every chapter of the materials covering this step's methods, checks and parameters (changes and rechecks, export and pre-delivery checks count too), leaving it empty only when the materials say nothing at all about it; `examples` with captions and sections for the ones to use as in "Examples" (examples follow the materials, and examples of removed files go with them); `cover`, the image in the materials that best represents the look; `name`, changed only when the originals give a better name. The brand flag is not your call
- finish_curation saves a version: it won't finish while the overview or look is empty or any change lacks a reason
- Report what was removed, changed and added with reasons, which chapters each usage section points to, which stages were left empty as uncovered, and which lines went in must

### New version import

- get_curation also gives what was added, removed or changed between the old and new originals (`originalsChange`), what was already done as last time because the original didn't change (`carried`), and what you need to look at (`review`: files changed or removed last time that changed or disappeared in the new originals)
- Go through `review` one by one, looking at the difference between the old and new originals with get_curation, `path` and `against: previous`: where the new original still has the problem, do it as last time (and say why); where the new original already fixes it or the file is gone, don't, and put its path and why in `dropped` for finish_curation
- Look at files added or changed in the new originals by the rules above, and curate new problems the same way; where a newly changed chapter disagrees with another, write it into the usage by the rules above, not as a note in the materials
- `restored` lists files the user restored to the original last time: those unchanged in the new originals are not changed or removed again (the tool blocks it too); for those that changed in the new originals, curate from the new originals, and if you change or remove them the curation log marks "restored by the user last time" — highlight this for the user
- Then check the usage as in "Checking the usage": named files, chapters and values follow the new materials; in sections the user wrote, change only what changed in the materials, and leave adopted reinforcements as they are
- Report which changes were carried, which are no longer needed and which are new, how files the user restored were handled, and which usage sections changed

## How to write each section

- Written for the assistant doing this step: short sentences, one per line. Name materials by path (e.g. `05_storyboard_derivation.md`), and give the subsection name when a subsection is meant
- Only write what the materials say, don't make things up; where the materials disagree with themselves, say which wins (newer, or explicitly overriding)
- When the materials don't cover a stage, leave it empty rather than padding it
- Split each section into three tiers, each under its own subheading: `### Must`, `### Prefer`, `### Reference`, leaving out tiers with nothing in them. Put things in prefer by default; only what the editor explicitly marks as required, forbidden or a gate, or gives a way to check (measurable things like brightness, safe areas, volume), goes in must, each line ending with its basis in brackets (e.g. "(chapter 03 says forbidden)"); examples, sample videos, reference images and descriptions of feel always go in reference
- Overview (`overview`): what this style is and what videos it suits (two or three sentences); which materials to read first; which files can be copied into the project (fonts, libraries, sound effects, with paths, copied with copy_material); what the package's scripts and reference engines are for (read-only for learning; to run, copy them into the project first and run them under the chat's permission mode)
- Look (`look`): a passage someone could draw from: background, main and accent colours (with values), fonts and weights, texture, signature elements and how they're placed. When a single panel hangs this style as an extra, only this section is used, so leave out layout structure, animation pacing, durations and checks
- Each stage (the sections in `usage` with a plugin name, named after it):
  - Which chapters to read: paths and subsections, in order, under prefer
  - How to do it: musts copy the values from the materials (e.g. brightness, volume, gate thresholds); prefer gives the default and how far one may depart from it (e.g. "2–4 s a shot, longer when the voiceover runs long", "cards centred by default; when the visual description lays them out, follow it")
  - What to check afterwards: only what's in must: the checks, gates and self-checks in the materials that belong to this step, one item per line, with values where measurable
- Leave sections marked "no plugin declares this" untouched

## Examples

- Images, videos and audio in the materials are listed as examples automatically. Give the ones to use a one-line caption: what it is and what to learn from it; hang it on the most relevant section (reference images and rendered videos mostly go on the look or building the sample, audio on the matching stage)
- Self-check screenshots, intermediate output and the like don't need hanging; a caption saying what it is is enough
- Examples are for learning from, not for copying their content

## Checking the usage (after the materials get a new version)

The user imported a new version that replaced the materials wholesale, while the usage and example captions were still written for the old materials; they need updating against the new ones.

- `materialsChanged` in get_style gives the versions before and after the materials changed, and `staleUsage` lists sections naming files or chapters no longer in the new materials
- compare_versions with those two versions: see which material files were added, removed or changed; for changed text files, add `path` to see the line-by-line difference, paging long ones
- Read the added and changed chapters in full; when you need to know what a removed file said, read the old one with read_material and `version` (the version before the change)
- Go section by section: named paths and subsections switch to the new materials'; values and rules follow the new materials; add stages the new materials now cover and delete ones they no longer do; sections listed in `staleUsage` must be changed until they no longer name missing files or chapters
- Sections the user wrote also follow the new materials, changing only what changed in the materials and leaving other wording alone
- Examples: examples from the materials switched files along with the materials; check captions against the new files; ones no longer there are already gone
- Save as in "Saving"; report what changed in each section and which chapter of the new materials it's based on (write "no change needed" for unchanged sections)
- Adopted reinforcements (list_style_proposals with `status: adopted`) are rules the user decided: list them before you start writing, and leave those lines and the captions of the examples and counter-examples they added exactly as they are, not changing a word, even if the new materials already say it or conflict; after saving, check them one by one as in "When the materials get a new version" in the skill "Reinforce a style" (style-reinforce), proposing to remove or change them

## Saving

- Save once with update_style: `usage` with each section's full text, `examples` with captions and sections, and the `version` from get_style; if the library already has a newer one, get it again and redo the change rather than overwriting what the user just changed
- Leave sections the user wrote alone unless asked to change them; if changed, note what changed
- After saving, report which chapters each section points to and which stages were left empty as uncovered
