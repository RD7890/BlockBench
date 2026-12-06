# AI Builder spec (v1)

File menu > **AI Builder** > paste JSON > **Build**. Output opens as a new project (Free format, box UV, one auto-painted texture).
Pasting a normal `.bbmodel` JSON also works.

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
