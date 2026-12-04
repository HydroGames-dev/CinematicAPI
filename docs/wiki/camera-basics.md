# Camera Basics

Every online player has one `cinematic\camera\Camera`. It wraps the Bedrock camera packets in a fluent API: almost every method returns the camera, so calls can be chained.

```php
use cinematic\Cinematic;

$camera = Cinematic::camera($player);
```

## Coordinates and rotations

CinematicAPI uses Minecraft's conventions everywhere (PHP, JSON, commands and the web tools):

| | Values |
| --- | --- |
| Yaw | `0` = south (+Z), `90` = west (−X), `180` = north (−Z), `270` = east (+X) |
| Pitch | `-90` = straight up, `0` = horizon, `90` = straight down |
| Positions | world coordinates (`pocketmine\math\Vector3`) of the camera itself, i.e. the "eye" |

Rotations are `cinematic\math\Rotation` objects (`new Rotation($yaw, $pitch)`, `Rotation::lookAt($from, $to)`, `->withYaw()`, `->withPitch()`, `->add()`, `->toDirection()`, `->lerp()`, `->normalized()`).

## Camera state

| Method | Description |
| --- | --- |
| `getPlayer() : Player` | The player this camera belongs to. |
| `isOnline() : bool` | Whether the player is still connected. |
| `isActive() : bool` | Whether the camera currently shows something other than the player's normal first-person view. |
| `getPosition() : Vector3` | The last position the camera was sent to, or the player's eye position when the camera is not active. |
| `getRotation() : Rotation` | The last rotation sent, or the player's own rotation when the camera is not active. |
| `getPresets() : PresetRegistry` | The preset registry used to resolve preset names. |

## Moving the camera

### `moveTo()`

```php
moveTo(Vector3 $position, ?Vector3 $lookAt = null, ?Rotation $rotation = null, float $duration = 0.0, Ease $ease = Ease::LINEAR) : Camera
```

Puts the free camera at `$position`. The rotation is, in order of priority: towards `$lookAt`, then `$rotation`, then the camera's current rotation. With `$duration > 0` the client eases from the current camera to the new one with `$ease`; `0` is an instant cut.

```php
use cinematic\camera\Ease;
use cinematic\Cinematic;
use cinematic\math\Rotation;
use pocketmine\math\Vector3;

$camera = Cinematic::camera($player);
$camera->moveTo(new Vector3(100, 90, 100), lookAt: new Vector3(120, 70, 140));                       // cut
$camera->moveTo(new Vector3(110, 80, 120), lookAt: new Vector3(120, 70, 140), duration: 3.0, ease: Ease::IN_OUT_SINE);
$camera->moveTo(new Vector3(0, 120, 0), rotation: new Rotation(180, 60), duration: 2.0);
```

### `lookAt()` and `rotate()`

```php
lookAt(Vector3 $target, float $duration = 0.0, Ease $ease = Ease::LINEAR) : Camera
rotate(float $yaw, float $pitch, float $duration = 0.0, Ease $ease = Ease::LINEAR) : Camera
```

Turn the camera in place (at `getPosition()`). If the camera is not active yet, it becomes a free camera at the player's eyes.

> `moveTo()` and `lookAt()` compute the rotation **on the server** (`Shot::aimAt()`), so consecutive moves interpolate smoothly. The client-side alternative is `Shot::lookAt()`, below.

## Shots

Under the hood every camera move is a `cinematic\camera\Shot`: an immutable description of one camera "set" instruction — preset, position, rotation, look-at target and transition. Every method returns a modified copy, so a shot can be reused safely. Send it with `Camera::set(Shot $shot)`.

```php
use cinematic\camera\Ease;
use cinematic\camera\Shot;
use cinematic\Cinematic;
use pocketmine\math\Vector3;

$shot = Shot::at(new Vector3(10, 80, 10))
	->lookAt(new Vector3(0, 64, 0))
	->ease(Ease::IN_OUT_SINE, 3.0);

Cinematic::camera($player)->set($shot);
```

### Creating shots

