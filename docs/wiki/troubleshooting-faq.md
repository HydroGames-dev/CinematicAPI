# Troubleshooting & FAQ

## The plugin does not load, or errors mention camera classes

CinematicAPI is written against **Axolotl 5.51.x** (Bedrock 1.26.60). It uses protocol classes such as `CameraPresetsPacket`, `CameraInstructionPacket` and `CameraSplinePacket` whose constructors change between protocol versions. Errors like *Class "…\CameraSplineInstruction" not found* or *Too few arguments to function …CameraPreset::__construct()* mean the server software is older (or newer) than the plugin. Update the server, or use a CinematicAPI build made for your server version. See [Installation](installation.md#requirements).

## "CinematicAPI is not enabled"

```
LogicException: CinematicAPI is not enabled. Add "depend: [CinematicAPI]" to your plugin.yml and only use the API after your plugin is enabled.
```

Your plugin used the API before CinematicAPI was enabled — usually a missing `depend` (plugins load in an arbitrary order without it), or a call in `onLoad()`. Add `depend: [CinematicAPI]` and use the API from `onEnable()` onwards. `Cinematic::isEnabled()` tells you whether it is safe to call.

## The camera does not move / goes to the wrong place

- **Check for errors in the console.** An unknown preset name throws *Unknown camera preset "…". Registered presets: …*; an unknown model type *Unknown camera model "…". Valid types: …*.
- **Another plugin sends its own presets.** Camera instructions refer to presets by their **index** in the last preset list the client received. If another plugin sends a `CameraPresetsPacket`, the indexes no longer match and the camera uses the wrong preset (or nothing). Register extra presets through `Cinematic::presets()->register()` instead, so one list is sent to everyone (see [Camera Presets](presets.md#how-preset-indexes-work)).
- **Coordinates.** Paths and models use absolute world coordinates in the **player's current world**. A path made in another world plays at the same coordinates in the world the player is in (the path's `world` field is only informational). Teleport the player first — a cutscene `teleport` event can do it.
- **Yaw and pitch.** Yaw 0 looks south, 90 west, 180 north, 270 east; pitch −90 looks straight up and 90 straight down. `Shot::rotation()` and `Rotation` take yaw first.

## The camera shows void or missing chunks

The server sends chunks around the **player**, not around the camera. If the camera is further away than the player's view distance, the client has nothing to show there. Keep the player near what the camera films (teleport them, frozen and invisible, as the [map tour recipe](recipes.md#map-tour-without-code-no-php) does), or raise the view distance.

## The player is stuck in a camera view

`/cinematic reset <player>` stops the camera model and gives the normal view back (also FOV, shake and HUD). `/cinematic stop <player>` additionally stops the player's cutscene, replay and path editor session. From PHP: `Cinematic::camera($player)->reset()` / `Cinematic::stop($player)`.

A cutscene freezes the player (`setNoClientPredictions`) and, with `"invisible": true`, hides them only while it runs. Both are restored when it ends, is skipped or is stopped.

## Movement is choppy

- Models and `smooth` paths send a camera update every `interval` ticks (default 1, every tick) and the client eases between updates, so motion is as smooth as the server's tick rate. Check the server's TPS: with `camera.timing: real` (default) the camera keeps its speed during lag but moves in bigger steps; with `tick` it slows down instead (see [Configuration](configuration.md#cameratiming)).
- A larger `interval` sends fewer packets but turns curves into visible straight segments. Keep 1 for close shots.
- For many viewers, the `keyframe` playback mode sends one instruction per keyframe and lets the client ease; the experimental `spline` mode sends the whole path once (see [Playback modes](paths-and-keyframes.md#playback-modes)).
- `follow`, `shoulder`, `target` and the fixed-angle models have a `smoothing` option (how quickly the camera catches up): lower values react more slowly but hide jitter of the followed entity, higher values follow tightly, `0` disables smoothing.

## Paths or cutscenes do not appear

- File names must match `[A-Za-z0-9_-.]`, at most 64 characters, and end with `.json`. Paths go in `plugin_data/CinematicAPI/paths/`, cutscenes in `plugin_data/CinematicAPI/cutscenes/`.
- Files are read at start-up and with `/cinematic reload` (or `/cinematic path reload`, `/cinematic cutscene reload`). A broken file is skipped with an error in the console, e.g. *Could not load cutscene intro.json: Event #4: Unknown cutscene event type "titel". Valid types: …* or *Could not load camera path tour.json: Keyframe #3: "position" must be {"x":..,"y":..,"z":..} or [x, y, z]*.
- The file name is the name: a path, cutscene or replay is always played, saved and deleted by its file name, whatever `name` the JSON contains.
- A cutscene event that refers to a path by name looks it up when it runs; if the path does not exist, the console shows a warning (*Cutscene "…" references unknown path "…"*) and that event is skipped.

## Config changes have no effect

`config.yml` (timing, extra presets, custom presets, replay auto-save) is only read when the plugin is enabled. `/cinematic reload` reloads paths and cutscenes, not the config — restart the server.

## Players cannot skip a cutscene

Sneaking skips a cutscene only when it is `skippable` (default `true`). `/cinematic skip` needs `cinematic.command.skip` (everyone by default). Cutscenes started from PHP may have called `skippable(false)`.

## Sounds come from the wrong place

The `minecraft:free` preset (used by models and paths) hears the world from the **camera** position. Cutscene `sound` events are played at the camera, so they are always audible, but world sounds near the player may not be. Use the `cinematic:free_player_audio` preset to hear the world from the player instead: `withPreset(Presets::FREE_PLAYER_AUDIO)` on a model, `"preset": "cinematic:free_player_audio"` in a path file or model parameters.

## Replays

**Ghosts are missing.** Ghost entities are only shown to the viewers of the playback, and like normal entities only within the client's entity range. Missing ghosts are respawned every second; a viewer far away from the action should move closer (or use `follow`/`pov`/`orbit`). Viewers more than 128 blocks from the replay origin (or in another world) are teleported there when they start watching.

**Blocks flicker back to the real world.** Replayed blocks are client-side only. When a chunk is resent (moving far away and back, for example), the real blocks appear until the next resync: one second after the start, after every seek, when a viewer joins, or when a plugin calls `ReplayPlayer::resyncBlocks()`. `/cinematic replay skip 0` forces a seek to the current time.

**"World … of replay … is not available".** A replay plays in the world it was recorded in (by folder name). The world must exist on the server; only the blocks that changed during the recording are stored, the rest comes from the real world. To show a replay on another server, copy the world too.

**Does watching a replay change my world?** No. Blocks are sent to the viewers only; the server's world is not modified and ghosts are never saved.

**The recording is huge.** Record only what you need: `/cinematic replay record <name> <radius>` (or `around()` / `area()` in PHP), `entities(false)` for players only, `blocks(false)` without block changes, and a `maxDuration`.

## Static analysis cannot find CinematicAPI classes

Make the source visible to PHPStan in your own plugin, for example with `scanDirectories` (see [Installation](installation.md#ide-autocompletion-and-static-analysis)).

## FAQ

**Do players need a resource pack or a special client?** No. Everything uses vanilla Bedrock camera features; players only need the client version supported by the server.

**Can players move while a camera model runs?** Yes — models only control the view. Freeze them with a cutscene (`freeze`, on by default) or with `$player->setNoClientPredictions()`.

**Can several players watch the same thing?** Yes. Paths, models and cutscenes run per player (`Cinematic::playPath($path, ...$players)`), and a replay playback can have any number of viewers.

**Can I use CinematicAPI without writing PHP?** Yes: commands, `config.yml`, JSON files and the [web tools](web-tools.md) cover cameras, presets, models, paths, cutscenes and replays. Another plugin (NPCs, portals, menus) can start them by running `/cinematic …` commands from the console.

**Are 1.x plugins still supported?** Through the deprecated `CameraAPI` class. See [Migrating from 1.x](migration-from-1x.md).
