## Shot list data model

Shots and motions live only in the shot list plugin; don't read or write shot files in the project. Voiceover lines, panels ("panel 3"), materials and styles live in the storyboard, and the shot list reads them from there.

- Shots: in whole-video order, called "shot 6" (counted from the current order, so it changes when shots move); each covers contiguous voiceover lines (line IDs, may cross panels), adjacent shots may share a line with startText on each continuation. Silent shots have seconds and follow the preceding last panel or the next first panel at the opening. Override with panelId. Holds keyframe HTML, no styles or materials of its own
- Motions: a piece of text over a contiguous run of shots (from and to are shot IDs, may be the same) saying how that stretch moves and joins; several may span one shot, written as three kinds by what they handle: within a shot, seam, long motion ("Motions" in the skill "Design shots" (shotlist-design)). When one has a reference effect (effect), read that effect before changing it
- Seams: every seam between two adjacent shots needs a motion spanning just those two shots; long motions don't cover it; openSeams lists those not covered
- Mismatches: uncoveredLines are lines in no shot; a shot's lineProblem says its lines were deleted, are no longer contiguous or are out of order (the storyboard changed); brokenMotions are motions whose shots are gone or that start after they end
- Versions: adding needs no version; changing an existing item needs the version you read, and on a conflict read again and redo the change
