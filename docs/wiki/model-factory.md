# Model Factory & Custom Models

`cinematic\model\ModelFactory` creates [camera models](camera-models.md) from a **type name** and a map of **parameters**. It is what cutscene JSON files (`"type": "model"`), the `/cinematic model` command, `Cutscene::modelType()` and `Cinematic::playModel()` use, so a model described in one place works in all of them.

```php
use cinematic\Cinematic;

$model = Cinematic::models()->create("orbit", ["center" => [0, 80, 0], "radius" => 12, "speed" => 15, "duration" => 8], $player);
Cinematic::camera($player)->play($model);

// or in one call, for several players
Cinematic::playModel("orbit", ["center" => "@self", "radius" => 8, "duration" => 6], ...$players);
```

```
/cinematic model orbit center=0,80,0 radius=12 speed=15 duration=8
```

```json
{"time": 0, "type": "model", "model": "orbit", "params": {"center": [0, 80, 0], "radius": 12, "speed": 15, "duration": 8}}
```

The built-in types, their aliases and parameters are listed with each model on the [Camera Models](camera-models.md#model-reference) page. `/cinematic models` lists the registered types in game.

## The viewer

`create(string $type, array $params = [], ?Player $viewer = null)` takes the player who will watch the model. The viewer is used for:

- `"@self"` references (see below),
- default entities: `follow`, `shoulder`, `pov` and `attach` follow the viewer when `entity` is omitted; `orbit`, `spiral`, `target` and the fixed-angle types use the viewer when `center`/`target` is omitted,
- default positions: `fixed` and `target` use the viewer's eye position when `position` is omitted, `crane` when `base` is omitted.

In a cutscene the viewer is the player watching it; with `/cinematic model … for=@a` each player is the viewer of their own model.

## Positions

Position parameters accept:

| Form | Example |
| --- | --- |
| JSON list | `[0, 64, 0]` |
| JSON object | `{"x": 0, "y": 64, "z": 0}` |
| Command | `0,64,0`, `~,~5,~` (relative to the sender's feet), `here` (the sender's eyes) |

Rotation parameters (`from_rotation`, `to_rotation` of `dolly`) accept `[yaw, pitch]`, `{"yaw": 0, "pitch": 0}` or, in commands, `90,20`.

## Entity references

Entity parameters (`entity`, and `center`/`target`/`look_at` when given as text) accept:

| Reference | Resolves to |
| --- | --- |
| `"@self"`, `"@viewer"`, `"@s"` | the viewer |
| `"@player:Steve"` | the online player with that full name |
| `"Steve"` | the online player with that full name |
| `"@entity:42"` | the entity with runtime id 42 (any loaded world) |
| `42` (a number) | the entity with runtime id 42 |

The prefixes `@self`, `@entity:` and `@player:` are case-insensitive; player names must be complete (no prefix matching as in commands). A reference that matches nothing throws `InvalidArgumentException` (*"entity": no entity matches "…"*).

Parameters marked *anchor* (`center` of `orbit`/`spiral`, `target` of `target` and the fixed-angle types, `look_at` of `dolly`/`crane`) take **either** a position (list/object) or an entity reference (text). Entity anchors are followed while they move.

## Common parameters

Applied after the type's own factory, to every model that extends `BaseModel`:

| Parameter | Type | Effect |
| --- | --- | --- |
| `duration` | number | `duration()` — seconds |
| `interval` | integer | `interval()` — ticks between updates |
| `preset` | string | `withPreset()` |
| `clear_on_finish` | boolean | `clearOnFinish()` |

`path` models accept `interval` and `clear_on_finish`.

Numbers may be written as numbers or numeric strings (integer parameters drop the decimals). Booleans may be `true`/`false`, `"yes"`/`"no"`, `"on"`/`"off"` or the numbers `1`/`0`, in JSON and in commands. A parameter set to `null` counts as missing. A parameter of the wrong type throws `InvalidArgumentException` naming the parameter.

## `ModelFactory` API

| Method | Description |
| --- | --- |
| `create(string $type, array $params = [], ?Player $viewer = null) : CameraModel` | Creates a model. Throws `InvalidArgumentException` for an unknown type (*Unknown camera model "…". Valid types: …*) or an invalid parameter. |
| `register(string $type, Closure $factory, string $description = "", string ...$aliases)` | Registers (or replaces) a type. The factory is `function(ModelParams $params) : CameraModel`. Names are case-insensitive. |
| `unregister(string $type)` | Removes a type (by name or alias) and its aliases. |
| `has(string $type) : bool` | Whether a type or alias exists. |
| `getTypes() : array<string, string>` | Type ⇒ description, sorted by name. |
| `getAliases() : array<string, string>` | Alias ⇒ type. |

`Cinematic::models()` returns the factory used by the plugin.

## `ModelParams`

The factory closure receives a `cinematic\model\ModelParams` with typed accessors. Every accessor validates the value and throws `InvalidArgumentException` with the parameter name on bad input.

| Method | Description |
| --- | --- |
| `getViewer() : ?Player` | The viewer. |
| `toArray() : array` | The raw parameters. |
| `has(string $key) : bool` | Present and not `null`. |
| `float(string $key, float $default)`, `floatOrNull(string $key)` | Numbers. |
| `int(string $key, int $default)` | Integers. |
| `bool(string $key, bool $default)` | Booleans. |
| `string(string $key, string $default)`, `stringOrNull(string $key)` | Strings. |
| `ease(string $key, Ease $default)` | An [ease name](easing.md#writing-ease-names). |
| `withFloat(string $key, Closure $apply)`, `withBool(string $key, Closure $apply)` | Calls `$apply` with the value only when the parameter is present, so the model keeps its own default otherwise. |
| `vector(string $key, bool $viewerFallback = false) : Vector3` | A required position; with `$viewerFallback`, the viewer's eye position when missing. |
| `vectorOrNull(string $key) : ?Vector3` | An optional position. |
| `rotationOrNull(string $key) : ?Rotation` | `[yaw, pitch]` or `{"yaw", "pitch"}`. |
| `entity(string $key, bool $defaultToViewer = true) : Entity` | An entity reference; the viewer when missing (if allowed). |
| `anchor(string $key, bool $defaultToViewer = true) : Vector3\|Entity` | A position (list/object) or an entity (text). |
| `anchorOrNull(string $key) : Vector3\|Entity\|null` | Optional anchor. |
| `resolveEntity(string $reference) : ?Entity` | Resolves an entity reference. |

## Registering your own model types

Register your types in your plugin's `onEnable()`. They then work in commands, cutscene JSON files and with `playModel()`.

### Configuring a built-in model

```php
<?php

declare(strict_types=1);

namespace myplugin;

use cinematic\Cinematic;
use cinematic\model\CameraModel;
use cinematic\model\ModelParams;
use cinematic\model\OrbitModel;
use pocketmine\math\Vector3;
use pocketmine\plugin\PluginBase;

final class Main extends PluginBase{

	protected function onEnable() : void{
		$lobbyCenter = new Vector3(0, 80, 0);
		Cinematic::models()->register(
			"lobby_flyby",
			fn(ModelParams $p) : CameraModel => OrbitModel::around($lobbyCenter)
				->radius($p->float("radius", 30))
				->height($p->float("height", 12))
				->speed($p->float("speed", 10)),
			"Slow orbit around the lobby",
			"lobby"
		);
	}
}
```

```
/cinematic model lobby_flyby radius=40 duration=20
/cinematic model lobby duration=20
```

```json
{"time": 0, "type": "model", "model": "lobby_flyby", "params": {"radius": 40, "duration": 20}}
```

`duration`, `interval`, `preset` and `clear_on_finish` are applied automatically.

### Exposing a custom model class

With the `HoverModel` from [Camera Models](camera-models.md#writing-your-own-model):

```php
use cinematic\Cinematic;
use cinematic\model\CameraModel;
use cinematic\model\ModelParams;
use myplugin\camera\HoverModel;

Cinematic::models()->register("hover", function(ModelParams $p) : CameraModel{
	return new HoverModel(
		$p->vector("position", true),          // default: the viewer's eyes
		$p->vector("look_at"),                 // required
		$p->float("amplitude", 0.5)
	);
}, "Hovering drone shot", "drone");
```

```
/cinematic model hover look_at=0,64,0 amplitude=1 duration=10
```

### Following entities

```php
use cinematic\Cinematic;
use cinematic\model\CameraModel;
use cinematic\model\FollowModel;
use cinematic\model\ModelParams;

// "boss_cam": follow an entity from far behind, e.g. {"entity": "@entity:57"}
Cinematic::models()->register("boss_cam", fn(ModelParams $p) : CameraModel => FollowModel::behind($p->entity("entity", false))
	->distance($p->float("distance", 12))
	->height($p->float("height", 6))
	->smoothing(3), "Wide chase camera for bosses");
```

`entity("entity", false)` makes the parameter required instead of defaulting to the viewer.

### Using a factory outside the plugin

`new ModelFactory(?PathManager $paths = null)` creates a standalone factory with every built-in type (the `path` type needs a `PathManager`). This is mostly useful for tests and tools.
