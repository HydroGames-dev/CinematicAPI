# Cutscenes

A **cutscene** is a timeline of actions — camera shots, models, paths, fades, titles, sounds, commands, teleports and PHP callbacks — each scheduled at a time in seconds. Cutscenes can be written in PHP or as JSON files in `plugin_data/CinematicAPI/cutscenes/`, and played to any number of players, each with an independent playback.

```php
use cinematic\cutscene\Cutscene;
use cinematic\cutscene\CutscenePlayer;
use cinematic\model\OrbitModel;
use pocketmine\player\Player;

$intro = Cutscene::create("intro")
	->fade(0.0, "black", 0.5, 1.0, 0.5)
	->path(1.0, "spawn_flyover")
	->title(2.0, "§6Welcome", "§7to {world}")
	->sound(2.0, "random.levelup")
	->model(9.0, fn(Player $p) => OrbitModel::around($statue)->radius(8)->duration(5))
	->call(14.0, fn(CutscenePlayer $c) => $c->getViewer()->sendMessage("Have fun!"))
	->end(14.5);

$intro->play($player);
```

```
/cinematic cutscene play welcome
/cinematic cutscene play intro @a
```

## What happens during a cutscene

By default, when a cutscene starts for a player:

- their HUD is hidden (except the touch controls),
- they are frozen (client movement is disabled with `setNoClientPredictions`),
- they can **skip by sneaking**, and the skip hint *"§7Sneak to skip"* is shown in the action bar every 2 seconds (it waits 3 seconds after an `actionbar` event, so that text stays readable),
- the events at time 0 run immediately.

When it ends — finished, skipped or stopped — the camera is reset (`Camera::reset()`: model stopped, view returned, FOV, shake and HUD restored), the player is unfrozen, their invisibility is restored, they are teleported back to where they were when it started, the action bar is cleared, `onEnd` listeners run and `CutsceneEndEvent` is fired.

Starting a cutscene for a player who is already watching one stops the old one first (`StopReason::REPLACED`).

## Settings

| PHP | JSON (`settings`) | Default | Description |
| --- | --- | --- | --- |
| `skippable(bool $skippable = true)` | `skippable` | `true` | The viewer can skip by sneaking (or with `/cinematic skip`). |
| `skipHint(?string $hint)` | `skipHint` | `"§7Sneak to skip"` | Action-bar hint for skippable cutscenes; `null` or `""` hides it. Placeholders are not replaced here. |
| `hideHud(bool $hide = true)` | `hideHud` | `true` | Hide the HUD while playing. |
| `freeze(bool $freeze = true)` | `freeze` | `true` | Freeze the viewer while playing. |
| `invisible(bool $invisible = true)` | `invisible` | `false` | Make the viewer invisible while playing (restored afterwards). |
| `restorePosition(bool $restore = true)` | `restorePosition` | `true` | Teleport the viewer back to where they started when it ends. Turn it off if a `teleport` event should place them somewhere. |
| `end(?float $seconds)` | `duration` (top level) | `null` | Explicit length. |
| `description(string $description)` | `description` (top level) | `""` | Free text. |

Getters: `getName()`, `getDescription()`, `isSkippable()`, `getSkipHint()`, `isHidingHud()`, `isFreezing()`, `isInvisible()`, `isRestoringPosition()`, `getDuration()`, `getEvents()`.

### Length

Without `end()`, a cutscene lasts until its last action is over: the maximum of `time + action duration` over all events (at least 0.05 s). Action durations are:

| Action | Duration used |
| --- | --- |
| `camera` | the shot's ease time |
| `model` | the `duration` parameter, otherwise the model's own length (dolly and crane 5 s, spiral 10 s, `revolutions`, a non-looping path's length). In PHP: the model's `getDuration()` or the `$duration` argument. Models that need the viewer (`"@self"`) cannot be measured in advance and count as 0. |
| `path` | the path's duration ÷ speed |
| `fade` | fadeIn + stay + fadeOut |
| `shake`, `fov` | their duration |
| `title` | fadeIn + stay + fadeOut |
| everything else | 0 |

Models without a duration (for example an endless orbit) count as 0, so add `end()` / `"duration"` when the last thing on screen is such a model.

## Building a cutscene in PHP

Every method takes the event time in seconds as first argument (negative times become 0) and returns the cutscene. Events at the same time run in the order they were added.

