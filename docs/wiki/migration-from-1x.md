# Migrating from 1.x

CinematicAPI 2.0 is a complete rewrite. The namespace is still `cinematic`, but almost every class is new. This page explains what changed for plugins, commands and saved files.

## In short

| 1.x | 2.0 |
| --- | --- |
| `new CameraAPI($player)` | `Cinematic::camera($player)` (one `Camera` per player, kept by the plugin) |
| `Loader::getInstance()` | `Cinematic::plugin()` — or better, the `Cinematic` accessors (`Cinematic::paths()`, `Cinematic::cutscenes()`…) |
| Preset numbers (`0` = free…) | Preset names (`"minecraft:free"`, `Preset::FREE`); the plugin converts them to indexes |
| Ease numbers (`CameraSetInstructionEaseType` ints) | The `Ease` enum (`Ease::IN_OUT_SINE`) or ease names (`"in_out_sine"`) |
| `createSetIntruction()` / `createEase()` / `createRotation()` | Immutable `Shot` builders |
| `startTiming()` loops | `Cutscene` timelines, camera models and paths |
| Waypoint lists in `cameras/<name>.json` | Camera paths in `paths/<name>.json` (old files can be imported, see below) |
| One permission (`cinematic.command.editor`) | One permission per feature (see [Commands & Permissions](commands-and-permissions.md#permissions)) |

Add `depend: [CinematicAPI]` to your `plugin.yml` so CinematicAPI is enabled before your plugin (see [Installation](installation.md#using-the-api-from-your-plugin)).

## The compatibility class

`cinematic\CameraAPI` still exists so that 1.x plugins keep working, but it is **deprecated**: every method forwards to the new `Camera`. It is a good first step — your plugin runs again — before moving to the new API.

| 1.x method | Still in `CameraAPI`? | Forwards to / new equivalent |
| --- | --- | --- |
| `__construct(Player $player)` | yes | No longer sends the presets (they are sent automatically when a player joins). |
| `getPlayer()` | yes | `Camera::getPlayer()` |
| `sendAllPresets()` | yes | `Camera::sendPresets()` (sends the whole registry, including extra and custom presets) |
| `getPreset(string $name) : int` | yes | `PresetRegistry::getIndex()`. Accepts `"free"` and `"minecraft:free"` like before, but an **unknown name now throws** `InvalidArgumentException` instead of returning 0. |
| `getCameraPosition()` | yes | `Camera::getPosition()`: the last position sent, or the player's eye position when the camera is not active (never `null`, never `Vector3::zero()`). |
| `convertVector3(Position\|Vector3\|null)` | yes | `$data?->asVector3()` |
| `resetCamera()` | yes | `Camera::clear()` (`Camera::reset()` also stops models, FOV, shake and HUD changes). |
| `setCamera(int\|string $preset, ?Vector3 $camPos = null, int\|float $easeType = 0, int\|float $durationEase = 0.1, Position\|Vector3\|null $posCameraFixing = null, $pitch = 0, $yaw = 0)` | yes | `Camera::set(Shot)` — see below |
| `addFacing(int\|string $preset, ?Vector3 $comPos = null, $easeType = 0, $durationEase = 0.1, Position\|Vector3\|null $posCameraFixing = null)` | yes | `Shot::lookAt()` / `Camera::moveTo($position, lookAt: …)` |
| `addRotation(int\|string $preset, ?Vector3 $comPos = null, $easeType = 0, $durationEase = 0.1, $pitch = 0, $yaw = 0)` | yes | `Shot::rotation($yaw, $pitch)` / `Camera::moveTo($position, rotation: …)` |
| `setTestCamera(…, ?Vector2 $viewOffset = null, ?Vector3 $entityOffset = null, ?bool $default = false)` | yes | `Shot::viewOffset()`, `entityOffset()`, `asDefault()` |
| `setCameraTarget(?Vector3 $targetCenterOffset = null)` | yes | `Camera::targetEntity($player, $offset)` |
| `addFade(Color\|DyeColor\|null $color, $fadeInTime = 0.5, $stayTime = 1.0, $fadeOutTime = 0.5)` | yes | `Camera::fade()` (also accepts `"#rrggbb"`, dye names, `"black"`, `"white"`) |
| `addShake($intensity = 0.2, $duration = 1.0, $shakeType = 1)` | yes | `Camera::shake(float, float, ShakeType)` (`0` = positional, anything else rotational) |
| `stopShake()` | yes | `Camera::stopShake()` |
| `getTaskHandler()`, `setTaskHandler()`, `isRunning()` | yes | — |
| `startTiming(callable $task, $duration = 20)` | yes (deprecated) | A `Cutscene` |
| `stopRunning()` | yes | Cancels the task and clears the camera. |
| `hideHud()`, `showHud()` | yes | `Camera::hideHud()` / `showHud()`. `hideHud()` without arguments now keeps the **touch controls** visible (so mobile players can still skip). |
| `createSetIntruction()`, `createEase()`, `createRotation()` | **removed** | `Shot` |
| public properties `$player`, `$timingTask`, `$cameraPosition`, `$seconds` | **removed** | getters above |
| `CameraAPI::getInstance()` (`SingletonTrait`) | **removed** | `Cinematic::camera($player)` |

Behaviour differences to be aware of:

- **Preset numbers** passed as `int` are looked up in the registry (`PresetRegistry::getByIndex()`); an unknown number falls back to `minecraft:free`. The six vanilla presets keep the numbers 0–5, but the numbers of other presets depend on the configuration, so pass names.
- **Ease numbers** are converted with `Ease::fromOrdinal()` (the order of the old `CameraSetInstructionEaseType` constants: 0 linear, 1 spring, 2 in_quad … 16 in_out_sine …; see the [easing table](easing.md#all-curves)). Unknown numbers become linear.
- **Fade colours** are sent unchanged. 1.x brightened every colour except black (`value / 255 * 0.9 + 0.1`), so fades may look slightly darker than before. `DyeColor::BLACK` and `DyeColor::WHITE` are sent as pure black and pure white, as in 1.x. Other dyes use their RGB value.
- `startTiming()` runs on CinematicAPI's scheduler and still calls `$task($api, $seconds, $player)` every `$duration` ticks.
- Methods no longer print messages to the server console.
- PocketMine itself changed since 1.x: `CameraSetInstructionEaseType` is now an enum (its cases cannot be passed as `$easeType` numbers — use `Ease` with the new API) and `DyeColor::BLACK()` is now `DyeColor::BLACK`. Update such calls even when you keep `CameraAPI`.

## From `CameraAPI` to `Camera`

```php
// 1.x
$api = new CameraAPI($player);
$api->setCamera($api->getPreset("free"), new Vector3(0, 80, 0), CameraSetInstructionEaseType::IN_OUT_SINE, 2.0, null, 30, 90);
$api->addFacing("minecraft:free", new Vector3(10, 75, 0), 0, 1.5, $statue->getPosition());
$api->addFade(DyeColor::BLACK(), 0.5, 1.0, 0.5);
$api->addShake(0.3, 1.0, CameraShakePacket::TYPE_POSITIONAL);
$api->resetCamera();
```

```php
// 2.0
use cinematic\Cinematic;
use cinematic\camera\Ease;
use cinematic\camera\ShakeType;
use cinematic\camera\Shot;
use cinematic\math\Rotation;
use pocketmine\math\Vector3;

$camera = Cinematic::camera($player);
$camera->set(Shot::free()->position(new Vector3(0, 80, 0))->rotation(90, 30)->ease(Ease::IN_OUT_SINE, 2.0));
// or: $camera->moveTo(new Vector3(0, 80, 0), rotation: new Rotation(90, 30), duration: 2.0, ease: Ease::IN_OUT_SINE);
$camera->moveTo(new Vector3(10, 75, 0), lookAt: $statue->getPosition(), duration: 1.5);
$camera->fade("black", 0.5, 1.0, 0.5);
$camera->shake(0.3, 1.0, ShakeType::POSITIONAL);
$camera->clear();
```

Note the argument order: 1.x took `$pitch, $yaw`; `Shot::rotation()` and `Rotation` take **yaw first**.

## From `startTiming()` to cutscenes

1.x cutscenes were written as a repeating task that did something different every second:

```php
// 1.x
$api->startTiming(function(CameraAPI $api, int $seconds, Player $player) : void{
	switch($seconds){
		case 0: $api->addFade(DyeColor::BLACK()); break;
		case 1: $api->setCamera(0, new Vector3(0, 90, 0), 16, 3.0, null, 40, 180); break;
		case 5: $player->sendTitle("Welcome"); break;
		case 8: $api->stopRunning(); break;
	}
}, 20);
```

In 2.0 the same thing is a timeline, which also hides the HUD, freezes the player, can be skipped and gives the camera back at the end:

```php
use cinematic\camera\Ease;
use cinematic\camera\Shot;
use cinematic\cutscene\Cutscene;
use pocketmine\math\Vector3;

Cutscene::create("welcome_legacy")
	->fade(0.0, "black")
	->shot(1.0, Shot::free()->position(new Vector3(0, 90, 0))->rotation(180, 40)->ease(Ease::IN_OUT_SINE, 3.0))
	->title(5.0, "Welcome")
	->end(8.0)
	->play($player);
```

Cutscenes can also be written in JSON and played with a command — see [Cutscenes](cutscenes.md). For camera movement over time, prefer [camera models](camera-models.md) (orbit, dolly, follow…) and [paths](paths-and-keyframes.md) over sending a shot every second: they update the camera every tick.

## Commands and permissions

| 1.x | 2.0 |
| --- | --- |
| `/cinematic` (alias `/cm`) | `/cinematic` (aliases `/cin`, `/cm`) |
| `/cinematic help` | `/cinematic help` |
| `/cinematic hide` / `show` | `/cinematic hud hide` / `/cinematic hud show` |
| `/cinematic reset` | `/cinematic reset` |
| `/cinematic test` (teleported to a world named `TestWorld`) | removed |
| permission `cinematic.command.editor` for everything | `cinematic.command` (everyone) for `/cinematic`, plus one node per feature: `cinematic.command.camera`, `.path`, `.editor` (now only the path editor), `.cutscene`, `.skip`, `.replay`, `.replay.watch`, `.reload` |

If you gave `cinematic.command.editor` to staff in a permission plugin, give them the new nodes too. See [Commands & Permissions](commands-and-permissions.md).

## Data files

1.x used `plugin_data/CinematicAPI/cinematic.json` and saved waypoint lists to `plugin_data/CinematicAPI/cameras/<name>.json`. 2.0 uses `config.yml` (see [Configuration](configuration.md)) and ignores both. You can delete `cinematic.json`.

### Importing waypoint files

Copy each waypoint file from `cameras/` into `paths/` and run `/cinematic path reload` (or restart). A file whose content is a JSON list is read as a 1.x waypoint list:

- it becomes a path named after the file, with **linear** interpolation (1.x moved in straight lines);
- `easeTime` becomes the keyframe `duration`, `easeType` (a number) the keyframe ease, and `name` the keyframe label;
- the first save (from the in-game editor or the website) writes it in the new format.

Check the imported path with `/cinematic path info <name>` and `/cinematic path play <name>`. Two differences need attention:

- **Height.** 1.x stored the player's **feet** position, so the camera now flies about 1.6 blocks lower than where the player's eyes were. Move the keyframes in the [path editor](path-editor.md) (select, *Move* tool), or shift the whole path from PHP:

  ```php
  use cinematic\Cinematic;
  use pocketmine\math\Vector3;

  $path = Cinematic::paths()->get("my_old_path");
  if($path !== null){
  	Cinematic::paths()->save($path->translate(new Vector3(0, 1.62, 0)));
  }
  ```

- **Timing.** The 1.x player jumped to the next waypoint every 5 seconds and moved there in `easeTime` seconds, so the camera waited `5 - easeTime` seconds at each waypoint. In 2.0 the camera moves on as soon as it arrives. Add holds (`/cinematic editor hold <seconds>`), or retime the whole path with `/cinematic editor total <seconds>` or `/cinematic editor speed <blocks per second>`.

The [web editor](web-tools.md) also opens 1.x waypoint files.

## Checking the version

```php
use cinematic\Cinematic;

if(!class_exists(Cinematic::class) || version_compare(Cinematic::VERSION, "2.0.0", "<")){
	throw new \RuntimeException("This plugin needs CinematicAPI 2.0 or newer");
}
```
