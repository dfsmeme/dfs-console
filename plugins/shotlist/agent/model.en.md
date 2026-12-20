## Shot list data model

Use only the shot list plugin for shots and motions. Never edit shot files in the project. Voiceover lines, panels, materials and styles come from the storyboard.

- “Shot 6” follows current order. Shots hold keyframe HTML without their own styles or materials. Use consecutive line IDs across panels, with startText on continuations. Silent shots specify seconds and default to the preceding last panel or the next first panel at the opening. Override with panelId.
- Motions describe movement and joins across consecutive shots from one ID to another (from and to can match). They may overlap. See “Motions” in “Design shots” (shotlist-design) for within-shot, seam and long motions. Read any linked effect before editing.
- openSeams lists missing seam motions. Each adjacent pair needs a motion spanning just that pair, even within a long motion.
- uncoveredLines lists unused lines. lineProblem flags missing, non-contiguous or reordered lines. brokenMotions flags missing or reversed endpoints.
- Edit shots and motions with each item’s version. On conflict reread with get_shot_list and verify before retrying.
