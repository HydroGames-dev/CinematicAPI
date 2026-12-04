# Paths & Keyframes

A **camera path** (`cinematic\path\CameraPath`) is an ordered list of **keyframes** — camera positions with a rotation or a look-at target — plus how the camera moves between them. Paths can be built in PHP, in the [in-game editor](path-editor.md), with the [web path editor](web-tools.md) or with generators, and saved as JSON in `plugin_data/CinematicAPI/paths/`.

```php
use cinematic\camera\Ease;
use cinematic\Cinematic;
use cinematic\path\CameraPath;
use cinematic\path\Interpolation;
use pocketmine\math\Vector3;

$castle = new Vector3(0, 70, 0);
$path = CameraPath::create("castle_intro")
	->interpolation(Interpolation::CATMULL_ROM)
	->lookingAt(new Vector3(0, 90, -40), $castle)                                   // start
	->lookingAt(new Vector3(30, 80, -10), $castle, duration: 4)                     // 4 seconds to get here
	->lookingAt(new Vector3(30, 70, 30), $castle, duration: 4, ease: Ease::OUT_SINE, hold: 1);

Cinematic::camera($player)->playPath($path);
Cinematic::paths()->save($path); // plugin_data/CinematicAPI/paths/castle_intro.json
```

```
/cinematic path play castle_intro
```

## Keyframes and timing

Every keyframe has these fields:

| Field | Default | Meaning |
| --- | --- | --- |
| `position` | | Camera position (world coordinates). |
| `yaw`, `pitch` | 0, 0 | Camera rotation, used when there is no `lookAt`. |
| `lookAt` | none | A point the camera looks at. When set, it replaces `yaw`/`pitch`. |
| `duration` | 2.0 | Seconds to travel **from the previous keyframe to this one**. Ignored for the first keyframe, except in looping paths (see below). |
| `hold` | 0.0 | Seconds the camera **stays** on this keyframe before moving on. |
| `ease` | `linear` | [Ease curve](easing.md) of the movement **arriving** at this keyframe. |
| `fov` | none | Field of view at this keyframe (degrees). `null` = unchanged. |
| `label` | `""` | A name for your own use (shown by `/cinematic path info`). |

Example: three keyframes A, B, C with `B.duration = 4`, `B.hold = 1`, `C.duration = 3`:

| Time | Camera |
| --- | --- |
| 0 s | at A |
| 0 → 4 s | travels A → B using B's ease |
| 4 → 5 s | holds on B |
| 5 → 8 s | travels B → C using C's ease |
| 8 s | at C — the path ends (total 8 s) |

A hold on the **first** keyframe delays the start; a hold on the **last** one keeps the camera there before the path ends.

### `Keyframe` API

```php
new Keyframe(Vector3 $position, float $yaw = 0.0, float $pitch = 0.0, ?Vector3 $lookAt = null, float $duration = 2.0, float $hold = 0.0, Ease $ease = Ease::LINEAR, ?float $fov = null, string $label = "")
```

| Method | Description |
| --- | --- |
| `Keyframe::at(Vector3 $position)` | A keyframe with every other value at its default. |
| `setPosition(Vector3 $position)`, `getPosition()` | Position. |
| `rotation(float $yaw, float $pitch)`, `getYaw()`, `getPitch()` | Rotation; the pitch is clamped to −90..90. |
| `lookAt(?Vector3 $target)`, `getLookAt()` | Look-at target (`null` removes it). |
| `getRotation() : Rotation` | Effective rotation: towards `lookAt` if set, otherwise yaw/pitch. |
| `duration(float $seconds)`, `getDuration()` | Travel time to this keyframe (negative values become 0). |
| `hold(float $seconds)`, `getHold()` | Time to stay here (negative values become 0). |
| `ease(Ease\|string $ease)`, `getEase()` | Ease of the arriving movement. |
| `fov(?float $fov)`, `getFov()` | Field of view. |
| `label(string $label)`, `getLabel()` | Label. |
| `translate(Vector3 $offset)` | Moves the position and the look-at point. |
| `copy()` | A copy. |
| `toArray()`, `Keyframe::fromArray(array $data)` | JSON conversion (also reads 1.x waypoints). |