| Factory | Description |
| --- | --- |
| `Shot::preset(string $preset)` | A shot using any registered preset (`"minecraft:third_person"`, `"myserver:drone"`…). |
| `Shot::free()` | The free camera preset (`minecraft:free`), the one used for cinematics. |
| `Shot::at(Vector3 $position)` | Shorthand for `Shot::free()->position($position)`. |
| `Shot::firstPerson()`, `Shot::thirdPerson()`, `Shot::thirdPersonFront()` | The vanilla view presets. |

### Builder methods

| Method | Description |
| --- | --- |
| `withPreset(string $preset)` | Changes the preset. |
| `position(?Vector3 $position)` | Camera position in world coordinates. |
| `rotation(float $yaw, float $pitch)` | Explicit rotation. Ignored by the client when `lookAt()` is also set. |
| `withRotation(?Rotation $rotation)` | Same with a `Rotation` (or `null` to remove it). |
| `lookAt(?Vector3 $target)` | Makes the **client** keep the camera pointed at a world position (the "facing" field of the protocol). |
| `aimAt(Vector3 $target)` | Computes the rotation **on the server** so the camera looks at `$target` from the shot's position. Unlike `lookAt()`, the result interpolates smoothly between shots. Throws `LogicException` if the shot has no position. |
| `ease(Ease\|string $ease, float $seconds)` | How the client transitions from the current camera to this shot. `0` seconds = instant cut. Strings are parsed with `Ease::fromString()`. |
| `cut()` | Instant cut (removes the ease). |
| `viewOffset(float $x, float $y)` | Screen-space offset (third person / orbit presets). |
| `entityOffset(Vector3 $offset)` | Pivot offset relative to the followed entity (third person / orbit presets). |
| `asDefault(bool $default = true)` | Marks the preset as the player's default camera (restored by the client after a clear). |
| `ignoreStartingValues(bool $ignore = true)` | Ignores the "starting values" of the preset (data-driven presets). |

Getters: `getPreset()`, `getPosition()`, `getRotation()`, `getFacing()` (the look-at target), `getEase()`, `getEaseTime()`, `getViewOffset()`, `getEntityOffset()`.

