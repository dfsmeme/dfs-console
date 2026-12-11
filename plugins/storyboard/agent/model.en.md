## Storyboard data model

The storyboard lives only in the storyboard plugin; do not read or write storyboard files in the project.

- Two layers: a panel is one director entry ("panel 4") with voiceover (one sentence per item with sentence ID, or seconds if silent), visual description, style, image materials (linked materials) and notes; shots hang under it ("shot 2 of panel 4", written 4.2) with covered sentence IDs, keyframe HTML, motion and transition (last shot joins the next panel's first), with no own style or materials
- Whole storyboard and status: holds script, size and styles, with unplaced listing script sentences not in any voiceover; design tracks design status (rough / designed / design needs update, with designChanges); build tracks engine build status (with buildChanges when visuals need update)
- Style stack: style in get_panels stacks highest first — brand styles, this panel's style notes, extra looks on this panel, whole-storyboard style notes, main style; non-brand extras lend only look, each layer carries full look, source and brand
- Versions: adding needs no version; updating existing items must pass the version you read, and on conflict read again and redo