```php
use cinematic\camera\Ease;
use cinematic\path\CameraPath;
use cinematic\path\Keyframe;
use pocketmine\math\Vector3;

$path = CameraPath::create("bridge")->add(
	Keyframe::at(new Vector3(10, 70, 10))->rotation(90, 10)->hold(1),
	Keyframe::at(new Vector3(-20, 75, 10))->rotation(90, 25)->duration(6)->ease(Ease::IN_OUT_SINE)->fov(50)->label("zoom"),
);
```

## Building a path

| Method | Description |
| --- | --- |
| `CameraPath::create(string $name = "path")` / `new CameraPath($name)` | An empty path. |
| `point(Vector3 $position, float $yaw = 0.0, float $pitch = 0.0, float $duration = 2.0, Ease\|string $ease = Ease::LINEAR, float $hold = 0.0)` | Adds a keyframe with an explicit rotation. |
| `lookingAt(Vector3 $position, Vector3 $lookAt, float $duration = 2.0, Ease\|string $ease = Ease::LINEAR, float $hold = 0.0)` | Adds a keyframe that looks at a point. |
| `add(Keyframe ...$keyframes)` | Appends keyframes. |
| `insert(int $index, Keyframe $keyframe)` | Inserts at an index (clamped to the valid range). |
| `remove(int $index) : ?Keyframe` | Removes and returns a keyframe. |
| `move(int $from, int $to)` | Moves a keyframe. |
| `clear()` | Removes every keyframe. |
| `getKeyframe(int $index)`, `getLastKeyframe()`, `getKeyframes()`, `count()`, `isEmpty()` | Access. |

### Path properties

| Method | Default | Description |
| --- | --- | --- |
| `getName()`, `rename(string $name)` | `"path"` | Name (also the file name when saved). |
| `interpolation(Interpolation\|string $interpolation)`, `getInterpolation()` | `CATMULL_ROM` | How the camera moves between keyframes. |
| `loop(bool $loop = true)`, `isLooping()` | `false` | Travel from the last keyframe back to the first and repeat. |
| `world(?string $world)`, `getWorld()` | `null` | World folder name the path was made for. Informational only (editor, `/cinematic path info`): a path plays in whatever world the viewer is in. |
| `preset(string $preset)`, `getPreset()` | `minecraft:free` | Camera preset used while playing. |
| `author(string $author)`, `getAuthor()` | `""` | Metadata. |
| `description(string $description)`, `getDescription()` | `""` | Metadata. |

## Interpolation

`cinematic\path\Interpolation`:

| Case | JSON value | Also accepted | Movement |
| --- | --- | --- | --- |
| `LINEAR` | `linear` | `line`, `straight` | Straight lines between keyframes. |
| `CATMULL_ROM` | `catmull_rom` | `catmull-rom`, `catmullrom`, `catmull`, `smooth`, `spline`, `curve` | A smooth curve passing through every keyframe (default). |
| `STEP` | `step` | `cut`, `cuts`, `none` | No movement: the camera stays on a keyframe until the next keyframe's arrival time, then cuts to it — like a shot list. |

`Interpolation::fromString()` parses these names; `next()` returns the next mode (used by the editor).

**Rotation between keyframes:**

- when **both** keyframes have a `lookAt`, the camera looks at a point moving from the first look-at target to the second;
- otherwise, with `catmull_rom`, yaw and pitch follow a smooth curve through the neighbouring keyframes' rotations;
- otherwise (`linear`), the rotation turns the short way from one keyframe to the next.

Yaw is always kept continuous, so the camera never spins the long way round.

**Field of view:** when at least one of the two keyframes has a `fov`, it is interpolated, using 70 (`CameraPath::DEFAULT_FOV`) for the keyframe that has none. When a path changed the FOV, it is reset when the playback stops.

## Looping

`loop(true)` adds a closing segment from the last keyframe back to the first. The **first keyframe's `duration`** is the travel time of that closing segment. Catmull-Rom curves wrap around smoothly, and the playback repeats until it is stopped. `PathPlayback::loop()` can override the path's setting for one playback.

