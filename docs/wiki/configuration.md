# Configuration

CinematicAPI is configured in `plugin_data/CinematicAPI/config.yml`. The file is created on the first start. Changes are applied when the server restarts — `/cinematic reload` only reloads paths, cutscenes and the replay cache, not `config.yml`.

## Default `config.yml`

```yaml
# CinematicAPI configuration
# Docs, web path editor and code generator: https://hydrogames-dev.github.io/CinematicAPI/

camera:
  # "real": camera models and paths advance with real time, so they keep the right speed if the server lags.
  # "tick": they advance 0.05s per server tick (slow motion when the server lags).
  timing: real

# Register the extra presets that ship with CinematicAPI (cinematic:over_shoulder, cinematic:wide_orbit...).
extra-presets: true

# Your own camera presets. They are sent to every player when they join.
# Fields: name, inherit, position [x, y, z], rotation {yaw, pitch}, radius, view_offset [x, y],
#         entity_offset [x, y, z], audio_listener (camera|player), player_effects, yaw_limits [min, max],
#         rotation_speed, snap_to_target
presets: []

replays:
  # Save recordings to plugin_data/CinematicAPI/replays/<name>.replay when they stop.
  auto-save: true
```

## `camera.timing`

How much time camera models, paths and cutscenes advance on every server tick.

| Value | Behaviour |
| --- | --- |
| `real` (default) | The real time elapsed since the previous tick is used, so a 10-second path lasts 10 seconds even when the server lags. One tick may advance at most 0.25 seconds, so after a lag spike the camera does not jump. |
| `tick` | Every tick advances exactly 0.05 seconds. When the server runs below 20 TPS everything plays in slow motion, but never skips. |

Any value other than `tick` means `real`. Replays are not affected: recording and playback always work in ticks.

## `extra-presets`

`true` (default) registers the eight extra presets of CinematicAPI (`cinematic:over_shoulder`, `cinematic:wide_orbit`…). Set it to `false` if you do not use them, to keep the preset list short. See [Camera Presets](presets.md#built-in-extra-presets).

> Turning this option on or off changes the network index of every preset defined after them, which is why all presets are referenced by name in the API. Do not hard-code preset numbers.

## `presets`

A list of your own camera presets. Each entry is read with `Preset::fromArray()` and sent to every player when they join. An invalid entry is reported in the console (*"Invalid preset #N in config.yml: …"*) and skipped; the other entries still load.

| Key | Type | Description |
| --- | --- | --- |
| `name` | string, **required** | Namespaced identifier, e.g. `myserver:drone`. |
| `inherit` | string | Preset to inherit unset values from, e.g. `minecraft:free` or `minecraft:follow_orbit`. |
| `position` | `[x, y, z]` or `{x, y, z}` | Default camera position (free presets). |
| `rotation` | `{yaw, pitch}` | Default rotation (free presets). Either value may be omitted. |
| `radius` | number | Distance from the entity (follow_orbit / fixed_boom based presets). |
| `view_offset` | `[x, y]` or `{x, y}` | Screen-space offset (third person / orbit presets). |
| `entity_offset` | `[x, y, z]` or `{x, y, z}` | Offset of the pivot relative to the followed entity. |
| `audio_listener` | `camera` or `player` | Where sounds are heard from. |
| `player_effects` | boolean | Whether effects such as nausea or darkness are rendered with this camera. |
| `yaw_limits` | `[min, max]` | Yaw limits. |
| `rotation_speed` | number | How quickly the camera follows the player's look input. |
| `snap_to_target` | boolean | Whether the camera snaps onto its target. |

Example:

```yaml
presets:
  - name: myserver:drone
    inherit: minecraft:follow_orbit
    radius: 8
    view_offset: [0.0, 1.0]
  - name: myserver:lobby_cam
    inherit: minecraft:free
    position: [0, 100, 0]
    rotation: {yaw: 180, pitch: 30}
    audio_listener: player
  - name: myserver:gate_cam
    inherit: minecraft:free
    position: {x: 120.5, y: 72, z: -40.5}
    rotation: {yaw: 45, pitch: 20}
```

Use them with `/cinematic preset myserver:lobby_cam` or `Cinematic::camera($player)->usePreset("myserver:lobby_cam")`. More options (rotation limits, aim assist, control scheme…) are only available from PHP; see [Camera Presets](presets.md).

## `replays.auto-save`

| Value | Behaviour |
| --- | --- |
| `true` (default) | When a recording stops, it is written to `plugin_data/CinematicAPI/replays/<name>.replay`. |
| `false` | Finished recordings are only kept in memory: they can be watched until the server restarts or `/cinematic reload` clears the cache. Save them from PHP with `Cinematic::replays()->save($replay)`. |

The same setting can be changed at runtime with `Cinematic::replays()->setAutoSave(bool)`.

## The data folder

```
plugin_data/CinematicAPI/
├── config.yml
├── paths/          <name>.json     camera paths      (Paths & Keyframes)
├── cutscenes/      <name>.json     cutscenes         (Cutscenes)
└── replays/        <name>.replay   recordings        (Replays)
```

- Paths and cutscenes are loaded when the plugin is enabled and by `/cinematic reload`. A file that fails to load is reported in the console and skipped.
- Replays are loaded on demand when they are played or inspected, then cached.
- Names of saved files may only contain letters, digits, `_`, `-` and `.`, and are at most 64 characters long.

File formats are described in [JSON Formats](json-formats.md). The [web tools](web-tools.md) read and write the same files.
