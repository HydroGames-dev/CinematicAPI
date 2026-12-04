# Camera Models

A **camera model** is a camera behaviour that the server runs every tick: orbiting a point, following an entity, sliding along a track, playing a path… Models are the building blocks of most cinematics. A camera runs **one model at a time**; starting another one replaces it.

```php
use cinematic\Cinematic;
use cinematic\model\OrbitModel;

Cinematic::camera($player)->play(OrbitModel::around($statue)->radius(12)->height(6)->speed(15)->revolutions(1));
```

Server owners use the same models with `/cinematic model <type> key=value…` and in cutscene JSON files (`"type": "model"`); see the [factory section](#using-models-from-commands-and-json) of each model below.

## How models work

Most models extend `cinematic\model\BaseModel`:

1. When the model starts, the first shot is sent as a **cut** (the camera jumps to the starting position).
2. Every `interval` ticks (default 1), the model computes where the camera should be a moment later and sends it with a short **linear ease** of `interval × 0.05` seconds, so the client interpolates smoothly between updates.
3. When a `duration` is set, the model finishes after that many seconds. Without a duration it runs until it is stopped or replaced.
4. When it finishes by itself, the camera returns to the player (unless `clearOnFinish(false)`).

Time advances with real time or with server ticks depending on `camera.timing` in [`config.yml`](configuration.md).

Models that follow an entity stop by themselves when the entity despawns, is closed or dies. They stop with `StopReason::INVALID`, so `onStop` listeners run but `onFinish` listeners do not.

## Common options

Every `BaseModel` has these fluent methods:

| Method | Default | Description |
| --- | --- | --- |
| `duration(?float $seconds)` | `null` (forever) | Stops the model automatically after this many seconds. |
| `interval(int $ticks)` | `1` | Ticks between camera updates. 1 is the smoothest; higher values send fewer packets (minimum 1). |
| `clearOnFinish(bool $clear = true)` | `true` | Return the view to the player when the model finishes by itself. |
| `withPreset(string $preset)` | `minecraft:free` | Camera preset used for the shots (for example `cinematic:free_player_audio`). |
| `onStop(Closure $listener)` | | `function(Camera $camera, StopReason $reason) : void`, called once when the model stops for any reason. |
| `onFinish(Closure $listener)` | | `function(Camera $camera) : void`, called only when the model reached its end (`StopReason::FINISHED`). |

Getters: `getDuration()`, `getElapsed()` (seconds), `isRunning()`, `getProgress()` (0..1 when a duration is set, otherwise 0), `shouldClearOnFinish()`, `getName()`.

### Stop reasons

`cinematic\model\StopReason` tells listeners why something stopped:

| Case | Meaning |
| --- | --- |
| `FINISHED` | It reached its end (also used when a followed entity disappears or the model throws an exception). |
| `STOPPED` | Code or a command stopped it. |
| `REPLACED` | Another model was started on the same camera. |
| `SKIPPED` | The viewer skipped it (cutscenes). |
| `DISCONNECTED` | The viewer left the server. |
| `INVALID` | Something it depended on disappeared: the followed entity despawned, died or was closed, or the replay's world was unloaded. Also used when a model throws an error. Like `FINISHED`, the view goes back to the player unless the model has `clearOnFinish(false)`. |

### Anchors: points and entities

Parameters typed `Vector3|Entity|Anchor` accept a fixed position or an entity that is followed while it moves. A `cinematic\model\Anchor` gives full control:

| Method | Description |
| --- | --- |
| `Anchor::of(Vector3\|Entity\|Anchor $value)` | Converts a value; an entity is used at **eye level**. |
| `Anchor::point(Vector3 $point)` | A fixed point. |
| `Anchor::entity(Entity $entity, ?Vector3 $offset = null, bool $eyeLevel = true)` | An entity, at its eyes or (`$eyeLevel = false`) its feet, plus an offset. |
| `withOffset(Vector3 $offset)` | Copy with another offset. |
| `resolve() : Vector3` | Current world position. |
| `isValid() : bool` | `false` once the entity is closed, flagged for despawn or dead. |
| `getEntity()`, `isEntity()`, `getOffset()`, `getYaw()`, `getPitch()` | Accessors (yaw/pitch are 0 for points). |

```php
use cinematic\model\Anchor;
use cinematic\model\OrbitModel;
use pocketmine\math\Vector3;

OrbitModel::around(Anchor::entity($boss, new Vector3(0, 2, 0), eyeLevel: false)); // 2 blocks above the boss's feet
```

## Using models from commands and JSON

`ModelFactory` creates models from a **type name** and a map of parameters. The [Model Factory](model-factory.md) page explains entity references (`@self`, `@player:Name`, `@entity:ID`) and positions in detail. In short:

- positions: `[x, y, z]` or `{"x": 0, "y": 64, "z": 0}` in JSON; `x,y,z`, `~,~5,~` or `here` in commands;
- entities: `"@self"` (the viewer), `"@player:Steve"`, `"Steve"`, `"@entity:42"`;
- parameters that accept "a position or an entity" (marked *anchor* below) use an entity when given a string and a position when given coordinates. When omitted they default to the viewer.

Parameters shared by every model type:

| Parameter | Applies |
| --- | --- |
| `duration` | `duration()` |
| `interval` | `interval()` |
| `preset` | `withPreset()` |
| `clear_on_finish` | `clearOnFinish()` |

(`path` models only accept `interval` and `clear_on_finish`.)

```
/cinematic models
/cinematic model orbit center=here radius=8 speed=30 duration=10
/cinematic model follow entity=@player:Steve distance=6 for=@a
```

```json
{"time": 2, "type": "model", "model": "orbit", "params": {"center": "@self", "radius": 8, "duration": 6}}
```

```php
Cinematic::playModel("orbit", ["center" => "@self", "radius" => 8, "duration" => 6], $player);
```

## Model reference

| Class | Factory type | Aliases | Summary |
| --- | --- | --- | --- |
| [`FixedModel`](#fixedmodel) | `fixed` | `static` | Static camera |
| [`TargetModel`](#targetmodel) | `target` | `track`, `lookat` | Stationary camera aiming at a target |
| [`OrbitModel`](#orbitmodel) | `orbit` | `circle`, `turntable` | Circles around a point or entity |
| [`SpiralModel`](#spiralmodel) | `spiral` | `helix` | Orbit with changing radius and height |
| [`FollowModel`](#followmodel) | `follow` | `chase`, `third_person` | Chase camera behind an entity |
| [`ShoulderModel`](#shouldermodel) | `shoulder` | `over_shoulder` | Over-the-shoulder camera |
| [`FixedAngleModel`](#fixedanglemodel) | `fixed_angle` | | Follows from a constant angle |
| [`TopDownModel`](#topdownmodel) | `topdown` | `top_down`, `birdseye` | Bird's-eye view |
| [`IsometricModel`](#isometricmodel) | `isometric` | `iso` | Isometric view |
| [`SideScrollerModel`](#sidescrollermodel) | `sidescroller` | `side_scroller`, `2d` | 2D platformer view |
| [`PovModel`](#povmodel) | `pov` | `spectate`, `first_person` | Through another entity's eyes |
| [`DollyModel`](#dollymodel) | `dolly` | `track_shot`, `slide` | Straight move between two points |
| [`CraneModel`](#cranemodel) | `crane` | `jib`, `pedestal` | Vertical rise or descent |
| [`EntityAttachModel`](#entityattachmodel) | `attach` | `entity_attach`, `mount` | Client-side attachment to an entity |
| [`SequenceModel`](#sequencemodel) | — | | Several models one after another |
| [`PathPlayback`](#pathplayback) | `path` | `spline` | Plays a camera path |

All classes are in the `cinematic\model` namespace, except `PathPlayback` (`cinematic\path`).

---

## FixedModel

A static camera: one position, one direction. Useful as a "shot" inside sequences and cutscenes. It sends a single shot and then holds it until its duration ends.

```php
use cinematic\model\FixedModel;

$camera->play(FixedModel::at($position)->lookAt($statue)->duration(5));
$camera->play(FixedModel::at($position)->rotation(yaw: 90, pitch: 20));
```

| Method | Default | Description |
| --- | --- | --- |
| `FixedModel::at(Vector3 $position)` | | Creates the model. |
| `lookAt(Vector3 $target)` | — | Looks at a point. |
| `rotation(float $yaw, float $pitch)` | the camera's current rotation | Explicit rotation (used when there is no `lookAt`). |

**Factory** `fixed` (alias `static`):

| Parameter | Default | |
| --- | --- | --- |
| `position` | viewer's eye position | |
| `look_at` | — | position |
| `yaw`, `pitch` | — | When at least one is given, the other defaults to 0. Ignored when `look_at` is set. |

```
/cinematic model fixed position=~,~10,~ look_at=0,64,0 duration=5
```

## TargetModel

A camera standing still that turns to keep a target in view, like a security camera or a sports broadcast camera.

```php
use cinematic\model\TargetModel;
use pocketmine\math\Vector3;

$camera->play(TargetModel::from(new Vector3(0, 80, 0))->target($runner)->smoothing(6));
```

| Method | Default | Description |
| --- | --- | --- |
| `TargetModel::from(Vector3 $position)` | | Camera position. |
| `target(Vector3\|Entity\|Anchor $target)` | **required** | What to look at (entities at eye level). Starting the model without a target throws `LogicException`. |
| `position(Vector3 $position)` | | Moves the camera. |
| `smoothing(float $sharpness)` | `0` (instant) | Delays the rotation like a human operator; 4–10 looks cinematic. |

`Camera::track(Vector3 $position, Entity|Vector3 $target)` is a shortcut.

**Factory** `target` (aliases `track`, `lookat`): `position` (default: viewer's eyes), `target` (anchor, default: viewer), `smoothing`.

```
/cinematic model target position=~5,~3,~5 target=@player:Steve smoothing=6
```

## OrbitModel

Circles around a point or an entity while looking at it. An entity is followed while it moves.

```php
use cinematic\model\OrbitModel;

// one slow revolution around the spawn statue
$camera->play(OrbitModel::around($statue)->radius(12)->height(6)->speed(15)->revolutions(1));

// keep circling a moving player
$camera->play(OrbitModel::around($player)->radius(5)->speed(30));
```

| Method | Default | Description |
| --- | --- | --- |
| `OrbitModel::around(Vector3\|Entity\|Anchor $center)` | | Centre (entities at eye level). |
| `radius(float $radius)` | `6` | Distance from the centre in blocks. |
| `height(float $height)` | `3` | Height above the centre in blocks. |
| `speed(float $degreesPerSecond)` | `20` | Degrees per second. The sign sets the direction (see below). |
| `clockwise(bool $clockwise = true)` | | Keeps the speed but sets the direction: positive for clockwise (`true`), negative for counter-clockwise (`false`). |
| `startAngle(?float $degrees)` | `null` | Starting angle: 0 = south of the centre, 90 = west, 180 = north, 270 = east. `null` starts on the side where the camera currently is, so the transition is seamless. Read when the model starts. |
| `lookOffset(float $y)` | `0` | Vertical offset of the point looked at (e.g. 1.5 to look at a statue's head). |
| `revolutions(float $turns)` | | Sets the duration to `360 × turns / |speed|`. Call it **after** `speed()`; throws `LogicException` when the speed is 0. |

**Direction:** with a positive speed (the default) the angle grows, so the camera moves south → west → north → east around the centre, the same way yaw grows when you turn right. That is **clockwise** seen from above with north at the top, as on a map. A negative speed (or `clockwise(false)`) goes counter-clockwise: south → east → north → west.

`Camera::orbit(Vector3|Entity $center, float $radius = 6.0, float $height = 3.0, float $speed = 20.0)` is a shortcut.

**Factory** `orbit` (aliases `circle`, `turntable`):

| Parameter | Default |
| --- | --- |
| `center` | anchor, default: the viewer |
| `radius`, `height`, `speed` | 6, 3, 20 |
| `clockwise` | — (boolean) |
| `look_offset` | 0 |
| `revolutions` | — (applied after `speed`) |
| `start_angle` | current camera side |

```
/cinematic model orbit center=@self radius=6 height=2 speed=-25 revolutions=2
```

## SpiralModel

An orbit whose radius and height change over time — the classic "reveal" shot. Extends `OrbitModel`, so every orbit option works too.

```php
use cinematic\camera\Ease;
use cinematic\model\SpiralModel;

$camera->play(
	SpiralModel::around($castle)
		->radiusRange(8, 30)
		->heightRange(2, 25)
		->speed(25)
		->duration(12)
		->ease(Ease::IN_OUT_SINE)
);
```

| Method | Default | Description |
| --- | --- | --- |
| `radiusRange(float $from, float $to)` | from = orbit radius (6), to = 12 | Radius at the start and at the end. |
| `heightRange(float $from, float $to)` | from = orbit height (3), to = 12 | Height at the start and at the end. |
| `ease(Ease $ease)` | `IN_OUT_SINE` | Easing of the radius/height change. |
| duration | **10 s** when not set | A spiral always has a duration. |

**Factory** `spiral` (alias `helix`): every orbit parameter, plus

| Parameter | Default |
| --- | --- |
| `radius_from`, `radius_to` | a missing end keeps the default: `radius` (6) and 12 |
| `height_from`, `height_to` | a missing end keeps the default: `height` (3) and 12 |
| `ease` | `in_out_sine` |

```
/cinematic model spiral center=here radius_from=3 radius_to=20 height_from=1 height_to=15 speed=30 duration=12
```

## FollowModel

Chase camera: stays behind an entity and turns with it, with smoothing for a "drone" feel.

```php
use cinematic\model\FollowModel;

$camera->play(FollowModel::behind($racer)->distance(6)->height(2.5)->smoothing(5));
```

| Method | Default | Description |
| --- | --- | --- |
| `FollowModel::behind(Entity $entity)` | | The entity (measured from its feet). |
| `distance(float $blocks)` | `5` | Horizontal distance behind the entity. Negative values put the camera in front. |
| `height(float $blocks)` | `2` | Height above the entity's feet. |
| `side(float $blocks)` | `0` | Sideways offset; positive = to the entity's right. |
| `lookHeight(?float $blocks)` | entity's eye height | Height above the feet that the camera aims at (`0` = the feet). `null` means "eye height". |
| `smoothing(float $sharpness)` | `8` | Position smoothing; 0 = rigid, 3–10 = smooth. |
| `fixedYaw(?float $yaw)` | `null` | Use a fixed direction instead of turning with the entity. |

`Camera::follow(Entity $entity, float $distance = 5.0, float $height = 2.0)` is a shortcut.

**Factory** `follow` (aliases `chase`, `third_person`): `entity` (default: viewer), `distance`, `height`, `side`, `look_height`, `smoothing`, `fixed_yaw`.

```
/cinematic model follow entity=@player:Steve distance=6 height=3 smoothing=4 for=@a
```

## ShoulderModel

Over-the-shoulder camera: behind and slightly to the side of an entity, looking where the entity looks (it aims 32 blocks ahead along the entity's view, so the direction matches the crosshair). Typical for dialogue scenes and action games.

```php
use cinematic\model\ShoulderModel;

$camera->play(ShoulderModel::of($player)->side(0.8)->distance(2.5));
```

| Method | Default | Description |
| --- | --- | --- |
| `ShoulderModel::of(Entity $entity)` | | The entity (measured from its eyes). |
| `distance(float $blocks)` | `2.5` | Distance behind the eyes, along the view direction. |
| `side(float $blocks)` | `0.8` | Positive = right shoulder, negative = left shoulder. |
| `height(float $blocks)` | `0.2` | Height relative to the eyes. |
| `smoothing(float $sharpness)` | `12` | Position smoothing. |

**Factory** `shoulder` (alias `over_shoulder`): `entity` (default: viewer), `distance`, `side`, `height`, `smoothing`.

```
/cinematic model shoulder side=-0.8
```

## FixedAngleModel

Follows a target from a fixed viewing angle — the camera never rotates. It is the base of `TopDownModel`, `IsometricModel` and `SideScrollerModel`, and can be used directly for any angle.

```php
use cinematic\model\FixedAngleModel;

$camera->play(FixedAngleModel::following($player)->angle(yaw: 30, pitch: 50)->distance(14));
```

| Method | Default | Description |
| --- | --- | --- |
| `FixedAngleModel::following(Vector3\|Entity\|Anchor $target)` | | Target; entities are followed at their **feet**. |
| `angle(float $yaw, float $pitch)` | yaw 0, pitch 45 | Viewing direction: the camera looks along this yaw/pitch at the target. |
| `distance(float $blocks)` | `12` | Distance from the target. |
| `smoothing(float $sharpness)` | `6` | Position smoothing. |
| `lockY(?float $y)` | `null` | Keeps the camera at a fixed Y instead of following the target vertically. |

**Factory** `fixed_angle`, and the same parameters for `topdown`, `isometric` and `sidescroller`:

| Parameter | Default |
| --- | --- |
| `target` | anchor, default: the viewer |
| `yaw`, `pitch` | the model's defaults (a missing half keeps the default, e.g. `topdown` with only `yaw` still looks straight down) |
| `distance`, `smoothing` | the model's defaults |
| `lock_y` | — |

## TopDownModel

Bird's-eye camera looking straight down on a target. Great for minigame overviews and RTS views. A `FixedAngleModel` with yaw **180** (north is "up" on screen), pitch **89.9** (exactly 90 makes the yaw meaningless on some clients) and distance **18**.

```php
use cinematic\model\TopDownModel;

$camera->play(TopDownModel::following($player)->distance(20));
$camera->play(TopDownModel::following($arenaCenter)->angle(yaw: 0, pitch: 70)->distance(40));
```

**Factory** `topdown` (aliases `top_down`, `birdseye`).

```
/cinematic model topdown distance=30
```

## IsometricModel

Classic isometric (Diablo-like) view: a `FixedAngleModel` with yaw **225** (looking north-east), pitch **35.264** and distance **16**.

```php
use cinematic\model\IsometricModel;

$camera->play(IsometricModel::following($player)->distance(16));
```

**Factory** `isometric` (alias `iso`).

## SideScrollerModel

2D platformer camera that watches the target from the side: a `FixedAngleModel` with yaw **180**, pitch **5**, distance **14** and smoothing **8**. Combine it with `lockY()` for a fixed level height.

```php
use cinematic\model\SideScrollerModel;

// camera on the south side looking north, level fixed at y=70
$camera->play(SideScrollerModel::following($player)->angle(yaw: 180, pitch: 5)->distance(14)->lockY(70));
```

**Factory** `sidescroller` (aliases `side_scroller`, `2d`).

```
/cinematic model sidescroller lock_y=70
```

## PovModel

Point-of-view camera: see exactly what another entity sees. Perfect for spectator modes, replays and kill-cams.

```php
use cinematic\model\PovModel;

$camera->play(PovModel::of($target));               // first person
$camera->play(PovModel::of($target)->behind(3.0));  // pulled back slightly
```

| Method | Default | Description |
| --- | --- | --- |
| `PovModel::of(Entity $entity)` | | The entity (at its eyes). |
| `behind(float $blocks)` | `0` | Pulls the camera back along the view direction. |
| `offset(Vector3 $offset)` | `(0, 0, 0)` | World-space offset added to the eye position. |
| `getEntity() : ?Entity` | | The watched entity. |

`Camera::spectate(Entity $entity)` is a shortcut.

**Factory** `pov` (aliases `spectate`, `first_person`): `entity` (default: viewer), `behind`, `offset` (position).

```
/cinematic model pov entity=@player:Steve behind=2
```

## DollyModel

Moves the camera along a straight track, optionally keeping a subject in frame — a tracking shot, or a "fly-by".

```php
use cinematic\camera\Ease;
use cinematic\math\Rotation;
use cinematic\model\DollyModel;

$camera->play(DollyModel::between($start, $end)->lookAt($statue)->duration(6)->ease(Ease::IN_OUT_SINE));

// from wherever the camera is now, turning from its current rotation to yaw 90
$camera->play(DollyModel::to($end)->rotations(null, new Rotation(90, 10))->duration(4));
```

| Method | Default | Description |
| --- | --- | --- |
| `DollyModel::between(?Vector3 $from, Vector3 $to)` | | Track. `$from = null` starts from the current camera position. |
| `DollyModel::to(Vector3 $to)` | | Same as `between(null, $to)`. |
| `lookAt(Vector3\|Entity\|Anchor\|null $target)` | `null` | Keeps a point or entity in frame during the move. |
| `rotations(?Rotation $from, Rotation $to)` | current rotation, kept | Rotations to interpolate between when there is no look-at target. `$from = null` = current camera rotation. |
| `ease(Ease $ease)` | `IN_OUT_SINE` | Easing of the move. |
| duration | **5 s** | Dolly models have a duration by default. |

**Factory** `dolly` (aliases `track_shot`, `slide`):

| Parameter | Default |
| --- | --- |
| `from` | current camera position |
| `to` | **required** |
| `look_at` | — (anchor: position or entity reference) |
| `ease` | `in_out_sine` |
| `from_rotation`, `to_rotation` | `[yaw, pitch]` or `{"yaw", "pitch"}`; `from_rotation` is only used together with `to_rotation` |

```
/cinematic model dolly to=~10,~5,~10 look_at=here duration=5 ease=out_cubic
/cinematic model dolly from=0,80,0 to=40,80,0 to_rotation=90,20 duration=8
```

## CraneModel

Vertical camera move (crane / pedestal shot): rises or descends above a base point while keeping a subject in frame. Extends `DollyModel` (same options, 5 s default duration).

```php
use cinematic\model\CraneModel;

// rise from 2 to 30 blocks above the gate while looking at it
$camera->play(CraneModel::rise($gate, 2, 30)->lookAt($gate)->duration(8));
```

| Method | Description |
| --- | --- |
| `CraneModel::rise(Vector3 $base, float $fromHeight, float $toHeight)` | Moves from `base + fromHeight` to `base + toHeight`. |

**Factory** `crane` (aliases `jib`, `pedestal`): `base` (default: viewer's eyes), `from_height` (0), `to_height` (10), `look_at`, `ease`.

```
/cinematic model crane base=~,~,~ from_height=1 to_height=25 look_at=here duration=8
```

## EntityAttachModel

Uses the client's **native** entity attachment: the camera behaves exactly like the player's own third-person (or orbit) camera, but around another entity — with full client-side smoothness and collision. The server sends nothing while it runs.

```php
use cinematic\camera\preset\Preset;
use cinematic\model\EntityAttachModel;

// third-person view of a boss while the player keeps control of their own character
$camera->play(EntityAttachModel::to($boss)->preset(Preset::FOLLOW_ORBIT)->duration(10));
```

| Method | Default | Description |
| --- | --- | --- |
| `EntityAttachModel::to(Entity $entity)` | | The entity. |
| `preset(string $preset)` | `minecraft:third_person` | Preset used while attached: `third_person`, `third_person_front`, `follow_orbit` or a custom one. |
| `entityOffset(?Vector3 $offset)` | `null` | Pivot offset. |
| `lockOn(bool $lockOn = true)` | off | Also make the camera target (look at) the entity — useful with `follow_orbit`. |

The camera is detached when the model stops.

**Factory** `attach` (aliases `entity_attach`, `mount`): `entity` (default: viewer), `attach_preset`, `lock_on`, `entity_offset` (position).

```
/cinematic model attach entity=@entity:57 attach_preset=minecraft:follow_orbit lock_on=true duration=10
```

## SequenceModel

Plays several models one after another. Every model except possibly the last needs a duration (or must finish by itself). Each model starts with a cut.

```php
use cinematic\model\DollyModel;
use cinematic\model\FixedModel;
use cinematic\model\OrbitModel;
use cinematic\model\SequenceModel;

$camera->play(SequenceModel::of(
	FixedModel::at($a)->lookAt($gate)->duration(3),
	DollyModel::between($a, $b)->lookAt($gate)->duration(5),
	OrbitModel::around($gate)->radius(10)->revolutions(1),
)->loop());
```

| Method | Default | Description |
| --- | --- | --- |
| `SequenceModel::of(CameraModel ...$models)` | | At least one model (`InvalidArgumentException` otherwise). |
| `then(CameraModel $model)` | | Appends a model. |
| `loop(bool $loop = true)` | off | Starts again from the first model after the last one. |
| `clearOnFinish(bool $clear = true)` | `true` | Return the view to the player at the end. |
| `onStop(Closure $listener)` | | `function(Camera $camera, StopReason $reason) : void`. |
| `getCurrent() : CameraModel`, `getIndex() : int` | | The running model. |

Each child receives `FINISHED` when it ends; the `onStop` listeners of the sequence receive the final reason. `SequenceModel` has no factory type and no `onFinish()` (use `onStop()` and check `StopReason::FINISHED`). Its children are shared objects: in a cutscene played to several viewers, pass a closure that builds a new sequence per viewer (see [Cutscenes](cutscenes.md)).

## PathPlayback

Plays a [camera path](paths-and-keyframes.md) as a model. Usually created with `Camera::playPath()` or `Cinematic::playPath()`:

```php
use cinematic\camera\Camera;
use cinematic\Cinematic;
use cinematic\path\Keyframe;
use cinematic\path\PathPlayback;
use cinematic\path\PlaybackMode;

$playback = Cinematic::camera($player)->play(
	(new PathPlayback($path, PlaybackMode::SMOOTH))
		->speed(1.5)
		->onKeyframe(fn(Camera $c, int $i, Keyframe $k) => $c->getPlayer()->sendTip("Shot " . ($i + 1)))
		->onFinish(fn(Camera $c) => $c->getPlayer()->sendMessage("Done!"))
);
```

All its methods (speed, loop, pause, seek, callbacks…) are described in [Paths & Keyframes](paths-and-keyframes.md#playing-a-path).

**Factory** `path` (alias `spline`):

| Parameter | Default |
| --- | --- |
| `path` (or `name`) | **required**: name of a saved path |
| `mode` | `smooth` (`keyframe`, `spline`) |
| `speed` | 1.0 |
| `loop` | the path's own setting |
| `interval`, `clear_on_finish` | 1, true |

```
/cinematic model path path=castle_flyover speed=0.5
```

## Writing your own model

Extend `BaseModel` and implement `compute()`, which returns the shot the camera should show at `$time` seconds (or `null` to send nothing):

```php
<?php

declare(strict_types=1);

namespace myplugin\camera;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\model\BaseModel;
use pocketmine\math\Vector3;

/** Bobs up and down in front of a point, like a hovering drone. */
final class HoverModel extends BaseModel{

	public function __construct(
		private Vector3 $position,
		private Vector3 $lookAt,
		private float $amplitude = 0.5
	){}

	public function getName() : string{
		return "hover";
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		$position = $this->position->add(0, sin($time * 2) * $this->amplitude, 0);
		return $this->shotLookingAt($position, $this->lookAt);
	}
}
```

Useful protected members of `BaseModel`: `shotLookingAt(Vector3 $position, Vector3 $target)`, `shotWithRotation(Vector3 $position, float $yaw, float $pitch)` (both use the model's preset), the hooks `onStart(Camera $camera)` and `onStopped(Camera $camera, StopReason $reason)`, `isValid(Camera $camera)` (return `false` to finish early) and the `$elapsed`, `$duration` and `$preset` properties.

For full control, implement the `cinematic\model\CameraModel` interface directly: `getName()`, `start(Camera $camera)`, `tick(Camera $camera, float $deltaSeconds) : bool` (return `false` when finished), `stop(Camera $camera, StopReason $reason)` and `shouldClearOnFinish()`.

To make your model available to commands and JSON files, [register it in the factory](model-factory.md#registering-your-own-model-types).