```php
$orbit = CameraPath::create("tower_loop")->loop()
	->lookingAt(new Vector3(20, 90, 0), $tower, duration: 4)   // 4 s from the last keyframe back here
	->lookingAt(new Vector3(0, 90, 20), $tower, duration: 4)
	->lookingAt(new Vector3(-20, 90, 0), $tower, duration: 4)
	->lookingAt(new Vector3(0, 90, -20), $tower, duration: 4); // 16 s per lap
```

## Timing helpers

| Method | Description |
| --- | --- |
| `getDuration() : float` | Total playback time in seconds, including holds (one lap for looping paths). |
| `getKeyframeTimes() : list<float>` | Time at which the camera reaches each keyframe. |
| `getSegmentDuration(int $index) : float` | Duration of the segment leaving keyframe `$index`. |
| `getSegmentLength(int $index, int $resolution = 16) : float` | Approximate length in blocks of that segment (0 with `step`). |
| `getLength(int $resolution = 16) : float` | Approximate total length in blocks. |
| `setSpeed(float $blocksPerSecond)` | Recomputes every travel duration so the camera moves at a constant speed. Throws `InvalidArgumentException` if the speed is not positive. For `step` interpolation, which cuts instead of moving, the straight distance between keyframes is used. |
| `setTotalDuration(float $seconds)` | Scales the travel durations (not the holds) so the whole path lasts `$seconds`. |

```php
$path->setSpeed(6.0);          // 6 blocks per second everywhere
$path->setTotalDuration(20.0); // or: exactly 20 seconds
```

## Transformations and sampling

| Method | Description |
| --- | --- |
| `translate(Vector3 $offset)` | Moves the whole path (positions and look-at points). Handy to reuse a path in another arena. |
| `reversed() : CameraPath` | A copy travelling in the opposite direction (durations and eases follow the segments). |
| `copy(?string $name = null) : CameraPath` | A deep copy, optionally renamed. |
| `sample(float $time) : PathSample` | Where the camera is and where it looks at `$time` seconds. Throws `LogicException` on an empty path. |
| `sampleProgress(float $progress) : PathSample` | Same with 0..1 of the duration. |

A `PathSample` has the read-only properties `position` (`Vector3`), `rotation` (`Rotation`), `fov` (`?float`), `keyframe` (index of the keyframe the camera is at or leaving) and `segmentProgress` (eased 0..1, 0 while holding).

## Playing a path

```php
use cinematic\camera\Camera;
use cinematic\Cinematic;
use cinematic\path\Keyframe;
use cinematic\path\PlaybackMode;

$playback = Cinematic::camera($player)->playPath("castle_intro");            // smooth mode
$playback = Cinematic::camera($player)->playPath($path, PlaybackMode::KEYFRAME);
$playbacks = Cinematic::playPath("castle_intro", ...$players);                // one playback per player

$playback
	->speed(0.5)
	->onKeyframe(fn(Camera $c, int $index, Keyframe $k) => $c->getPlayer()->sendTip($k->getLabel()))
	->onFinish(fn(Camera $c) => $c->getPlayer()->sendMessage("The end"));
```

`playPath()` with a name throws `InvalidArgumentException` (*Unknown camera path "…"*) when the path does not exist. Playing an empty path throws `InvalidArgumentException` too.

A path is played by a `cinematic\path\PathPlayback`, which is a [camera model](camera-models.md): it replaces the running model, and `Camera::stop()`/`reset()` stop it.

### `PathPlayback` API

| Method | Default | Description |
| --- | --- | --- |
| `new PathPlayback(CameraPath $path, PlaybackMode $mode = PlaybackMode::SMOOTH)` | | Create it yourself and pass it to `Camera::play()`. |
| `speed(float $multiplier)` | `1.0` | 2.0 = twice as fast, 0.5 = slow motion (minimum 0.01). |
| `loop(?bool $loop = true)` | path setting | Overrides the path's loop setting; `null` uses the path's setting again. |
| `interval(int $ticks)` | `1` | Ticks between camera updates in smooth mode. |
| `clearOnFinish(bool $clear = true)` | `true` | Return the view to the player when the path ends. |
| `onStop(Closure $listener)` | | `function(Camera $camera, StopReason $reason) : void` |
| `onFinish(Closure $listener)` | | `function(Camera $camera) : void`, only when the path reached its end. |
| `onKeyframe(Closure $listener)` | | `function(Camera $camera, int $index, Keyframe $keyframe) : void`, whenever the camera reaches a keyframe (including the first one at the start, and again on every lap). |
| `pause()`, `resume()`, `isPaused()` | | Pauses the timeline. |
| `seek(float $seconds)` | | Jumps to a time (clamped to the path duration). Keyframe callbacks in between are not fired; the camera cuts to the new position. |
| `getPath()`, `getMode()`, `getSpeed()` | | Settings. |
| `getTime()`, `getProgress()`, `getLoopCount()`, `isRunning()` | | State: path seconds, 0..1, laps completed. |

