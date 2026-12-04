# JSON Formats

Reference of every file format used by CinematicAPI. The [web tools](web-tools.md) read and write the same formats.

General rules:

- **Vectors** (positions) can be written as `{"x": 0, "y": 64, "z": 0}` or `[0, 64, 0]`. 2D vectors (`viewOffset`, `view_offset`) as `{"x": 0, "y": 1}` or `[0, 1]`.
- **Numbers** may also be numeric strings (`"2.5"`).
- **Booleans** accept `true`/`false`, `1`/`0` and the strings `"true"`, `"false"`, `"yes"`, `"no"`, `"on"`, `"off"`, `"1"`, `"0"`.
- **Ease names** accept the spellings of [`Ease::fromString()`](easing.md#writing-ease-names) (`in_out_sine`, `inOutSine`, `easeInOutSine`…).
- **Yaw/pitch**: yaw 0 = south, 90 = west, 180 = north, 270 = east; pitch −90 = up, 90 = down.
- File **names** (`<name>.json`, `<name>.replay`) may contain letters, digits, `_`, `-` and `.` (max 64 characters).

## Camera paths

`plugin_data/CinematicAPI/paths/<name>.json` — read by `CameraPath::fromArray()`, written by `CameraPath::toArray()`.

```json
{
    "format": "cinematic:path",
    "version": 2,
    "name": "castle_intro",
    "interpolation": "catmull_rom",
    "loop": false,
    "preset": "minecraft:free",
    "world": "world",
    "meta": {
        "author": "Steve",
        "description": "Intro flight around the castle"
    },
    "keyframes": [
        {
            "position": {"x": 0, "y": 90, "z": -40},
            "yaw": 0,
            "pitch": 0,
            "duration": 0,
            "hold": 0.5,
            "ease": "linear",
            "lookAt": {"x": 0, "y": 70, "z": 0}
        },
        {
            "position": {"x": 30, "y": 80, "z": -10},
            "yaw": 0,
            "pitch": 0,
            "duration": 4,
            "hold": 0,
            "ease": "in_out_sine",
            "lookAt": {"x": 0, "y": 70, "z": 0}
        },
        {
            "position": {"x": 30, "y": 70, "z": 30},
            "yaw": 135,
            "pitch": 15,
            "duration": 4,
            "hold": 1,
            "ease": "out_sine",
            "fov": 55,
            "label": "finale"
        }
    ]
}
```

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `format` | string | `"cinematic:path"` | Written for reference; not checked when reading. |
| `version` | int | `2` | Written for reference; not checked when reading. |
| `name` | string | file name | Ignored when loading from the paths folder: the file name is the path name. |
| `interpolation` | string | `"catmull_rom"` | `linear`, `catmull_rom` or `step` (aliases: `line`, `straight`, `smooth`, `spline`, `curve`, `catmull`, `cut`, `none`…). |
| `loop` | bool | `false` | Loop back to the first keyframe (the closing segment uses the first keyframe's `duration`). |
| `preset` | string | `"minecraft:free"` | Camera preset used while playing. |
| `world` | string | — | World folder name the path was made for (informational). |
| `meta.author`, `meta.description` | string | `""` | Metadata. `meta` is only written when one of them is set. |
| `keyframes` | list | `[]` | Keyframes, in order. |

**Keyframe fields:**

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `position` | vector | **required** | Camera position. |
| `yaw`, `pitch` | number | 0 | Rotation, used when there is no `lookAt`. |
| `lookAt` | vector | — | Point to look at (replaces yaw/pitch). |
| `duration` | number | 2.0 | Seconds to travel from the previous keyframe (ignored for the first keyframe of a non-looping path). |
| `hold` | number | 0 | Seconds to stay on this keyframe. |
| `ease` | string | `"linear"` | Ease of the movement arriving here. |
| `fov` | number | — | Field of view at this keyframe. |
| `label` | string | `""` | Free label. |

Written values are rounded (positions to 4 decimals, yaw/pitch/duration/hold to 3). See [Paths & Keyframes](paths-and-keyframes.md) for the meaning of each field.

### 1.x waypoint files

A file whose root is a JSON **list** is read as a CinematicAPI 1.x waypoint list and becomes a path with `linear` interpolation:

```json
[
    {"id": "a1", "name": "Start", "position": {"x": 10, "y": 64, "z": 10}, "yaw": 90, "pitch": 0, "easeTime": 1.0, "easeType": 0},
    {"id": "b2", "name": "Tower", "position": {"x": 40, "y": 70, "z": 10}, "yaw": 90, "pitch": 10, "easeTime": 5.0, "easeType": 16}
]
```

| 1.x field | Becomes |
| --- | --- |
| `position` | `position` |
| `yaw`, `pitch` | `yaw`, `pitch` |
| `easeTime` | `duration` (when there is no `duration`) |
| `easeType` (int) | `ease` via `Ease::fromOrdinal()` (0 = linear, 16 = in_out_sine… see the [easing table](easing.md#all-curves)); a string is parsed as an ease name |
| `name` | `label` (when there is no `label`) |
| `id` | ignored |

See [Migrating from 1.x](migration-from-1x.md).

## Cutscenes

`plugin_data/CinematicAPI/cutscenes/<name>.json` — read by `Cutscene::fromArray()`, written by `Cutscene::toArray()`.

```json
{
    "format": "cinematic:cutscene",
    "version": 1,
    "name": "arena_intro",
    "description": "Shown when a match starts",
    "settings": {
        "skippable": true,
        "skipHint": "§7Sneak to skip",
        "hideHud": true,
        "freeze": true,
        "invisible": false,
        "restorePosition": false
    },
    "duration": 12,
    "events": [
        {"time": 0, "type": "fade", "color": "#000000", "fadeIn": 0, "stay": 0.5, "fadeOut": 1},
        {"time": 0, "type": "path", "path": "arena_flyover", "mode": "smooth", "speed": 1},
        {"time": 1, "type": "title", "title": "§cArena", "subtitle": "§7Good luck, {player}", "fadeIn": 0.5, "stay": 3, "fadeOut": 0.5},
        {"time": 1, "type": "sound", "sound": "mob.enderdragon.growl", "volume": 0.6, "pitch": 1},
        {"time": 6, "type": "model", "model": "orbit", "params": {"center": [0, 70, 0], "radius": 15, "height": 6, "speed": 25, "duration": 5}},
        {"time": 6, "type": "shake", "intensity": 0.3, "duration": 1, "shakeType": "positional"},
        {"time": 9, "type": "fov", "fov": 40, "duration": 2, "ease": "in_out_sine"},
        {"time": 10.5, "type": "fade", "color": "black", "fadeIn": 0.5, "stay": 0.5, "fadeOut": 0.5},
        {"time": 11, "type": "teleport", "position": [0, 65, 0], "yaw": 180, "pitch": 0},
        {"time": 11, "type": "command", "command": "kit give {player} warrior", "as": "console"}
    ]
}
```

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `format`, `version` | | | Written for reference (`"cinematic:cutscene"`, `1`); not checked. |
| `name` | string | file name | Ignored when loading from the cutscenes folder: the file name is the cutscene name. |
| `description` | string | `""` | Free text. |
| `settings.skippable` | bool | `true` | Sneak to skip. |
| `settings.skipHint` | string or `null` | `"§7Sneak to skip"` | Action-bar hint; `null` hides it. |
| `settings.hideHud` | bool | `true` | Hide the HUD. |
| `settings.freeze` | bool | `true` | Freeze the viewer. |
| `settings.invisible` | bool | `false` | Make the viewer invisible. |
| `settings.restorePosition` | bool | `true` | Teleport the viewer back at the end. |
| `duration` | number or `null` | `null` | Explicit length; `null` = until the last action is over. |
| `events` | list | `[]` | Events, each with `time` (seconds, default 0) and `type`. |

Event types and their fields:

| `type` | Fields (defaults) |
| --- | --- |
| `camera` | `preset` (`minecraft:free`), `position`, `rotation` `{yaw, pitch}`, `lookAt`, `ease`, `easeTime` (1.0 when `ease` is set), `viewOffset`, `entityOffset`, `default` |
| `model` | `model` (required), `params` (`{}`) — see [Model Factory](model-factory.md) |
| `path` | `path` (required: a saved path name or an embedded path object), `mode` (`smooth`), `speed` (1.0) |
| `fade` | `color` (`#000000`), `fadeIn` (0.5), `stay` (0.5), `fadeOut` (0.5) |
| `shake` | `intensity` (0.5), `duration` (1.0), `shakeType` (`rotational`) |
| `stop_shake` | — |
| `fov` | `fov` (70), `duration` (0), `ease` (`linear`), `reset` (`false`) |
| `hud` | `visible` (`true`), `elements` (`[]`) |
| `clear` | — |
| `title` | `title` or `text` (`""`), `subtitle` (`""`), `fadeIn` (0.5), `stay` (2.0), `fadeOut` (0.5) |
| `message`, `actionbar`, `tip`, `popup` | `text` (`""`) |
| `sound` | `sound` (`""`), `volume` (1.0), `pitch` (1.0), `stop` (`false`) |
| `command` | `command` (`""`), `as` (`console` or `player`) |
| `teleport` | `position` (required), `yaw`, `pitch`, `world` |

Plugins can add more types with `ActionFactory::register()`. Every type is explained with examples in [Cutscenes](cutscenes.md#event-types).

## Model parameters

The `params` object of a `model` event (and the `key=value` arguments of `/cinematic model`) — common keys: `duration`, `interval`, `preset`, `clear_on_finish`. Every type's own keys are listed in [Camera Models](camera-models.md#model-reference); entity references (`"@self"`, `"@player:Steve"`, `"@entity:42"`) are explained in [Model Factory](model-factory.md#entity-references).

## Replays

`plugin_data/CinematicAPI/replays/<name>.replay` — the JSON below, **gzip-compressed** (`Replay::encode()`). `Replay::decode()` also accepts uncompressed JSON. Positions in frames are absolute world coordinates.

```json
{
    "format": 1,
    "generator": "CinematicAPI",
    "name": "duel",
    "world": "arena",
    "origin": {"x": 0.5, "y": 65, "z": 0.5},
    "recordedAt": 1764850000,
    "author": "Steve",
    "description": "Final duel",
    "tickRate": 20,
    "duration": 1200,
    "actors": [
        {"id": 1, "kind": "player", "type": "minecraft:player", "name": "Steve", "width": 0.6, "height": 1.8,
         "skin": {"id": "…", "data": "<base64>", "cape": "", "geometryName": "geometry.humanoid.custom", "geometry": ""}},
        {"id": 2, "kind": "entity", "type": "minecraft:zombie", "name": "Zombie", "width": 0.6, "height": 1.95}
    ],
    "blockPalette": [
        {"name": "minecraft:air", "nbt": "<base64 little-endian NBT>"},
        {"name": "minecraft:stone", "nbt": "<base64 little-endian NBT>"}
    ],
    "itemPalette": ["<base64 little-endian NBT>"],
    "initialBlocks": [[10, 64, 3, 1]],
    "frames": [
        {"t": 0, "spawn": [1, 2],
         "move": {"1": [0.5, 65, 0.5, 90, 0], "2": [5.5, 65, 2.5, 180, 0]},
         "state": {"1": {"name_tag": "Steve", "invisible": false, "on_fire": false, "scale": 1, "sneaking": false, "sprinting": false, "swimming": false, "gliding": false, "armor": [-1, -1, -1, -1], "hand": 0, "offhand": -1}}},
        {"t": 15, "move": {"1": [1.2, 65, 0.5, 92.5, 3]}, "events": [{"type": "swing", "actor": 1}]},
        {"t": 40, "blocks": [[10, 64, 3, 0]], "events": [{"type": "marker", "label": "First block", "data": {}}]},
        {"t": 900, "despawn": [2], "events": [{"type": "death", "actor": 2}]}
    ]
}
```

| Field | Description |
| --- | --- |
| `format` | Format version (`Replay::FORMAT_VERSION` = 1). Newer formats are refused with *"… update CinematicAPI"*. |
| `generator` | `"CinematicAPI"`. |
| `name`, `world` | Replay name and world folder name. |
| `origin` | Where viewers start. |
| `recordedAt` | Unix timestamp. |
| `author`, `description` | Metadata. |
| `tickRate` | 20. |
| `duration` | Length in ticks. |
| `actors` | Every recorded entity: `id`, `kind` (`player`, `human` or `entity`), `type` (network type id), `name`, `width`, `height`, and `skin` for humans (`id`, base64 `data` and `cape`, `geometryName`, `geometry`). |
| `blockPalette` | Block states used by the replay: `name` and `nbt` (base64 little-endian NBT, upgraded when loaded, so old replays keep working). Unknown states are shown as the "info update" block. |
| `itemPalette` | Held items and armour, as base64 little-endian NBT. Index `-1` means "nothing". |
| `initialBlocks` | `[x, y, z, palette index]` — the state of every changed block before its first change. Playback starts from these states (also after seeking); when it ends, the viewers get the real blocks at these positions back. |
| `frames` | Only ticks where something changed. |

**Frame fields** (all optional except `t`):

| Field | Description |
| --- | --- |
| `t` | Tick (0 = start). |
| `move` | Actor id ⇒ `[x, y, z, yaw, pitch]` (feet position), only when it changed. |
| `state` | Actor id ⇒ changed state keys: `name_tag`, `invisible`, `on_fire`, `scale`, and for living entities `sneaking`, `sprinting`, `swimming`, `gliding`, `armor` (4 item palette indexes: helmet, chestplate, leggings, boots), and for humans `hand`, `offhand`. |
| `spawn` | Actor ids that appear. |
| `despawn` | Actor ids that are no longer recorded (left the area or the world, died, despawned, logged out…). |
| `blocks` | `[x, y, z, palette index]` block changes. |
| `events` | `{"type": "swing"\|"hurt"\|"death"\|"respawn", "actor": id}`, `{"type": "chat", "actor": id, "message": "…"}`, `{"type": "marker", "label": "…", "data": {…}}`. |

## Presets (`config.yml`)

Custom presets are YAML entries in the `presets:` list of `config.yml`, read by `Preset::fromArray()`. The same keys work in a PHP array or JSON object.

```yaml
presets:
  - name: myserver:drone             # required ("namespace:name" by convention)
    inherit: minecraft:follow_orbit  # parent preset
    radius: 8
    view_offset: [0.0, 1.0]          # [x, y] or {x: .., y: ..}
    entity_offset: [0, 1, 0]         # [x, y, z] or {x: .., y: .., z: ..}
    rotation_speed: 2
    snap_to_target: true
    yaw_limits: [-90, 90]
    audio_listener: player           # camera | player
    player_effects: false
  - name: myserver:lobby_cam
    inherit: minecraft:free
    position: [0, 100, 0]
    rotation: {yaw: 180, pitch: 30}
```

| Key | Type |
| --- | --- |
| `name` | string, required |
| `inherit` | string |
| `position` | vector |
| `rotation` | `{yaw, pitch}`, each optional |
| `radius` | number |
| `view_offset` | 2D vector |
| `entity_offset` | vector |
| `rotation_speed` | number |
| `snap_to_target` | bool |
| `yaw_limits` | `[min, max]` |
| `audio_listener` | `camera` or `player` (anything else is an error) |
| `player_effects` | bool |

See [Camera Presets](presets.md) and [Configuration](configuration.md).
