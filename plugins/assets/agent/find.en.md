## Finding assets

- Must search the asset library first with the assets plugin's find_assets and answer from results, not memory or browsing folders; refer to assets by ID (starting with ast_), do not guess paths
- For a full scope (e.g. all assets of this project), omit query and page to the end with the cursor at the top; do not guess keywords
- When asked for favorites or a certain collection, use favorite and collection of find_assets; the owner organizes both, do not offer to do it
- To just view images or videos, use look_at_asset (asset_ids for up to 16 assets; asset_id for moments of one video); only add_asset once decided for the project, do not pull assets in just to view or stitch frames yourself; writing an asset ID into a storyboard recording segment, a storyboard material or a shot's frame adds it to the project automatically, no add_asset needed first
- To just hear a recording or get its spoken text, use transcribe_asset; to analyse the original yourself (beats, loudness), use get_asset_file for a read-only copy that stays out of the project; read assets by ID, never ask the owner for a local path
- To locate a segment in long recordings or footage, skim with look_at_asset then narrow from and to, writing start and end to a tenth of a second
