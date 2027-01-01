# Garden Room Planner

A fully local, zero-server HTML/CSS/JS planner for laying out a garden room build in true-scale millimetres (`mm`), with both a precision **2D drafting plan** and an interactive **3D WebGL viewer**.

Open `index.html` directly in any modern browser — no build step, server, or internet connection required.

## Road bikes

The floor and wall-mounted road bike entries share a detailed local mesh defined in
`bike-model.js`. Select **Road Bike (Wall Mounted)** from the item library and
choose a wall and elevation in the inspector. Elevation is the height of the
bottom of the tyres above the floor. The plan shows the bike's projection and
the 3D view includes a rack.

The turbo trainer setup uses the same detailed bike mesh with the rear wheel
removed for the direct-drive trainer.

## Features

- **2D Plan View**: Multi-level square grid (`100 mm` minor / `500 mm` mid / `1 m` major), top/left rulers, live graphic scale bar, external/internal wall dimensions, wall-opening conflict detection, and running tape-measure offsets when selecting items.
- **3D WebGL View**: Zero-dependency offline WebGL renderer synced to the same `mm` model with real door/window cutouts, roof modes (`Open` / `Glass` / `Solid`), wall modes (`Cutaway` / `Full`), French door open slider, camera presets, and backface-culled labels.
- **Room Shell Controls**: External width, external depth, wall thickness, and ceiling height with live internal dimensions, area (`m²`), and volume (`m³`).
- **Built-in Item Library** (`catalog.js`):
  - Doors & windows (French doors, single door, casement/high strip/full-height slot windows)
  - Power, data, switches, downlights, exterior lights, consumer unit, panel heater
  - Cycling & gym gear with verified real-world dimensions: road bike (size M), Wahoo KICKR v6 + bike + `WFKICKRMAT` floormat, Speediance Gym Monster 3 (unfolded & folded) + adjustable bench + mats
  - MeacoCool Pro portable AC units (`9k/10k` & `12k` BTU) with dynamic `Ø150 mm` rear exhaust duct and through-wall vent sleeve
- **Persistence**: Local auto-save (`localStorage`), undo/redo (`Ctrl+Z` / `Ctrl+Y`), and JSON export/import.

## Touch and small screens

Use **Library** and **Inspector** to open or close the side panels. On small
screens the panels overlay the viewer and open one at a time.

- **2D** — Drag with one finger to pan, pinch to zoom, and tap an item to select
  it. Enable **Move items** to drag items instead of panning.
- **3D** — Drag with one finger to orbit. Use two fingers to pan or pinch to zoom.

## Keyboard Shortcuts

- `2` / `3`: Switch between 2D Plan and 3D View
- `F`: Fit room (2D) / Isometric reset (3D)
- `R`: Rotate floor item `90°` or flip door swing
- `Arrow` keys: Nudge selected item `10 mm` (`Shift+Arrow`: `100 mm`)
- `Alt` (hold while dragging): Bypass snap-to-grid
- `Del` / `Backspace`: Delete selected item
