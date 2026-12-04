# Replays

The replay system records what happens in a world (or part of it) and plays it back later to any number of viewers. Recorded players and mobs are re-enacted by **ghost entities** that only the viewers can see, and recorded block changes are shown to the viewers only — **the real world is never modified**. While watching, viewers can pause, seek, change the speed and use free, follow, point-of-view, orbit or path cameras.

```
/cinematic replay record final 120
… play the match …
/cinematic replay stop final
/cinematic replay play final
/cinematic replay follow Steve
```

```php
use cinematic\Cinematic;

$recorder = Cinematic::record("bedwars-final", $arenaWorld)
	->around($arenaCenter, 80)  // only this area (default: the whole world)
	->maxDuration(15 * 60)      // stop automatically after 15 minutes
	->start();

$recorder->mark("Bed destroyed", ["team" => "red"]); // shows up on the replay timeline

$replay = $recorder->stop(); // saved to plugin_data/CinematicAPI/replays/bedwars-final.replay
Cinematic::watchReplay($replay, $player)->speed(2.0)->follow("Steve");
```

## What is recorded

| Recorded | Details |
| --- | --- |
| Players | Position and rotation every tick, skin, name tag, sneaking, sprinting, swimming, gliding, burning, invisibility, scale, held item, off-hand item and armour. Players in spectator mode are skipped by default. |
| Mobs and projectiles | Every `Living` entity and projectile in the area: position, rotation, name tag, burning, invisibility and scale; living entities also their armour and sneaking/sprinting/swimming/gliding flags. They are shown with their recorded entity type. |
| Animations | Arm swings, hurt and death animations, respawns. |
| Chat | Chat messages of recorded players. |
| Blocks | Changes caused by placing and breaking, explosions, fire, growth, melting, spreading, decay, liquids and buckets, structure growth (trees). Only block states are stored. |
| Markers | Labels added with `mark()`, with optional data. |

**Not recorded:** item entities, falling blocks, experience orbs, paintings and other non-living entities (except projectiles); mob variants (sheep colour, villager profession…); block entity contents (chest items, sign text); sounds and particles; inventories; block changes made directly by plugins with `World::setBlock()` without firing a block event.

A recording of the whole world records every recorded entity in it. Use `around()` or `area()` to keep files small.

## Recording

`Cinematic::record(string $name, World $world)` (or `Cinematic::replays()->record()`) returns a `cinematic\replay\ReplayRecorder`. The name must be a valid file name (letters, digits, `_`, `-`, `.`, max 64) and not already used by a running recording, otherwise an `InvalidArgumentException` is thrown. A recorder that was prepared under that name but never started is discarded. Configure the recorder, then call `start()`.

### Options (before `start()`)

Setting these after `start()` throws `LogicException` (*"Recording options must be set before start()"*).

| Method | Default | Description |
| --- | --- | --- |
| `area(?AxisAlignedBB $area)` | whole world | Only records inside this box. |
| `around(Vector3 $center, float $radius)` | | Only records inside a cube of `$radius` blocks around a point; also sets the origin. |
| `origin(?Vector3 $origin)` | area centre, else the first recorded player, else any player in the world, else the world spawn | Where viewers start when watching. |
| `players(Player ...$players)` | every player | Only records these players (other players are ignored). |
| `entities(bool $record = true)` | `true` | Whether mobs and projectiles are recorded. |
| `blocks(bool $record = true)` | `true` | Whether block changes are recorded. |
| `chat(bool $record = true)` | `true` | Whether chat messages of recorded players are recorded. |
| `spectators(bool $record = true)` | `false` | Whether players in spectator mode are recorded (off, so a camera operator stays invisible). |
| `filter(?Closure $filter)` | | `function(Entity $entity) : bool` — an extra condition an entity must meet. |

### Options (any time)

| Method | Description |
| --- | --- |
| `maxDuration(?float $seconds)` | Stops automatically after this many seconds; `null` = no limit. |
| `description(string $description)` | Stored in the replay. |
| `author(string $author)` | Stored in the replay. |
| `onStop(Closure $listener)` | `function(Replay $replay) : void`, called when the recording stops. |

