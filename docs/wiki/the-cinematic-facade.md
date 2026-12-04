# The Cinematic Facade

`cinematic\Cinematic` is the entry point of the API. It is a static class: every feature of CinematicAPI is reachable from it, so you never need the plugin instance.

```php
use cinematic\Cinematic;

Cinematic::camera($player)->fade()->orbit($statue, radius: 8)->duration(10); // camera + models
Cinematic::playPath("castle_flyover", $player);                              // saved camera paths
Cinematic::playCutscene("intro", ...$players);                               // timelines
$recorder = Cinematic::record("final", $world)->start();                     // replays
Cinematic::watchReplay("final", $player)->follow("Steve");
```

## Availability

| Member | Description |
| --- | --- |
| `Cinematic::VERSION` | `"2.0.0"` |
| `Cinematic::isEnabled() : bool` | `true` while the CinematicAPI plugin is enabled. Useful with `softdepend`. |
| `Cinematic::plugin() : Loader` | The plugin instance (`cinematic\Loader`). Throws a `LogicException` when CinematicAPI is not enabled. |

Every other method calls `plugin()` internally, so they all throw the same `LogicException` — *"CinematicAPI is not enabled. Add "depend: [CinematicAPI]" to your plugin.yml and only use the API after your plugin is enabled."* — if you call them too early (for example in your plugin's `onLoad()`), or after CinematicAPI was disabled.

```php
use cinematic\Cinematic;

if(Cinematic::isEnabled()){
	Cinematic::camera($player)->fade("black");
}
```

## Accessors

| Method | Returns | What it is |
| --- | --- | --- |
| `camera(Player $player)` | [`Camera`](camera-basics.md) | The camera controller of a player. Every player has exactly one, created on first use. |
| `cameras()` | `CameraManager` | All camera controllers (`get()`, `has()`, `remove()`, `all()`). |
| `presets()` | [`PresetRegistry`](presets.md) | Camera presets sent to every player when they join. |
| `paths()` | [`PathManager`](paths-and-keyframes.md#storing-paths-pathmanager) | Saved camera paths (`plugin_data/CinematicAPI/paths`). |
| `cutscenes()` | [`CutsceneManager`](cutscenes.md#cutscenemanager) | Cutscenes (`plugin_data/CinematicAPI/cutscenes`) and running cutscene playbacks. |
| `replays()` | [`ReplayManager`](replays.md#replaymanager) | Replay recording, storage (`plugin_data/CinematicAPI/replays`) and playback. |
| `models()` | [`ModelFactory`](model-factory.md) | Creates camera models from a type name; used by JSON files and commands. |
| `editors()` | [`EditorManager`](path-editor.md#php-api) | In-game path editing sessions. |

The `Loader` has matching getters (`getCameraManager()`, `getPresetRegistry()`, `getPathManager()`, `getModelFactory()`, `getCutsceneManager()`, `getReplayManager()`, `getEditorManager()`, `getCinematicCommand()`); the facade is just shorter.

## Shortcuts

### `playPath(CameraPath|string $path, Player ...$players) : list<PathPlayback>`

Plays a path (object or saved name) for each player in [smooth mode](paths-and-keyframes.md#playback-modes). Returns one `PathPlayback` per player, so you can attach callbacks. Throws `InvalidArgumentException` (*Unknown camera path "…"*) when a name is not found.

```php
use cinematic\camera\Camera;
use cinematic\Cinematic;

foreach(Cinematic::playPath("castle_flyover", ...$players) as $playback){
	$playback->speed(0.75)->onFinish(fn(Camera $camera) => $camera->getPlayer()->sendMessage("Welcome to the castle!"));
}
```

### `playModel(string $type, array $params, Player ...$players) : list<CameraModel>`

Creates a model by its [factory type name](model-factory.md) for each player (the player is the "viewer", so `@self` and the default positions refer to them) and plays it.

```php
Cinematic::playModel("orbit", ["center" => "@self", "radius" => 8, "duration" => 10], ...$players);
```

### `playCutscene(Cutscene|string $cutscene, Player ...$players) : list<CutscenePlayer>`

Plays a cutscene (object or loaded name) for each player. Returns the playbacks that actually started — a plugin may cancel some with `CutsceneStartEvent`, and offline players are skipped. Throws `InvalidArgumentException` for an unknown name. See [Cutscenes](cutscenes.md).

### `record(string $name, World $world) : ReplayRecorder`

Prepares a replay recording. Configure it, then call `start()`:

```php
$recorder = Cinematic::record("duel", $world)->around($arenaCenter, 40)->maxDuration(300)->start();
```

See [Replays](replays.md#recording).

### `watchReplay(Replay|string $replay, Player ...$viewers) : ReplayPlayer`

Starts watching a replay (object or saved name). See [Replays](replays.md#watching).

### `stop(Player $player) : void`

Stops everything CinematicAPI is doing to a player, in this order: their cutscene (`StopReason::STOPPED`), the replay they watch, their path editor session (**without saving**), then `Camera::reset()`. This is what `/cinematic stop` runs.

## Lifecycle

- CinematicAPI is enabled at the normal plugin load order. With `depend: [CinematicAPI]` it is always enabled before your plugin.
- Every server tick it advances camera models and paths, cutscenes, replay recordings/playbacks and path editors. Models and cutscenes use the time step chosen by the `camera.timing` setting ([Configuration](configuration.md)).
- When a player joins, the preset list is sent to them. When they leave, their editor session, cutscene, replay and camera are stopped.
- When CinematicAPI is disabled it closes editor sessions without saving, stops replay playbacks, stops and saves recordings (with auto-save on), stops cutscenes and resets every camera.
