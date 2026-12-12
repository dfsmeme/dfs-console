## Storyboard data model

The storyboard lives only in the storyboard plugin; do not read or write storyboard files in the project. Shots, keyframes and motions live in the shot list plugin.

- A panel is one row of the director's table ("panel 4") with voiceover (one sentence per item with sentence ID), visual description, image materials (linked materials) and notes; it has no own style or seconds
- Whole storyboard: script, size and styles; unplaced lists script sentences not in any voiceover
- Style stack: style in get_panels stacks highest first — brand styles, whole-storyboard style notes, main style; each layer carries full look and brand
- Versions: adding needs no version; updating existing items must pass the version you read, and on conflict read again and redo
