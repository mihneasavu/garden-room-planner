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

## Plan export

Choose **Export plan** for a PNG or a print-ready report. The PDF option opens
the browser print dialog, where you can select Save as PDF. Both include the
full fitted 2D plan and room dimensions. The optional item schedule includes
dimensions, locations and elevations. PNG schedules show up to 100 items;
the PDF report includes the complete schedule. The diagram is fitted to the
page and is not a calibrated print scale. JSON remains available for restoring
the editable layout.

## Framing view

In **3D**, select **Framing** to see the wall and suspended timber floor layout.
The view shows alternating corner plate laps, corner backing, paired opening
studs, schematic lintels and sills, perimeter rim members, joists and blocking.
Choose 400 or 600 mm centres. Finishes, roof and placed items are hidden in this
view. The translucent layer marks the floor deck.

The model uses illustrative 38 × 89 mm wall studs (limited by wall thickness)
and 47 × 145 mm joists. It does not size members, specify fixings, check loads,
provide foundations or certify connections. Have a structural designer verify
spans, openings, bracing, anchorage and corner details for the actual build.
See [TRADA timber frame guidance](https://trada.co.uk/start-here/timber-frame-construction/)
and [NHBC external timber framed walls](https://nhbc-standards.co.uk/downloads/2025/NHBC-Standards-2025-Chapter-6-2.pdf).

## Dimension optimizer

The **Optimize dimensions** button in the room inspector compares nearby
external widths and depths and, optionally, ceiling heights. Choose a UK sheet
preset or enter custom dimensions, set the timber stock length and maximum
change per dimension, then review the proposal before applying it. Changes can
be undone. Estimates use simple rectangular coverage and perimeter plates and
exclude openings, overhangs, saw kerf and structural joints.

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