`PathStartEvent` and `PathEndEvent` are fired for every playback ([Events](events.md)).

### Playback modes

`cinematic\path\PlaybackMode` decides how the path is sent to the client:

| Mode | Also accepted | How it works | Use it for |
| --- | --- | --- | --- |
| `SMOOTH` (`smooth`) | `server`, `sampled` | The server samples the path every `interval` ticks and the client interpolates between samples. Supports every interpolation, look-at targets, FOV, speed, pause and seek. | Everything (recommended, default). |
| `KEYFRAME` (`keyframe`) | `keyframes`, `native`, `ease` | One camera instruction per keyframe: when the camera leaves a keyframe, the client is told to ease to the next one with that keyframe's ease. Very few packets, but curves are flattened into straight lines and look-at targets are only exact at the keyframes. With `step` interpolation it cuts at each keyframe. After `seek()`, the camera waits at the new position until the next keyframe departure. | Many viewers, simple straight moves. |
| `SPLINE` (`spline`) | `client` | Experimental: the whole path is sent once as a native client-side camera spline (sent again on every lap), at the playback speed set when it is sent. Smoothest possible motion, but depends on client support and uses only the first keyframe's FOV; pause, seek and speed changes during playback only affect the server-side timeline (callbacks and end), not the client's motion. | Experiments. |

`PlaybackMode::fromString()` parses the names. In commands: `/cinematic path play <name> [player|@a] [mode] [speed]`.

The [path editor](web-tools.md) on the website previews each mode (the *Preview mode* setting): straight eased moves in keyframe mode, the client spline in spline mode. The model and cutscene builders preview `path` models and path events in their `mode` too.

## Storing paths (`PathManager`)

`Cinematic::paths()` returns the `cinematic\path\PathManager`, which keeps paths in `plugin_data/CinematicAPI/paths/<name>.json`.

| Method | Description |
| --- | --- |
| `save(CameraPath $path)` | Writes `<name>.json` and registers the path. Throws `InvalidArgumentException` for an invalid name. |
| `register(CameraPath $path)` | Makes a path available by name (commands, cutscenes, `playPath("name")`) without saving it. |
| `get(string $name) : ?CameraPath`, `has(string $name)` | Case-insensitive lookup. |
| `delete(string $name) : bool` | Forgets the path and deletes its file. |
| `reload() : int` | Re-reads every JSON file (returns the number loaded). Paths registered from code are kept. |
| `getNames()`, `all()`, `count()` | Listing. |
| `getFile(string $name)`, `getDirectory()` | File locations. |
| `PathManager::isValidName(string $name)` | Letters, digits, `_`, `-` and `.`, 1–64 characters. |

When a file is loaded, **the file name is the path name** (a different `name` inside the JSON is replaced), so saving and deleting by name always hit that file. Files that cannot be loaded are reported in the console and skipped. `reload()` forgets paths whose file was deleted and keeps the ones registered from code. `delete()` ignores letter case.

The objects returned by `get()` are shared: copy a path (`copy()`) before changing it if other code may play it.

## Generators

`cinematic\path\PathGenerator` builds common paths procedurally. The results are normal `CameraPath` objects: they are **not saved** automatically.