### Control

| Method | Description |
| --- | --- |
| `start() : ReplayRecorder` | Starts recording. Throws `LogicException` if it was already started, the world is not loaded, or a plugin cancelled `ReplayRecordStartEvent`. |
| `pause()`, `resume()` | While paused nothing is recorded and the replay time does not advance. |
| `mark(string $label, array $data = [])` | Adds a marker at the current moment (data must be JSON-serializable). |
| `stop() : Replay` | Ends the recording and returns the replay. Fires `ReplayRecordStopEvent`, runs `onStop` listeners, then the manager caches it and (with auto-save) writes it to disk. Throws `LogicException` if it was never started. |
| `discard()` | Ends the recording without keeping anything. Also call it on a recorder you prepared but will not start, to free its name. |
| `isRecording()`, `isPaused()`, `getTick()`, `getElapsed()`, `getName()`, `getWorld()`, `getReplay()` | State. |
| `covers(Vector3 $position) : bool`, `isRecorded(Entity $entity) : bool` | Whether a position / entity is recorded. |

A recording also stops by itself when `maxDuration` is reached or its world unloads, and every running recording is stopped (and saved) when the server shuts down.

### Saving

With `replays.auto-save: true` (default, see [Configuration](configuration.md)) a stopped recording is written to `plugin_data/CinematicAPI/replays/<name>.replay`, replacing a file with the same name. Otherwise it is only kept in memory until `/cinematic reload` or a restart; save it with `Cinematic::replays()->save($replay)`.

## Watching

```php
use cinematic\Cinematic;
use cinematic\model\StopReason;
use cinematic\replay\ReplayPlayer;

$playback = Cinematic::watchReplay("bedwars-final", $player)
	->speed(2.0)
	->follow("Steve")
	->onMarker(fn(ReplayPlayer $p, string $label) => $p->speed(0.5))
	->onEnd(fn(ReplayPlayer $p, StopReason $reason) => $player->sendMessage("Replay over"));

$playback->seek(30); // jump to 0:30
$playback->pause();
```

`Cinematic::watchReplay(Replay|string $replay, Player ...$viewers)` (or `ReplayManager::play()`) loads the replay if needed, loads its world if it is not loaded, and starts a `cinematic\replay\ReplayPlayer`. It throws `InvalidArgumentException` when the replay does not exist (*Unknown replay "…"*) or its world is not available. Viewers already watching another replay leave it first. A plugin may cancel `ReplayPlaybackStartEvent`, so check `isRunning()` if that matters.

### What viewers experience

- Their gamemode and position are saved. A viewer in another world, or more than 128 blocks from the replay origin, is teleported 2 blocks above the origin.
- They are put in **spectator** mode, so they can fly through the scene.
- An action bar shows `Replay <name> | 0:42 / 3:10 | 1x` (plus *paused*).
- Recorded chat is shown as `[Replay] <Steve> message`; markers are shown as a tip `◆ label`.
- When they leave or the replay ends: the camera is reset, the real blocks are sent again, the gamemode is restored and they are teleported back.

### Options

| Method | Default | Description |
| --- | --- | --- |
| `speed(float $multiplier)` | 1.0 | Playback speed, clamped to 0.1–10 (`ReplayPlayer::MIN_SPEED`, `MAX_SPEED`). |
| `loop(bool $loop = true)` | off | Restart from the beginning at the end. |
| `spectatorMode(bool $spectator = true)` | on | Put viewers in spectator mode. Applies to current viewers immediately; turning it off gives them back the game mode they had before watching. |
| `showChat(bool $show = true)` | on | Show recorded chat. |
| `showHud(bool $show = true)` | on | Show the time / speed bar. |
| `restorePosition(bool $restore = true)` | on | Teleport viewers back when they stop watching. |
| `onEnd(Closure $listener)` | | `function(ReplayPlayer $playback, StopReason $reason) : void` |
| `onMarker(Closure $listener)` | | `function(ReplayPlayer $playback, string $label, array $data) : void`, when playback passes a marker. |

