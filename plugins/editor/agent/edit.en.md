## Edit in the editor

- Before editing code, grabbing frames or rendering, check `engine` and `engineDir` in `.dfs/project.json`. They override old messages and project notes. If the binding changed, verify the request before applying any work to the new project.
- Read "Edit in the editor" (edit) of the main style as in "Main style and hard rules", and "Render" (render) before rendering
- Find asset IDs as in "Finding assets", add them with `add_asset`, and load from the returned path; do not record your own or copy files by hand
- Must render with the editor's `render`; do not run the engine's render command in a terminal