| Method | Result |
| --- | --- |
| `orbit(string $name, Vector3 $center, float $radius = 10.0, float $height = 5.0, float $duration = 12.0, int $points = 12, float $degrees = 360.0, float $startAngle = 0.0, float $lookHeight = 0.0)` | A circle around a point, looking at it (at `lookHeight` above the centre). `points` ≥ 3. `degrees` ≥ 360 makes a looping path; less makes an arc. Angle 0 = south, 90 = west. Catmull-Rom. |
| `spiral(string $name, Vector3 $center, float $fromRadius, float $toRadius, float $fromHeight, float $toHeight, float $turns = 1.0, float $duration = 15.0, int $pointsPerTurn = 12, float $startAngle = 0.0)` | An orbit that changes radius and height while turning — a classic reveal. Catmull-Rom. |
| `line(string $name, Vector3 $from, Vector3 $to, ?Vector3 $lookAt = null, float $duration = 5.0, Ease $ease = Ease::IN_OUT_SINE)` | A straight move (dolly / fly-by). Without `$lookAt` the camera faces the direction of travel. Linear. |
| `figureEight(string $name, Vector3 $center, float $radius = 12.0, float $height = 6.0, float $duration = 16.0, int $points = 16)` | A looping figure-eight around a point. `points` ≥ 8. |
| `crane(string $name, Vector3 $base, float $fromHeight, float $toHeight, float $duration = 6.0, float $backOffset = 6.0)` | Rises (or descends) `backOffset` blocks south of the base while looking at it. |

```php
use cinematic\Cinematic;
use cinematic\path\PathGenerator;

$path = PathGenerator::orbit("arena_orbit", $center, radius: 25, height: 12, duration: 20);
$path->world($player->getWorld()->getFolderName())->author($player->getName());
Cinematic::paths()->save($path);
Cinematic::camera($player)->playPath($path);
```

The same generators are available as `/cinematic path generate <generator> <name> key=value…` (which also saves the path) and in the [web path editor](web-tools.md). See [Commands & Permissions](commands-and-permissions.md) for their parameters.

## Native spline export (experimental)

| Method | Description |
| --- | --- |
| `toSplineInstruction(Ease $ease = Ease::LINEAR, float $speed = 1.0) : CameraSplineInstruction` | The path as a client-side spline instruction (used by the `spline` playback mode). `$speed` divides the key times (2.0 = in half the time). Yaws are unwrapped so turns across north take the short way. |
| `toSplineDefinition() : CameraSplineDefinition` | The path as a named spline definition, for `Camera::sendSplineDefinitions()`. |

## JSON

`toArray()`, `toJson(bool $pretty = true)`, `CameraPath::fromArray(array $data, string $fallbackName = "path")` and `CameraPath::fromJson(string $json, string $fallbackName = "path")` convert paths. `fromJson()` throws `InvalidArgumentException` for malformed data. 1.x waypoint lists are read too (as linear paths).

```json
{
    "format": "cinematic:path",
    "version": 2,
    "name": "castle_intro",
    "interpolation": "catmull_rom",
    "loop": false,
    "preset": "minecraft:free",
    "world": "world",
    "meta": {"author": "Steve", "description": "Intro flight"},
    "keyframes": [
        {"position": {"x": 0, "y": 90, "z": -40}, "yaw": 0, "pitch": 0, "duration": 2, "hold": 0, "ease": "linear", "lookAt": {"x": 0, "y": 70, "z": 0}},
        {"position": {"x": 30, "y": 80, "z": -10}, "yaw": 0, "pitch": 0, "duration": 4, "hold": 0, "ease": "linear", "lookAt": {"x": 0, "y": 70, "z": 0}},
        {"position": {"x": 30, "y": 70, "z": 30}, "yaw": 0, "pitch": 0, "duration": 4, "hold": 1, "ease": "out_sine", "lookAt": {"x": 0, "y": 70, "z": 0}, "fov": 60, "label": "finale"}
    ]
}
```

Every field is described in [JSON Formats](json-formats.md#camera-paths).

## Commands

```
/cinematic path list
/cinematic path play <name> [player|@a] [mode] [speed]
/cinematic path info <name>
/cinematic path copy <name> <new name>
/cinematic path reverse <name> <new name>
/cinematic path delete <name>
/cinematic path generate <generator> <name> [key=value...]
/cinematic path reload
/cinematic editor <name>
```

See [Commands & Permissions](commands-and-permissions.md) and [In-game Path Editor](path-editor.md).