Shots can be converted to and from arrays (`toArray()`, `Shot::fromArray()`); this is the `camera` event of [cutscene JSON](cutscenes.md#camera).

## Presets and view modes

| Method | Description |
| --- | --- |
| `usePreset(string $preset, float $duration = 0.0, Ease $ease = Ease::LINEAR)` | Switches to any registered preset by name. The short vanilla form (`"third_person"`) is accepted. |
| `firstPerson()` | `minecraft:first_person` (the normal view). |
| `thirdPerson()` | `minecraft:third_person`. |
| `thirdPersonFront()` | `minecraft:third_person_front`. |
| `sendPresets()` | Resends the whole preset list to this player. Players receive it automatically when they join; call this only if you changed presets without broadcasting. |

Unknown preset names throw an `InvalidArgumentException` that lists the registered presets. See [Camera Presets](presets.md).

## Giving the view back: `clear()`, `stop()` and `reset()`

| Method | What it does |
| --- | --- |
| `clear()` | Sends the "clear" instruction: the player sees through their own eyes again. It also removes an entity target and detaches the camera from an entity. **A running model is not stopped** and will move the camera again on the next tick. |
| `stop(bool $clear = true, StopReason $reason = StopReason::STOPPED)` | Stops the running model (its `onStop` callbacks receive `$reason`) and, with `$clear`, clears the camera. |
| `reset()` | Restores everything: stops the model, clears the camera, resets the FOV if it was changed, stops shaking and shows the HUD if it was hidden. |

When in doubt, use `reset()`. `/cinematic reset` runs it.

## Effects

### Fade

```php
fade(Color|DyeColor|string|null $color = null, float $fadeIn = 0.5, float $stay = 0.5, float $fadeOut = 0.5) : Camera
```

Fades the screen to a colour and back (times in seconds). The colour can be a `pocketmine\color\Color`, a `DyeColor`, a hex string (`"#ff8800"`, `"#f80"`, with or without `#`), a dye name (`"light_blue"`, `"red"`…), `"black"` or `"white"`. `null` is black. `"black"` and `"white"` are pure black and white (not the dye colours). An unknown colour throws `InvalidArgumentException`.

```php
$camera->fade();                         // black, 0.5 + 0.5 + 0.5 s
$camera->fade("#ffffff", 0.1, 0.0, 1.5); // white flash
$camera->fade(DyeColor::RED, 1, 2, 1);  // pocketmine\block\utils\DyeColor
```

### Shake

```php
shake(float $intensity = 0.5, float $duration = 1.0, ShakeType $type = ShakeType::ROTATIONAL) : Camera
stopShake() : Camera
```

`$intensity` goes from 0 to 4; values above 1 are very strong. `ShakeType::POSITIONAL` moves the camera (earthquake, explosion), `ShakeType::ROTATIONAL` rotates it (handheld, dizzy). Shakes stack on the client; `stopShake()` stops all of them. `ShakeType::fromString()` accepts `positional`/`position`/`pos` and `rotational`/`rotation`/`rot`.

```php
use cinematic\camera\ShakeType;

$camera->shake(1.5, 0.8, ShakeType::POSITIONAL);
```

### Field of view (zoom)

```php
fov(float $fov, float $duration = 0.0, Ease $ease = Ease::LINEAR) : Camera
resetFov(float $duration = 0.0, Ease $ease = Ease::LINEAR) : Camera
```

`$fov` is in degrees; the client default is about 70. Lower values zoom in. `resetFov()` gives the player their own FOV back.

```php
$camera->fov(30, 2.0, Ease::IN_OUT_SINE); // slow zoom in
$camera->resetFov(0.5);
```

### HUD

```php
hideHud(HudElement ...$elements) : Camera
showHud(HudElement ...$elements) : Camera
isHudHidden() : bool
```

`hideHud()` without arguments hides everything except the touch controls (so mobile players can still sneak to skip); `showHud()` without arguments restores every element. Elements are `pocketmine\network\mcpe\protocol\types\hud\HudElement` cases. The `cinematic\camera\Hud` helper class has:

| Method | Description |
| --- | --- |
| `Hud::all()` | Every element. |
| `Hud::cinematic()` | Every element except `TOUCH_CONTROLS` (what `hideHud()` hides). |
| `Hud::fromString(string $name)` | Parses `"hotbar"`, `"paper_doll"`, `"air-bubbles"`… (case-insensitive, spaces and dashes become `_`). Throws `InvalidArgumentException` with the valid names. |
| `Hud::names()` | Lower-case names of every element, e.g. `paper_doll`, `armor`, `tooltips`, `touch_controls`, `crosshair`, `hotbar`, `health`, `xp`, `food`, `air_bubbles`, `horse_health`, `status_effects`, `item_text`. |

```php
use cinematic\camera\Hud;
use pocketmine\network\mcpe\protocol\types\hud\HudElement;

$camera->hideHud(HudElement::HOTBAR, Hud::fromString("crosshair"));
$camera->showHud();
```

## Entities

| Method | Description |
| --- | --- |
| `targetEntity(Entity $entity, ?Vector3 $centerOffset = null)` | Makes the camera track an entity (works with follow/orbit style presets). Same as vanilla `/camera @s target_entity`. |
| `removeTarget()` | Same as vanilla `/camera @s remove_target`. |
| `attachToEntity(Entity $entity)` | Attaches the camera to another entity, so presets such as `third_person` or `follow_orbit` follow it instead of the player. Same as vanilla `/camera @s attach_to_entity`. |
| `detachFromEntity()` | Detaches it again. |
| `isAttached() : bool` | Whether the camera is attached to an entity. |

```php
use cinematic\camera\preset\Preset;

$camera->usePreset(Preset::FOLLOW_ORBIT)->attachToEntity($horse);
// …later
$camera->reset(); // clear() also detaches
```

The [`EntityAttachModel`](camera-models.md#entityattachmodel) wraps this in a model.

## Native client splines (experimental)

| Method | Description |
| --- | --- |
| `sendSplineDefinitions(CameraSplineDefinition ...$definitions)` | Sends spline definitions that the client can later play by identifier. |
| `spline(CameraSplineInstruction $spline)` | Plays a client-side spline. |

These use the protocol classes of `pocketmine\network\mcpe\protocol\types\camera` directly and are an experimental client feature. `CameraPath::toSplineInstruction()` and `CameraPath::toSplineDefinition()` build them from a path, and the `spline` [playback mode](paths-and-keyframes.md#playback-modes) uses them for you. Prefer `playPath()` in smooth mode for reliable results.

## Camera models

Models are server-driven camera behaviours, updated every tick. The camera runs one model at a time:

| Method | Description |
| --- | --- |
| `play(CameraModel $model) : CameraModel` | Starts a model, replacing the current one (which stops with `StopReason::REPLACED`). Returns the model you passed, typed, so you can keep configuring it. |
| `stop(bool $clear = true, StopReason $reason = StopReason::STOPPED)` | Stops the running model. |
| `getModel() : ?CameraModel`, `isPlaying() : bool` | The running model. |
| `orbit(Vector3\|Entity $center, float $radius = 6.0, float $height = 3.0, float $speed = 20.0) : OrbitModel` | Plays an [`OrbitModel`](camera-models.md#orbitmodel). |
| `follow(Entity $entity, float $distance = 5.0, float $height = 2.0) : FollowModel` | Plays a [`FollowModel`](camera-models.md#followmodel). |
| `track(Vector3 $position, Entity\|Vector3 $target) : TargetModel` | Plays a [`TargetModel`](camera-models.md#targetmodel). |
| `spectate(Entity $entity) : PovModel` | Plays a [`PovModel`](camera-models.md#povmodel). |
| `playPath(CameraPath\|string $path, PlaybackMode $mode = PlaybackMode::SMOOTH) : PathPlayback` | Plays a [camera path](paths-and-keyframes.md#playing-a-path). Throws `InvalidArgumentException` for an unknown path name. |

The shortcuts return the started model, so options can be chained after them. Most options are read again on every tick, but a few are only read when the model starts (for example `OrbitModel::startAngle()`); for those, build the model first and pass it to `play()`:

```php
use cinematic\camera\Camera;
use cinematic\model\OrbitModel;

$camera->orbit($statue, radius: 10, height: 4)->speed(-15)->duration(12)->onFinish(fn(Camera $c) => $c->reset());

$camera->play(OrbitModel::around($statue)->radius(10)->startAngle(180)->duration(12));
```

See [Camera Models](camera-models.md) for every model.

## Low level

| Method | Description |
| --- | --- |
| `sendPacket(ClientboundPacket $packet)` | Sends any packet to the player (ignored when disconnected). |
| `sendInstruction(?CameraSetInstruction $set = null, ?bool $clear = null, ?CameraFadeInstruction $fade = null, ?CameraTargetInstruction $target = null, ?bool $removeTarget = null, ?CameraFovInstruction $fieldOfView = null, ?CameraSplineInstruction $spline = null, ?int $attachToEntity = null, ?bool $detachFromEntity = null)` | Sends a raw `CameraInstructionPacket`. Several parts can be combined in one packet. |

Using these bypasses the camera's bookkeeping (`isActive()`, `getPosition()`, FOV/HUD flags used by `reset()`), so prefer the high-level methods.

## A complete example: a scripted shot sequence

For anything longer than one move, a [cutscene](cutscenes.md) is usually easier. This example uses the scheduler to show the building blocks:

```php
<?php

declare(strict_types=1);

namespace myplugin;

use cinematic\camera\Ease;
use cinematic\camera\ShakeType;
use cinematic\Cinematic;
use pocketmine\math\Vector3;
use pocketmine\player\Player;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;

final class Main extends PluginBase{

	public function showGate(Player $player) : void{
		$gate = new Vector3(120.5, 70, -40.5);
		$camera = Cinematic::camera($player)
			->hideHud()
			->fade("black", 0.0, 0.3, 0.7)
			->moveTo($gate->add(-20, 12, -20), lookAt: $gate);

		$camera->moveTo($gate->add(-6, 3, -6), lookAt: $gate, duration: 4.0, ease: Ease::IN_OUT_SINE);

		$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{
			if($player->isOnline()){
				Cinematic::camera($player)->shake(0.8, 1.0, ShakeType::POSITIONAL)->fov(50, 1.0, Ease::OUT_SINE);
			}
		}), 80);

		$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{
			if($player->isOnline()){
				Cinematic::camera($player)->fade("black", 0.4, 0.3, 0.6);
			}
		}), 120);

		//give the view back while the screen is black
		$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{
			if($player->isOnline()){
				Cinematic::camera($player)->reset();
			}
		}), 130);
	}
}
```