| Method | Description |
| --- | --- |
| `Cutscene::create(string $name)` | A new, empty cutscene. |
| `shot(float $time, Shot $shot)` | Moves the camera to a [`Shot`](camera-basics.md#shots), stopping any running model or path. |
| `model(float $time, CameraModel\|Closure $model, float $duration = 0.0)` | Starts a [camera model](camera-models.md). Pass `fn(Player $viewer) : CameraModel` to build one per viewer, or a model object (cloned for every viewer). `$duration` is only used to compute the length when the model has none. |
| `modelType(float $time, string $type, array $params = [])` | Starts a model by [factory type](model-factory.md), exactly like in JSON (`"@self"` = the viewer). |
| `path(float $time, CameraPath\|string $path, PlaybackMode $mode = PlaybackMode::SMOOTH, float $speed = 1.0)` | Plays a camera path (object or saved name). |
| `fade(float $time, Color\|string\|null $color = null, float $fadeIn = 0.5, float $stay = 0.5, float $fadeOut = 0.5)` | Screen fade (`null` = black). |
| `shake(float $time, float $intensity = 0.5, float $duration = 1.0, ShakeType $type = ShakeType::ROTATIONAL)` | Camera shake. |
| `fov(float $time, float $fov, float $duration = 0.0, Ease $ease = Ease::LINEAR)` | Field of view. |
| `resetFov(float $time, float $duration = 0.0, Ease $ease = Ease::LINEAR)` | Restores the FOV. |
| `hud(float $time, bool $visible, array $elements = [])` | Shows/hides HUD elements (`HudElement[]`; empty = all / the cinematic set). |
| `clearCamera(float $time)` | Stops the model and returns the view to the viewer's eyes; the cutscene keeps running. |
| `title(float $time, string $title, string $subtitle = "", float $fadeIn = 0.5, float $stay = 2.0, float $fadeOut = 0.5)` | Title and subtitle. |
| `message(float $time, string $text)` | Chat message. |
| `actionbar(float $time, string $text)` | Action-bar text. |
| `tip(float $time, string $text)` | Tip. |
| `popup(float $time, string $text)` | Popup. |
| `sound(float $time, string $sound, float $volume = 1.0, float $pitch = 1.0)` | Plays a sound by its resource-pack name (`random.levelup`, `music.game.creative`…). |
| `stopSound(float $time, string $sound = "")` | Stops a sound, or every sound when empty. |
| `command(float $time, string $command, bool $asConsole = true)` | Runs a command as the console or as the viewer. |
| `teleport(float $time, Vector3 $position, ?float $yaw = null, ?float $pitch = null, ?string $world = null)` | Teleports the viewer's body (not the camera). |
| `call(float $time, Closure $callback)` | Runs `function(CutscenePlayer $playback) : void`. |
| `at(float $time, CutsceneAction $action)` | Adds any action, including your own. |
| `play(Player ...$players) : list<CutscenePlayer>` | Plays it (same as `Cinematic::playCutscene()`). |

There is no `stopShake()` builder; use `->at($time, EffectAction::stopShake())` (`cinematic\cutscene\action\EffectAction`).

### Models in cutscenes

- Models started by a `model` event do not return the view to the viewer when they finish (`clearOnFinish(false)` is applied to `BaseModel`s), and `path` events do the same: the camera stays on the last frame until the next event or the end of the cutscene. This does not apply to `SequenceModel`s and to `model` events of type `path`; call `clearOnFinish(false)` on them yourself, or use a `path` event.
- A model **object** passed to `model()` is cloned for every viewer, but the clone is shallow: objects it holds (the models of a `SequenceModel`, anchors…) are shared. For cutscenes played to several players at once, prefer the closure form, which builds a fresh model per viewer:

```php
use cinematic\cutscene\Cutscene;
use cinematic\model\DollyModel;
use cinematic\model\FixedModel;
use cinematic\model\SequenceModel;
use pocketmine\player\Player;

$cutscene = Cutscene::create("gate")->model(0.0, fn(Player $viewer) => SequenceModel::of(
	FixedModel::at($a)->lookAt($gate)->duration(3),
	DollyModel::between($a, $b)->lookAt($gate)->duration(5),
)->clearOnFinish(false), 8.0);
```

### Ending early from code

Inside a callback, `$playback->stop()` ends the cutscene and `$playback->skip()` skips it (if skippable). From outside, use `Cinematic::cutscenes()->stop($player)`.

## Cutscene JSON

Files in `plugin_data/CinematicAPI/cutscenes/*.json` are loaded on start and with `/cinematic reload` (or `/cinematic cutscene reload`). The example shipped with the plugin, `welcome.json`:

```json
{
    "format": "cinematic:cutscene",
    "version": 1,
    "name": "welcome",
    "description": "Example: an orbit around the viewer with titles. Play it with /cinematic cutscene play welcome",
    "settings": {
        "skippable": true,
        "skipHint": "§7Sneak to skip",
        "hideHud": true,
        "freeze": true,
        "invisible": false,
        "restorePosition": true
    },
    "duration": 10,
    "events": [
        {"time": 0, "type": "fade", "color": "#000000", "fadeIn": 0, "stay": 0.5, "fadeOut": 1},
        {"time": 0, "type": "model", "model": "spiral", "params": {"center": "@self", "radius_from": 3, "radius_to": 9, "height_from": 1, "height_to": 6, "speed": 36, "duration": 10}},
        {"time": 0.5, "type": "title", "title": "§bWelcome", "subtitle": "§7to the server, {player}", "fadeIn": 0.5, "stay": 3, "fadeOut": 0.5},
        {"time": 1, "type": "sound", "sound": "random.levelup", "volume": 1, "pitch": 1},
        {"time": 5, "type": "actionbar", "text": "§eMade with CinematicAPI"},
        {"time": 8.5, "type": "fade", "color": "#000000", "fadeIn": 1, "stay": 0.5, "fadeOut": 1}
    ]
}
```

Top-level fields: `format` and `version` (written for reference; not checked when reading), `name` (defaults to the file name), `description`, `settings` (all optional, defaults above), `duration` (optional explicit length) and `events`.

Every event has a `time` (seconds, default 0) and a `type`. Invalid events make the whole file fail to load, with a message such as *"Could not load cutscene intro.json: Event #3: Unknown ease …"* in the console.

### Event types

#### `camera`

Moves the camera to a shot (stops any running model or path).

| Field | Default | Description |
| --- | --- | --- |
| `preset` | `minecraft:free` | Camera preset. |
| `position` | — | `[x, y, z]` or `{"x", "y", "z"}`. |
| `rotation` | — | `{"yaw": 0, "pitch": 0}`. |
| `lookAt` | — | Point the client keeps the camera pointed at. |
| `ease` | none (cut) | Ease name of the transition. |
| `easeTime` | 1.0 when `ease` is set | Transition seconds. |
| `viewOffset` | — | `[x, y]` (third person / orbit presets). |
| `entityOffset` | — | `[x, y, z]`. |
| `default` | — | Marks the preset as the player's default camera. |

```json
{"time": 0, "type": "camera", "position": [100, 90, 100], "lookAt": [120, 70, 140]},
{"time": 1, "type": "camera", "position": [110, 80, 120], "lookAt": [120, 70, 140], "ease": "in_out_sine", "easeTime": 3}
```

#### `model`

| Field | Default | Description |
| --- | --- | --- |
| `model` | **required** | [Model type](camera-models.md#model-reference) (`orbit`, `follow`, `dolly`…). |
| `params` | `{}` | Model parameters; the model's duration also counts for the cutscene length. Entities: `"@self"` is the viewer. |

```json
{"time": 2, "type": "model", "model": "orbit", "params": {"center": [0, 70, 0], "radius": 12, "height": 5, "speed": 20, "duration": 8}}
```

#### `path`

| Field | Default | Description |
| --- | --- | --- |
| `path` | **required** | Name of a saved path, or a whole path object embedded in the cutscene (see [JSON Formats](json-formats.md#camera-paths)). |
| `mode` | `smooth` | `smooth`, `keyframe` or `spline`. |
| `speed` | 1.0 | Speed multiplier. |

An unknown path name only logs a warning when the event runs.

```json
{"time": 1, "type": "path", "path": "spawn_flyover", "speed": 0.8}
```

#### `fade`

| Field | Default |
| --- | --- |
| `color` | `"#000000"` (hex, dye name, `black`, `white`) |
| `fadeIn`, `stay`, `fadeOut` | 0.5 each |

#### `shake` and `stop_shake`

| Field | Default |
| --- | --- |
| `intensity` | 0.5 (0–4) |
| `duration` | 1.0 |
| `shakeType` | `"rotational"` (`positional`, `pos`, `rotation`…) |

`{"time": 6, "type": "stop_shake"}` stops every shake.

#### `fov`

| Field | Default | Description |
| --- | --- | --- |
| `fov` | 70 | Degrees. |
| `duration` | 0 | Transition seconds. |
| `ease` | `linear` | Ease name. |
| `reset` | `false` | `true` restores the player's own FOV (ignores `fov`). |

#### `hud`

| Field | Default | Description |
| --- | --- | --- |
| `visible` | `true` | Show (`true`) or hide (`false`). |
| `elements` | `[]` | Element names such as `["hotbar", "crosshair"]`. Empty: hide everything except touch controls / show everything. |

#### `clear`

Stops the running model or path and returns the view to the viewer's eyes. The cutscene keeps running. `{"time": 12, "type": "clear"}`

#### `title`

| Field | Default |
| --- | --- |
| `title` (or `text`) | `""` |
| `subtitle` | `""` |
| `fadeIn`, `stay`, `fadeOut` | 0.5, 2.0, 0.5 (seconds) |

#### `message`, `actionbar`, `tip`, `popup`

| Field | Default |
| --- | --- |
| `text` | `""` |

#### `sound`

| Field | Default | Description |
| --- | --- | --- |
| `sound` | `""` | Resource-pack sound name, e.g. `random.levelup`, `mob.enderdragon.growl`, `music.game.creative`. |
| `volume`, `pitch` | 1.0, 1.0 | |
| `stop` | `false` | `true` stops the sound instead; with an empty `sound`, stops every sound. |

Sounds are played at the camera position, so the viewer always hears them.

#### `command`

| Field | Default | Description |
| --- | --- | --- |
| `command` | `""` | The command, with or without a leading `/`. |
| `as` | `"console"` | `"console"` or `"player"` (runs as the viewer, with their permissions). Case-insensitive; any other value is rejected when the file loads. |

```json
{"time": 9, "type": "command", "command": "give {player} diamond 1"}
```

#### `teleport`

Teleports the viewer's body (not the camera) — useful to load the chunks around the next shot, or, with `restorePosition: false`, to place the player somewhere at the end.

| Field | Default | Description |
| --- | --- | --- |
| `position` | **required** | `[x, y, z]`. |
| `yaw`, `pitch` | keep | Rotation. |
| `world` | current world | World folder name; loaded if needed (an unknown world logs a warning). |

### Placeholders

Texts (titles, subtitles, messages, action bar, tips, popups) and commands support:

| Placeholder | Value |
| --- | --- |
| `{player}`, `{name}` | The viewer's name |
| `{display_name}` | The viewer's display name |
| `{world}` | The viewer's world folder name |
| `{x}`, `{y}`, `{z}` | The viewer's block coordinates |
| `{online}` | Number of online players |

## Playbacks: `CutscenePlayer`

`play()` returns one `cinematic\cutscene\CutscenePlayer` per viewer that actually started (offline players are skipped and a plugin may cancel `CutsceneStartEvent`).

| Method | Description |
| --- | --- |
| `getCutscene()`, `getViewer()`, `getCamera()` | What is playing, to whom. |
| `getElapsed() : float`, `getProgress() : float` | Seconds since the start, 0..1. |
| `isRunning() : bool` | Whether it is still playing. |
| `onEnd(Closure $listener)` | `function(CutscenePlayer $playback, StopReason $reason) : void` — `FINISHED`, `SKIPPED`, `STOPPED`, `REPLACED` or `DISCONNECTED`. |
| `skip() : bool` | Skips it if it is skippable. |
| `stop(StopReason $reason = StopReason::STOPPED)` | Ends it immediately and restores the viewer. |

```php
use cinematic\Cinematic;
use cinematic\cutscene\CutscenePlayer;
use cinematic\model\StopReason;

foreach(Cinematic::playCutscene("intro", $player) as $playback){
	$playback->onEnd(function(CutscenePlayer $playback, StopReason $reason) : void{
		$playback->getViewer()->sendMessage($reason === StopReason::SKIPPED ? "Skipped!" : "Welcome!");
	});
}
```

An action that throws an exception is logged (*Cutscene "intro": title action at 2s failed: …*) and the cutscene continues.

## `CutsceneManager`

`Cinematic::cutscenes()`:

| Method | Description |
| --- | --- |
| `play(Cutscene\|string $cutscene, Player ...$players) : list<CutscenePlayer>` | Plays a cutscene (object or loaded name). Throws `InvalidArgumentException` for an unknown name. |
| `getPlayback(Player $player) : ?CutscenePlayer`, `isWatching(Player $player)` | The player's current playback. |
| `stop(Player $player, StopReason $reason = StopReason::STOPPED) : bool` | Stops the player's cutscene. |
| `skip(Player $player) : bool` | Skips it if skippable. |
| `getActive() : list<CutscenePlayer>`, `stopAll()` | All playbacks. |
| `register(Cutscene $cutscene)` | Makes a cutscene available by name without saving it. |
| `get(string $name)`, `has(string $name)`, `getNames()` | Case-insensitive lookup. |
| `save(Cutscene $cutscene)` | Writes `<name>.json` (throws `InvalidArgumentException` for an invalid name, `LogicException` if the cutscene contains PHP callbacks or closure models). |
| `delete(string $name) : bool` | Forgets it and deletes `<name>.json`. |
| `reload() : int` | Loads every JSON file (code-registered cutscenes are kept). |
| `getDirectory()`, `CutsceneManager::isValidName(string $name)` | Files. |

When a file is loaded, **the file name is the cutscene name**: a different `name` inside the JSON is replaced, so `/cinematic cutscene play <name>`, `save()` and `delete()` always refer to that file. `reload()` forgets cutscenes whose file was deleted and keeps the ones registered from code.

`Cutscene::toArray()`, `toJson()`, `Cutscene::fromArray(array $data, string $fallbackName = "cutscene")` and `Cutscene::fromJson(string $json, string $fallbackName = "cutscene")` convert cutscenes. Cutscenes with `call()` events or closure models cannot be converted (`LogicException`).

## Custom action types

Implement `cinematic\cutscene\action\CutsceneAction` and register a factory, and your action works in PHP **and** in JSON files:

```php
<?php

declare(strict_types=1);

namespace myplugin\cutscene;

use cinematic\cutscene\action\CutsceneAction;
use cinematic\cutscene\CutscenePlayer;
use pocketmine\entity\effect\EffectInstance;
use pocketmine\entity\effect\VanillaEffects;

/** {"time": 3, "type": "myplugin:blind", "seconds": 2} */
final class BlindAction implements CutsceneAction{

	public function __construct(private float $seconds){}

	public function getType() : string{
		return "myplugin:blind";
	}

	public function execute(CutscenePlayer $playback) : void{
		$playback->getViewer()->getEffects()->add(new EffectInstance(VanillaEffects::BLINDNESS(), (int) ($this->seconds * 20)));
	}

	public function getDuration() : float{
		return $this->seconds;
	}

	public function toArray() : array{
		return ["seconds" => $this->seconds];
	}
}
```

```php
use cinematic\cutscene\action\ActionFactory;
use cinematic\util\Json;
use myplugin\cutscene\BlindAction;

// in onEnable(), before cutscene files that use it are (re)loaded
ActionFactory::register("myplugin:blind", fn(array $data) => new BlindAction(Json::float($data["seconds"] ?? 1.0, "seconds")));
```

- `getType()` is the JSON `type` (case-insensitive).
- `toArray()` returns the JSON fields without `time` and `type`.
- The factory receives the whole event object.
- `ActionFactory::fromArray(array $data)` creates an action from an event object and `ActionFactory::getTypes()` lists the registered types.

Because CinematicAPI loads its cutscene files before your plugin is enabled, files using your type fail to load at startup; run `Cinematic::cutscenes()->reload()` after registering it.

## Commands

| Command | Permission |
| --- | --- |
| `/cinematic cutscene list` | `cinematic.command.cutscene` |
| `/cinematic cutscene play <name> [player\|@a]` | `cinematic.command.cutscene` |
| `/cinematic cutscene stop [player\|@a]` | `cinematic.command.cutscene` |
| `/cinematic cutscene info <name>` | `cinematic.command.cutscene` |
| `/cinematic cutscene reload` | `cinematic.command.cutscene` |
| `/cinematic skip` | `cinematic.command.skip` (everyone) |

See [Commands & Permissions](commands-and-permissions.md#cutscenes) and [Events](events.md).
