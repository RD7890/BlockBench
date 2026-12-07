# AI Builder spec (v1)

File menu > **AI Builder** > paste JSON > **Build**. Output opens as a new project (Free format, box UV, one auto-painted texture).
Pasting a normal `.bbmodel` JSON also works.

## Dialog (mobile friendly)

- **Paste**: reads the clipboard into the box. If the browser blocks clipboard access, long-press the box and choose Paste.
- **Paste & Build**: paste and build in one tap.
- **Upload JSON File**: opens a file picker (.json, .bbmodel, .txt) and loads the file into the box. Use it for large specs that are too long to paste.
- **Upload & Build**: upload and build in one tap.
- **Clear**: empties the box. The last text is restored when the dialog is opened again.
- **Check**: validates without building. The status area below the box also updates live while you type.
- **Copy Problems for AI**: copies every error/warning as a ready-made message. Paste it to your AI so it fixes its own JSON.
- **Copy AI Prompt**: copies the spec + rules as a prompt. Paste it into your AI chat first, then describe the model.
- The dialog does not close when you tap outside it, so a pasted spec is never lost by accident.

## Spec

```json
{
  "name": "robot",
  "texture_size": [64, 64],
  "bones": [
    {
      "name": "body",
      "pivot": [0, 12, 0],
      "rotation": [0, 0, 0],
      "cubes": [
        { "name": "torso", "from": [-4, 12, -2], "to": [4, 24, 2], "paint": "#3366cc" }
      ],
      "children": [
        { "name": "head", "pivot": [0, 24, 0],
          "cubes": [{ "name": "head_cube", "from": [-4, 24, -4], "to": [4, 32, 4], "paint": "#ccaa88" }] }
      ]
    }
  ],
  "texture": {
    "ops": [
      { "op": "rect", "cube": "head_cube", "face": "north", "x": 1, "y": 3, "w": 2, "h": 2, "color": "#000000" },
      { "op": "noise", "amount": 0.08, "seed": 3 }
    ]
  },
  "animations": [
    { "name": "wave", "length": 1, "loop": true,
      "bones": { "head": { "rotation": [
        { "time": 0, "value": [0, 0, 0] },
        { "time": 0.5, "value": [0, 20, 0], "interp": "catmullrom" },
        { "time": 1, "value": [0, 0, 0] } ] } } }
  ]
}
```

## Rules

- Units: 1 unit = 1 texture pixel. Use **integer cube sizes** (`to - from`) so box UV matches exactly.
- Y is up. Front of the model faces **north (-Z)**.
- `bones` nest with `children`; every bone has a `pivot` (rotation origin). Cubes inherit the bone pivot unless they have their own `rotation` (then they pivot around their center, or `pivot` if given).
- `cube`: `from`, `to`, optional `name`, `paint`, `rotation`, `pivot`, `inflate`, `mirror`, `uv` ([u,v] manual box-UV offset; default auto-packed).
- `paint`: `"#hex"` (auto-shaded per face) or `{ "default": "#hex", "north": "#hex", "up": "#hex", ... }`.
- `texture_size` is optional; if missing it is chosen automatically.
- Texture ops (applied in order, after auto paint):
  - `fill` `{color}`
  - `rect` `{x, y, w, h, color}`
  - `pixel` `{x, y, color}`
  - `pixels` `{x, y, rows: ["ab.", ".ba"], palette: {"a": "#f00", "b": "#0f0"}}` (`.` = transparent/skip)
  - `noise` `{x, y, w, h, amount, seed}` (brightness variation)
  - Add `"cube": "name", "face": "north|south|east|west|up|down"` to any op to use coordinates relative to that cube face.
- Animation channels per bone: `rotation` (degrees), `position` (units), `scale` (multiplier or `[x,y,z]`). Keyframe: `{time, value, interp}` where `interp` is `linear` (default), `catmullrom`, `step`, `bezier`. `loop`: `true`/`"loop"`, `"once"`, `"hold"`.
- Bone names in animations must match bone names in `bones`.

## Input tolerance

The pasted text may contain chatter around the JSON, a ```json code fence, `//` or `/* */` comments, trailing commas, smart or single quotes, unquoted keys or missing commas; all of that is repaired automatically (a note tells what was repaired). If the AI output was cut off, the incomplete last part is dropped and the brackets are closed (with a note). Real syntax errors are reported with line and column.

Also accepted: a top-level array of cubes, a wrapper key around the real spec (`{"model": {...}}`), `groups`/`parts` instead of `bones`, `elements` instead of `cubes`, Bedrock style cubes (`origin` + `size`), face names `front`/`back`/`top`/`bottom` (= north/south/up/down), `rgb()` colors and CSS color names.

## Accuracy notes

- Box UV matches Blockbench exactly: cube sizes are **floored** (`3.9` counts as `3`), inflate is ignored, and mirrored cubes swap the east/west texture areas. Use integer sizes.
- Cubes with `from` larger than `to` are corrected. Cubes without valid `from`/`to` are skipped and reported.
- Cube-relative texture ops (`cube` + `face`) are clipped to their face, so they never bleed into neighbouring faces. `face` can also be `"all"` or a list.
- Auto UV packing places tall cubes first. If a fixed `texture_size` is too small, its height is raised (with a warning) instead of letting cubes fall off the texture.
- Unknown cube/bone names list the known names. Animation keyframes are sorted by time and the animation length is extended if keyframes go past it.

## Entity buttons

- **Build Bedrock Entity**: builds the spec and converts the project to Bedrock Entity (geometry name is set to a clean lowercase id, the project keeps its name).
- **Build & Export Bedrock Pack**: same, then saves a zip with RP/ (geometry, texture, animations, client entity, render controller) and BP/ (behavior entity) plus manifests. Summon with `/summon custom:<name>`.
- **Build Java (OptiFine) Model**: converts to the OptiFine entity format. Java Edition cannot add new entities without a mod, so this re-models an existing mob (set the entity name, e.g. `chicken`) and needs OptiFine.
- File > Export > **Export Bedrock Entity Pack** does the pack export for any Bedrock Entity project.
