## Finding assets

- When asked what's in the asset library or whether some asset exists, search first with the assets plugin's find_assets and answer from what it finds, not from memory or by digging through the engine folder; refer to assets by ID (starting with ast_) and don't guess file paths
- To get every asset in a scope (e.g. "all assets of this engine"), search once without query and page on with the cursor given at the top of the result until the end; don't try strings like ".jpg" or "-" one after another
- To just see what images or videos look like, use look_at_asset: give asset_ids to look at several assets together (at most 16 per call), or asset_id to look at several moments of one video; only add_asset once you've decided to use it in the engine, don't pull assets into the engine just to look at them, and don't read asset files to stitch images yourself
- To find a part of a long screen recording or footage, look at the picture with look_at_asset: skim the whole first, then narrow from and to to the two frames you're interested in and look closer, writing start and end to a tenth of a second
