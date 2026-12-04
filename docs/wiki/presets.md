# Camera Presets

A camera preset is a named camera configuration that the client knows about — "free camera", "third person", "orbit at 12 blocks"… Every camera instruction refers to a preset, so all presets must be **sent to the client first**. CinematicAPI keeps them in the `PresetRegistry` and sends the list to every player when they join.

## How preset indexes work

The Bedrock protocol does not refer to presets by name: a camera instruction contains the preset's **index** in the list the client received (`CameraPresetsPacket`). CinematicAPI hides this completely — you always use names, and `PresetRegistry::getIndex()` converts them when a packet is built.

The order of the list is:

| Index | Presets |
| --- | --- |
| 0–5 | The vanilla presets: `minecraft:free`, `minecraft:first_person`, `minecraft:third_person`, `minecraft:third_person_front`, `minecraft:follow_orbit`, `minecraft:fixed_boom` |
| 6–13 | The [extra presets](#built-in-extra-presets) (only with `extra-presets: true`) |
| then | Presets from `config.yml`, in file order |
| then | Presets registered by plugins, in registration order |

Because indexes depend on configuration and on other plugins, never hard-code preset numbers. Registering a preset with an existing name replaces it and keeps its index; unregistering one shifts every later preset down by one (the list is then sent again).

## Vanilla presets

| Constant | Name | Description | Audio |
| --- | --- | --- | --- |
| `Preset::FREE` | `minecraft:free` | Free camera at any position and rotation. Used by shots, models and paths. | camera |
| `Preset::FIRST_PERSON` | `minecraft:first_person` | The normal view. | player |
| `Preset::THIRD_PERSON` | `minecraft:third_person` | Behind the player. | player |
| `Preset::THIRD_PERSON_FRONT` | `minecraft:third_person_front` | In front of the player, looking back. | player |
| `Preset::FOLLOW_ORBIT` | `minecraft:follow_orbit` | Orbit camera following the player; the player turns it with their look input. | player |
| `Preset::FIXED_BOOM` | `minecraft:fixed_boom` | Camera on a fixed-direction boom above the player. | player |

CinematicAPI registers them with player effects disabled. They cannot be unregistered. The short form without `minecraft:` is accepted everywhere a preset name is expected (`"free"`, `"third_person"`).

## Built-in extra presets

`cinematic\camera\preset\Presets` contains eight presets that only change documented values of vanilla presets, so every client understands them. They are registered when `extra-presets: true` (the default) in [`config.yml`](configuration.md).

| Constant | Name | Based on | Values |
| --- | --- | --- | --- |
| `Presets::FREE_PLAYER_AUDIO` | `cinematic:free_player_audio` | `minecraft:free` | sounds heard from the player instead of the camera, no player effects (good for spectating) |
| `Presets::CLOSE_ORBIT` | `cinematic:close_orbit` | `minecraft:follow_orbit` | radius 2.5 |
| `Presets::WIDE_ORBIT` | `cinematic:wide_orbit` | `minecraft:follow_orbit` | radius 12 (big builds, vehicles) |
| `Presets::OVER_SHOULDER` | `cinematic:over_shoulder` | `minecraft:follow_orbit` | radius 3, view offset (0.9, 0.3) — shifted right |
| `Presets::OVER_SHOULDER_LEFT` | `cinematic:over_shoulder_left` | `minecraft:follow_orbit` | radius 3, view offset (−0.9, 0.3) — shifted left |
| `Presets::CHASE` | `cinematic:chase` | `minecraft:follow_orbit` | radius 6, entity offset (0, 1, 0) |
| `Presets::BOOM_CLOSE` | `cinematic:boom_close` | `minecraft:fixed_boom` | radius 6 |
| `Presets::BOOM_FAR` | `cinematic:boom_far` | `minecraft:fixed_boom` | radius 20 (strategy / overview) |

`Presets::all()` returns them as `Preset` objects and `Presets::registerAll(PresetRegistry $registry, bool $broadcast = false)` registers them.

## Using a preset

```
/cinematic presets
/cinematic preset cinematic:over_shoulder
/cinematic preset third_person @a 1.5
/cinematic reset
```

```php
use cinematic\camera\Ease;
use cinematic\camera\preset\Presets;
use cinematic\camera\Shot;
use cinematic\Cinematic;

$camera = Cinematic::camera($player);
$camera->usePreset(Presets::OVER_SHOULDER);
$camera->usePreset("myserver:lobby_cam", 2.0, Ease::IN_OUT_SINE);
$camera->set(Shot::preset(Presets::WIDE_ORBIT)->viewOffset(0.0, 1.0));
```

Models use `minecraft:free` by default; any model can use another free-based preset with `withPreset()` (for example `cinematic:free_player_audio` to hear sounds from the player).

## Custom presets in `config.yml`

Server owners can add presets without code. Each entry is read with `Preset::fromArray()`:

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
```

| Key | `Preset` method |
| --- | --- |
| `name` (required) | `Preset::create()` |
| `inherit` | `inherit()` |
| `position` `[x, y, z]` | `position()` |
| `rotation` `{yaw, pitch}` | `rotation()` |
| `radius` | `radius()` |
| `view_offset` `[x, y]` | `viewOffset()` |
| `entity_offset` `[x, y, z]` | `entityOffset()` |
| `rotation_speed` | `rotationSpeed()` |
| `snap_to_target` | `snapToTarget()` |
| `yaw_limits` `[min, max]` | `yawLimits()` |
| `audio_listener` `camera`/`player` | `audioListener()` |
| `player_effects` | `playerEffects()` |

Vectors may also be written as objects (`{x: 0, y: 100, z: 0}`). Booleans accept `true`/`false` as well as `yes`/`no`, `on`/`off` and `1`/`0`. See [Configuration](configuration.md#presets).

## Custom presets in PHP

```php
<?php

declare(strict_types=1);

namespace myplugin;

use cinematic\camera\preset\AudioListener;
use cinematic\camera\preset\Preset;
use cinematic\Cinematic;
use pocketmine\math\Vector2;
use pocketmine\math\Vector3;
use pocketmine\plugin\PluginBase;

final class Main extends PluginBase{

	protected function onEnable() : void{
		$presets = Cinematic::presets();
		$presets->register(
			Preset::create("myserver:security_cam")
				->inherit(Preset::FREE)
				->position(new Vector3(0, 80, 0))
				->rotation(yaw: 45, pitch: 30)
				->audioListener(AudioListener::PLAYER),
			false
		);
		$presets->register(
			Preset::create("myserver:drone")
				->inherit(Preset::FOLLOW_ORBIT)
				->radius(8)
				->viewOffset(new Vector2(0, 1))
				->verticalRotationLimit(new Vector2(-10, 60))
		); //broadcast = true: online players receive the new list right away
	}
}
```

Pass `false` as second argument when you register several presets at once, then send the list once with `$presets->sendToAll()`. Players who join later always get the full list.

### `Preset` methods

Every setter is fluent; `null` means "inherit from the parent / client default".

| Method | Description |
| --- | --- |
| `Preset::create(string $name)` | New preset with a namespaced name (`myserver:drone`). An empty name throws `InvalidArgumentException`. |
| `inherit(string $parent)` | Inherit every unset value from another preset, e.g. `Preset::FREE`. |
| `position(?Vector3 $position)` | Default camera position (free presets). |
| `rotation(?float $yaw, ?float $pitch)` | Default rotation (free presets). |
| `rotationSpeed(?float $speed)` | How quickly the camera follows the player's look input (orbit/boom presets). |
| `snapToTarget(?bool $snap)` | Whether the camera snaps instantly onto the target set with `Camera::targetEntity()`. |
| `horizontalRotationLimit(?Vector2 $limit)` | Min/max yaw the player may rotate the camera, e.g. `new Vector2(-45, 45)`. |
| `verticalRotationLimit(?Vector2 $limit)` | Min/max pitch the player may rotate the camera. |
| `continueTargeting(?bool $continue)` | Keep tracking the target even when it leaves the rotation limits. |
| `blockListeningRadius(?float $radius)` | Block listening radius. |
| `viewOffset(?Vector2 $offset)` | Screen-space offset (third person / orbit presets). |
| `entityOffset(?Vector3 $offset)` | Offset from the followed entity's pivot (third person / orbit presets). |
| `radius(?float $radius)` | Distance from the entity for `follow_orbit` / `fixed_boom` based presets. |
| `yawLimits(?float $min, ?float $max)` | Yaw limits. |
| `audioListener(?AudioListener $listener)` | Where sounds are heard from: `AudioListener::CAMERA` or `AudioListener::PLAYER`. |
| `playerEffects(?bool $enabled)` | Whether player effects (nausea, darkness…) are rendered with this camera. |
| `aimAssist(?string $presetId, CameraAimAssistTargetMode $targetMode = CameraAimAssistTargetMode::ANGLE, ?Vector2 $viewAngle = null, ?float $distance = null)` | Enables aim assist (the id refers to an aim assist preset of `CameraAimAssistPresetsPacket`). |
| `disableAimAssist()` | Removes aim assist. |
| `controlScheme(?ControlScheme $scheme)` | Movement control scheme while the preset is active (camera-relative, player-relative…). |
| `startingRotation(?Vector2 $rotation, bool $applyInherited = false)` | Starting rotation. |
| `toProtocol() : CameraPreset` | The protocol object sent to clients. |
| `Preset::fromArray(array $data)` | Reads the `config.yml` format above. |

Getters: `getName()`, `getParent()`, `getPosition()`, `getAudioListener()`.

## `PresetRegistry`

`Cinematic::presets()` returns the registry.

| Method | Description |
| --- | --- |
| `register(Preset $preset, bool $broadcast = true)` | Registers a preset, or replaces the one with the same name (keeping its index). With `$broadcast`, the list is resent to every online player. |
| `unregister(string $name, bool $broadcast = true) : bool` | Removes a custom preset. Returns `false` for unknown and vanilla presets. |
| `PresetRegistry::isVanilla(string $name) : bool` | Whether the name is a `minecraft:` preset. |
| `resolveName(string $name) : ?string` | Full name of a preset; accepts the short vanilla form (`"free"` → `"minecraft:free"`). |
| `has(string $name)`, `get(string $name) : ?Preset` | Lookup (short vanilla form accepted). |
| `getIndex(string $name) : int` | Network index. Throws `InvalidArgumentException` (*Unknown camera preset "…". Registered presets: …*) when unknown. |
| `getByIndex(int $index) : ?Preset` | Reverse lookup. |
| `all() : array<string, Preset>`, `getNames() : string[]` | Every preset, in index order. |
| `createPacket() : CameraPresetsPacket` | The packet with the whole list. |
| `sendTo(Player ...$players)`, `sendToAll()` | Sends the list. |

`Camera::sendPresets()` sends the list to one player.

## Tips

- A preset that inherits from `minecraft:free` and has a `position`/`rotation` is a fixed "security camera": `usePreset("myserver:gate_cam")` puts the player's camera there in one call.
- Presets based on `follow_orbit` / `fixed_boom` follow the player — combine them with `Camera::attachToEntity()` to follow another entity, or with `Camera::targetEntity()` to keep an entity in view.
- After changing presets in `config.yml`, restart the server; `/cinematic reload` does not re-read `config.yml`.