### Controls

| Method | Description |
| --- | --- |
| `pause()`, `resume()`, `togglePause()`, `isPaused()` | Pause. |
| `seek(float $seconds)`, `seekTick(int $tick)` | Jump to a time (the scene is rebuilt at that moment). |
| `skip(float $seconds)` | Jump forwards (positive) or backwards (negative). |
| `restart()` | Back to the beginning. |
| `stop(StopReason $reason = StopReason::STOPPED)` | Ends the playback for everyone. |
| `addViewer(Player $player)`, `removeViewer(Player $player)`, `getViewers()`, `isViewer(Player $player)` | Viewers can join and leave at any time. When the last viewer leaves, the playback stops. |
| `resyncBlocks()` | Sends every replayed block again (after a viewer reloaded chunks). |
| `getReplay()`, `getWorld()`, `getSpeed()`, `getTick()`, `getTime()`, `getDuration()`, `getProgress()`, `isRunning()` | State. |
| `getEntity(int\|string $actor)` | The ghost entity of an actor, while visible. |
| `getVisibleActors() : int[]` | Ids of the actors currently present. |
| `ReplayPlayer::formatTime(float $seconds) : string` | `"m:ss"`. |

### Camera modes

| Method | Camera |
| --- | --- |
| `freeCamera()` | Viewers fly freely (spectator). Default. |
| `follow(int\|string $actor, float $distance = 4.0, float $height = 2.0)` | [`FollowModel`](camera-models.md#followmodel) behind the actor's ghost. |
| `pov(int\|string $actor)` | [`PovModel`](camera-models.md#povmodel): through the actor's eyes. |
| `orbit(int\|string $actor, float $radius = 6.0, float $speed = 20.0)` | [`OrbitModel`](camera-models.md#orbitmodel) around the actor. |
| `playPath(CameraPath $path)` | Flies every viewer's camera along a [path](paths-and-keyframes.md) while the replay plays. |
| `getCameraMode() : string` | `"free"`, `"follow"`, `"pov"`, `"orbit"` or `"path"`. |

Actors are given by id or by name (case-insensitive; players are preferred over mobs with the same name). An unknown actor throws `InvalidArgumentException`. Follow, POV and orbit cameras are applied again automatically when the actor's ghost (re)appears, for example after a seek or a respawn.

### How playback works

- Ghosts (`ReplayHuman` for players and human NPCs, `ReplayMob` for everything else) are only spawned to the replay's viewers, have no physics, cannot be damaged and are never saved with the world. Ghosts that went missing (for example because a viewer moved away and back) are respawned every second.
- Replayed blocks are sent to the viewers as **client-side** block updates. The server still has the real blocks, so reloading chunks shows the real world until the next resync (blocks are resent 1 second after the start, after a seek and when a viewer joins; call `resyncBlocks()` for more).
- The playback stops with `StopReason::FINISHED` at the end (unless looping), `STOPPED` when stopped or when the last viewer leaves, `DISCONNECTED` when every viewer disconnected and `INVALID` when the replay's world is unloaded.

## Replay files

Replays are stored as gzip-compressed JSON (`.replay`). `Replay::encode()` / `Replay::decode()` read and write that format (`decode()` also accepts plain JSON). The format is described in [JSON Formats](json-formats.md#replays). The [replay viewer](web-tools.md) on the website opens these files.

## The `Replay` object

| Method | Description |
| --- | --- |
| `getName()`, `rename(string $name)` | Name. |
| `getWorld() : string` | World folder name. |
| `getOrigin() : Vector3` | Where viewers start. |
| `getRecordedAt() : int` | Unix timestamp. |
| `getAuthor()`, `getDescription()`, `describe(string $description)` | Metadata. |
| `getDurationTicks()`, `getDuration()` | Length in ticks / seconds (20 ticks per second, `Replay::TICKS_PER_SECOND`). |
| `getActors() : array<int, ReplayActor>`, `getActor(int $id)`, `findActor(int\|string $idOrName)` | Recorded actors. |
| `getMarkers()` | `list<array{tick: int, label: string, data: array}>`. |
| `getFrames()`, `getFrame(int $tick)`, `getFrameTicks()` | Recorded frames. |
| `getInitialBlocks()`, `hasInitialBlock(int $x, int $y, int $z)` | Blocks as they were before their first recorded change. |
| `toCameraPath(int\|string $actor, ?string $pathName = null, float $everySeconds = 0.5, ?float $eyeHeight = null) : CameraPath` | Turns an actor's movement into a camera path. |
| `toArray()`, `toJson()`, `Replay::fromArray()`, `Replay::fromJson()`, `encode()`, `Replay::decode()` | Conversion. Reading a replay of a newer format throws `InvalidArgumentException` (*"… update CinematicAPI"*). |

A `ReplayActor` has the read-only properties `id`, `kind` (`ReplayActor::KIND_PLAYER`, `KIND_HUMAN` or `KIND_ENTITY`), `entityType`, `name`, `width` and `height`, plus `isHuman()`.

### Turning a run into a camera path

`toCameraPath()` places a keyframe every `$everySeconds` along the actor's recorded movement (Catmull-Rom, looking where the actor looked, at eye height: 1.62 for humans, 85 % of the height for other entities). The path is named `<replay>_<actor>` by default and is not saved automatically.

```php
use cinematic\Cinematic;

$replay = Cinematic::replays()->load("parkour_record");
$path = $replay->toCameraPath("Steve", "parkour_line", 0.25);
Cinematic::paths()->save($path);
Cinematic::camera($player)->playPath($path);
```

Or in game: `/cinematic replay topath parkour_record Steve parkour_line 0.25`.

## `ReplayManager`

`Cinematic::replays()`:

| Method | Description |
| --- | --- |
| `record(string $name, World $world) : ReplayRecorder` | Prepares a recording. |
| `getRecorder(string $name)`, `isRecording(string $name)`, `getRecorders()`, `stopAllRecordings()` | Recordings. |
| `play(Replay\|string $replay, Player ...$viewers) : ReplayPlayer` | Starts a playback. |
| `getPlayback(Player $viewer)`, `isWatching(Player $viewer)`, `stopWatching(Player $viewer)`, `getPlaybacks()`, `stopAllPlaybacks()` | Playbacks. |
| `save(Replay $replay)` | Writes `<name>.replay`. |
| `load(string $name) : Replay` | Loads a saved replay (cached). Throws `InvalidArgumentException` if it does not exist or cannot be read. |
| `has(string $name)`, `delete(string $name)`, `getNames()` | Saved replays. |
| `clearCache()` | Forgets cached replays (`/cinematic reload` does this). |
| `setAutoSave(bool $autoSave)`, `isAutoSaving()` | Auto-save (initially from `config.yml`). |
| `getFile(string $name)`, `getDirectory()`, `ReplayManager::isValidName(string $name)` | Files (`ReplayManager::FILE_EXTENSION` is `.replay`). |
| `shutdown()` | Stops every playback and recording (called when the plugin is disabled). |

## Limitations

- Mob variants (colours, professions…), items held by mobs, block entity data, sounds and particles are not recorded.
- Replayed blocks are client-side only; a viewer who reloads chunks sees the real world until the next resync.
- Ghosts are only visible to viewers within normal entity view distance, like any entity.
- Very long recordings of busy areas produce large files; limit the area and the duration.
- Recording uses some CPU every tick (every recorded entity is checked each tick); prefer `around()` / `players()` on busy servers.

## Commands

See [Commands & Permissions](commands-and-permissions.md#replays) for every `/cinematic replay` sub-command, and [Events](events.md) for `ReplayRecordStartEvent`, `ReplayRecordStopEvent`, `ReplayPlaybackStartEvent` and `ReplayPlaybackEndEvent`.
