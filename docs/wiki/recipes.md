# Recipes

Ready-made solutions for common situations. Recipes marked **no PHP** only use commands, `config.yml` and JSON files; the others are snippets for your own plugin (add `depend: [CinematicAPI]` to its `plugin.yml`, see [Installation](installation.md#using-the-api-from-your-plugin)).

A few rules apply to every recipe:

- The client only has the chunks around the **player**, not around the camera. Keep the camera within the player's view distance, or teleport the player close to what the camera shows (a cutscene can do that and bring them back).
- Create a **new model for every player**. A model keeps its own state (elapsed time, smoothed position…), so one instance must not be played on two cameras.
- Coordinates in the examples are placeholders: take yours with F3-style coordinates in game, `/cinematic editor`, or the [web editor](web-tools.md).

## Intro cutscene for new players

Play a cutscene the first time a player joins. The short delay lets the client finish loading the world before the camera moves.

```php
<?php

declare(strict_types=1);

namespace myplugin;

use cinematic\Cinematic;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerJoinEvent;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;

final class Main extends PluginBase implements Listener{

	protected function onEnable() : void{
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
	}

	public function onJoin(PlayerJoinEvent $event) : void{
		$player = $event->getPlayer();
		if($player->hasPlayedBefore()){
			return;
		}
		$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{
			if($player->isConnected() && Cinematic::cutscenes()->has("welcome")){
				Cinematic::playCutscene("welcome", $player);
			}
		}), 40);
	}
}
```

`welcome` is the example cutscene created on the first start (`plugin_data/CinematicAPI/cutscenes/welcome.json`). Edit it, or build your own with the [cutscene builder](web-tools.md). Players can skip it by sneaking; set `"skippable": false` to force it.

## Map tour without code (**no PHP**)

Fly every player over a map with a title, then bring them back where they were.

1. Stand in the map and record a path with the [path editor](path-editor.md): `/cinematic editor desert_tour`, place keyframes with the *Add* tool, then `/cinematic editor exit save`. (Or generate one: `/cinematic path generate orbit desert_tour center=0,80,0 radius=60 height=25 duration=20`.)
2. Create `plugin_data/CinematicAPI/cutscenes/desert_tour.json`:

```json
{
    "name": "desert_tour",
    "settings": {"skippable": true, "hideHud": true, "freeze": true, "invisible": true, "restorePosition": true},
    "events": [
        {"time": 0, "type": "fade", "color": "black", "fadeIn": 0, "stay": 1, "fadeOut": 1},
        {"time": 0, "type": "teleport", "position": [0, 70, 0], "world": "desert"},
        {"time": 0.5, "type": "path", "path": "desert_tour"},
        {"time": 1.5, "type": "title", "title": "§6Desert Temple", "subtitle": "§7Enjoy the view, {player}", "fadeIn": 0.5, "stay": 3, "fadeOut": 0.5},
        {"time": 1.5, "type": "sound", "sound": "random.levelup"}
    ]
}
```

3. `/cinematic cutscene reload`, then `/cinematic cutscene play desert_tour @a`.

The teleport puts the (frozen, invisible) players in the map so their client loads it; `restorePosition` takes them back at the end, also across worlds. The cutscene ends when the path ends. Another plugin (NPC, portal, minigame) can start the tour by running the same command from the console.

## Lobby camera

An endless slow orbit around the lobby while players wait, removed when they leave the lobby.

```php
use cinematic\Cinematic;
use cinematic\model\OrbitModel;
use pocketmine\math\Vector3;
use pocketmine\player\Player;

public function startLobbyCamera(Player $player) : void{
	$player->setNoClientPredictions(true); // the player cannot walk away
	Cinematic::camera($player)
		->hideHud()
		->play(OrbitModel::around(new Vector3(0.5, 72, 0.5))
			->radius(35)
			->height(18)
			->speed(6)          // degrees per second
			->lookOffset(-4));  // aim a bit below the centre
	// no duration(): the orbit runs until it is stopped
}

public function stopLobbyCamera(Player $player) : void{
	$player->setNoClientPredictions(false);
	Cinematic::camera($player)->showHud()->stop(); // stop() also gives the view back
}
```

Without PHP: `/cinematic model orbit center=0.5,72,0.5 radius=35 height=18 speed=6 for=Steve` and `/cinematic reset Steve`.

## Security cameras (**no PHP**)

Presets can carry a fixed position and rotation, which makes them perfect for CCTV-style views. Add them to `config.yml` and restart:

```yaml
presets:
  - name: myserver:cctv_gate
    inherit: minecraft:free
    position: [12, 70, -30]
    rotation: {yaw: 135, pitch: 25}
  - name: myserver:cctv_vault
    inherit: minecraft:free
    position: [-40, 58, 8]
    rotation: {yaw: 270, pitch: 35}
```

Switch a player between them (with a smooth 1-second move between cameras) and back:

```
/cinematic preset myserver:cctv_gate Steve
/cinematic preset myserver:cctv_vault Steve 1
/cinematic reset Steve
```

The same as a looping slideshow from PHP — one `SequenceModel` per viewer:

```php
use cinematic\Cinematic;
use cinematic\model\FixedModel;
use cinematic\model\SequenceModel;
use pocketmine\math\Vector3;

Cinematic::camera($guard)->play(SequenceModel::of(
	FixedModel::at(new Vector3(12, 70, -30))->lookAt(new Vector3(0, 64, -20))->duration(5),
	FixedModel::at(new Vector3(-40, 58, 8))->lookAt(new Vector3(-30, 52, 8))->duration(5),
	FixedModel::at(new Vector3(5, 80, 40))->rotation(180, 45)->duration(5)
)->loop());
```

## Boss reveal

A short, unskippable shot that slides towards a boss, then shakes and zooms when its name appears. The cutscene is built in code because it depends on where the boss is.

```php
use cinematic\camera\Ease;
use cinematic\camera\ShakeType;
use cinematic\cutscene\Cutscene;
use cinematic\model\CameraModel;
use cinematic\model\DollyModel;
use pocketmine\entity\Living;
use pocketmine\player\Player;

/** @param Player[] $players */
public function revealBoss(Living $boss, array $players) : void{
	$eye = $boss->getEyePos();
	$facing = $boss->getDirectionVector();
	$from = $eye->addVector($facing->multiply(14))->add(0, 4, 0);
	$to = $eye->addVector($facing->multiply(5))->add(0, 1, 0);

	Cutscene::create("boss_reveal")
		->skippable(false)
		->restorePosition(false)
		->fade(0.0, "black", 0.0, 0.3, 0.7)
		->model(0.0, fn(Player $viewer) : CameraModel => DollyModel::between($from, $to)
			->lookAt($boss)
			->ease(Ease::IN_OUT_SINE)
			->duration(4.0))
		->sound(1.0, "mob.wither.spawn")
		->shake(3.5, 0.6, 1.0, ShakeType::POSITIONAL)
		->fov(3.5, 50.0, 0.3, Ease::OUT_QUAD)
		->title(3.5, "§4§lThe Warden", "§7Guardian of the Deep", 0.2, 2.0, 0.5)
		->resetFov(5.0, 0.5)
		->end(6.0)
		->play(...$players);
}
```

The closure form of `model()` builds a fresh dolly for each viewer. `lookAt($boss)` keeps the boss (at eye level) in frame even if it moves.

## Spectate a player

In game:

```
/cinematic model pov entity=Steve for=Alex                  (through Steve's eyes)
/cinematic model shoulder entity=Steve for=Alex             (over Steve's shoulder)
/cinematic model follow entity=Steve distance=6 for=Alex    (chase camera)
/cinematic reset Alex                                       (back to normal)
```

From PHP, keep the spectator near the target so their client has the chunks, and stop when the target leaves:

```php
use cinematic\Cinematic;
use cinematic\camera\Camera;
use cinematic\model\StopReason;
use pocketmine\player\GameMode;
use pocketmine\player\Player;
use pocketmine\scheduler\ClosureTask;

public function spectate(Player $spectator, Player $target) : void{
	$spectator->setGamemode(GameMode::SPECTATOR);
	$spectator->teleport($target->getPosition());
	$task = $this->getScheduler()->scheduleRepeatingTask(new ClosureTask(function() use ($spectator, $target) : void{
		if($spectator->isConnected() && $target->isConnected() && $target->getWorld() === $spectator->getWorld()){
			$spectator->teleport($target->getPosition()); // only moves the (invisible) spectator, not the camera
		}
	}), 40);

	Cinematic::camera($spectator)->spectate($target)->onStop(function(Camera $camera, StopReason $reason) use ($task) : void{
		$task->cancel();
		$player = $camera->getPlayer();
		if($player->isConnected()){
			$player->setGamemode(GameMode::SURVIVAL);
			$player->sendMessage("§7Spectating ended (" . $reason->value . ")");
		}
	});
}
```

The `pov` model ends by itself (with `StopReason::INVALID`) when the target dies, despawns or disconnects, which also runs the `onStop` listener above.

## Final kill-cam

Record the match, mark every kill, and at the end show everyone the last kill in slow motion from behind the killer.

```php
use cinematic\Cinematic;
use cinematic\replay\Replay;
use cinematic\replay\ReplayRecorder;
use pocketmine\math\Vector3;
use pocketmine\player\Player;
use pocketmine\scheduler\ClosureTask;
use pocketmine\world\World;

private ?ReplayRecorder $recorder = null;

public function onMatchStart(string $matchId, World $world, Vector3 $center) : void{
	$this->recorder = Cinematic::record("match_" . $matchId, $world)
		->around($center, 80)   // only the arena
		->entities(false)       // players only
		->chat(false)
		->start();
}

public function onKill(Player $killer, Player $victim) : void{
	$this->recorder?->mark("kill", ["killer" => $killer->getName(), "victim" => $victim->getName()]);
}

/** @param Player[] $players */
public function onMatchEnd(array $players) : void{
	$recorder = $this->recorder;
	$this->recorder = null;
	if($recorder === null || !$recorder->isRecording()){
		return;
	}
	$replay = $recorder->stop(); // also saved when replays.auto-save is on
	$kills = array_values(array_filter($replay->getMarkers(), fn(array $marker) : bool => $marker["label"] === "kill"));
	$last = $kills[count($kills) - 1] ?? null;
	if($last === null){
		return;
	}

	$playback = Cinematic::watchReplay($replay, ...$players);
	if(!$playback->isRunning()){
		return; // cancelled by a plugin
	}
	$playback
		->seekTick(max(0, $last["tick"] - 4 * Replay::TICKS_PER_SECOND)) // 4 s before the kill
		->speed(0.5)
		->follow((string) $last["data"]["killer"], 5.0, 2.0);

	// 6 s of replay at half speed = 12 s
	$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($playback) : void{
		if($playback->isRunning()){
			$playback->stop();
		}
	}), 12 * 20);
}
```

Viewers are put in spectator mode during the replay and teleported back afterwards (see [Replays](replays.md#what-viewers-experience)).

## Slow-motion replay with a chase camera

In game (`cinematic.command.replay.watch`):

```
/cinematic replay play duel
/cinematic replay speed 0.25
/cinematic replay follow Steve 6
/cinematic replay seek 42
```

From PHP:

```php
use cinematic\Cinematic;

Cinematic::watchReplay("duel", $player)
	->speed(0.25)
	->follow("Steve", 6.0, 2.5)
	->loop();
```

Switch to `->pov("Steve")` or `->orbit("Steve", 8.0)` at any time; `->freeCamera()` gives the viewer their spectator camera back.

## Turn a parkour run into a camera path (**no PHP**)

```
/cinematic replay record parkour_run 40      (record a 40-block cube around you)
... run the course ...
/cinematic replay stop parkour_run
/cinematic replay topath parkour_run Steve parkour_cam 0.25
/cinematic path play parkour_cam
```

The path follows Steve's eyes, with a keyframe every 0.25 seconds. Open it in the [path editor](path-editor.md) (`/cinematic editor parkour_cam`) to smooth it or retime it (`/cinematic editor speed 8`).

## Hit feedback: zoom and shake

A quick "punch" on a critical hit, without any model:

```php
use cinematic\Cinematic;
use cinematic\camera\Ease;
use cinematic\camera\ShakeType;
use pocketmine\scheduler\ClosureTask;

$camera = Cinematic::camera($player);
$camera->fov(60, 0.1, Ease::OUT_QUAD)->shake(0.25, 0.3, ShakeType::POSITIONAL);
$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($camera) : void{
	$camera->resetFov(0.4, Ease::OUT_BACK);
}), 3);
```

## A camera that follows a path at a constant speed

Paths made by hand often have uneven speed. Retime them before playing:

```php
use cinematic\Cinematic;

$path = Cinematic::paths()->get("castle_flyover")?->copy("castle_flyover_even");
if($path !== null){
	$path->setSpeed(6.0);            // 6 blocks per second on every segment
	Cinematic::paths()->save($path); // optional: keep the retimed copy
	Cinematic::playPath($path, $player);
}
```

In game: `/cinematic editor castle_flyover`, `/cinematic editor speed 6`, `/cinematic editor exit save`.
