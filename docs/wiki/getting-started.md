# Getting Started

A five-minute tour. Part 1 only uses commands (you need operator rights), part 2 shows the same features from PHP.

## Part 1 — in game, no code

### 1. Play the example cutscene

```
/cinematic cutscene play welcome
```

The camera fades in, spirals around you while a title and a sound play, then fades out and gives the view back. Sneak to skip it. The cutscene is the file `plugin_data/CinematicAPI/cutscenes/welcome.json` — open it to see how it is built ([Cutscenes](cutscenes.md)).

### 2. Effects

```
/cinematic fade black 0.5 1 0.5
/cinematic shake 1 2 positional
/cinematic fov 30 2
/cinematic fov reset 1
/cinematic hud hide
/cinematic hud show
```

### 3. Camera presets

```
/cinematic presets
/cinematic preset third_person_front
/cinematic preset cinematic:over_shoulder
/cinematic reset
```

`/cinematic reset` gives you your normal view back (it also stops models and resets FOV, shake and HUD).

### 4. Camera models

Models are camera behaviours that the server updates every tick:

```
/cinematic models
/cinematic model orbit center=here radius=8 height=3 speed=30 duration=10
/cinematic model topdown distance=25
/cinematic model dolly to=~10,~5,~10 duration=5
/cinematic stop
```

`here` is your eye position, `~` coordinates are relative to your feet. Without `duration` a model runs until it is stopped ([Camera Models](camera-models.md)).

### 5. Make a camera path in game

```
/cinematic editor tour
```

You get a hotbar of tools. Fly to a spot, look somewhere nice and use the **emerald** (*Add keyframe*). Repeat a few times, then use the **nether star** (*Preview*). Use the **slimeball** (*Save & exit*) when you like it, and play it:

```
/cinematic path play tour
/cinematic path info tour
```

Or generate one: `/cinematic path generate orbit spawn_orbit center=here radius=20 height=8 duration=15`. See [In-game Path Editor](path-editor.md) and [Paths & Keyframes](paths-and-keyframes.md).

### 6. Record and watch a replay

```
/cinematic replay record test 60
```

…walk around, place and break some blocks, then:

```
/cinematic replay stop test
/cinematic replay play test
/cinematic replay follow <your name>
/cinematic replay speed 0.5
/cinematic replay leave
```

The world itself is never changed by a replay; the recorded blocks are only shown to the viewers. See [Replays](replays.md).

## Part 2 — from PHP

Add `depend: [CinematicAPI]` to your `plugin.yml` ([Installation](installation.md#using-the-api-from-your-plugin)). Everything starts at `cinematic\Cinematic`.

### A complete example plugin

This plugin shows a small camera intro when a player joins:

```php
<?php

declare(strict_types=1);

namespace myplugin;

use cinematic\camera\Camera;
use cinematic\Cinematic;
use cinematic\model\OrbitModel;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerJoinEvent;
use pocketmine\player\Player;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;

final class Main extends PluginBase implements Listener{

	protected function onEnable() : void{
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
	}

	public function onJoin(PlayerJoinEvent $event) : void{
		$player = $event->getPlayer();
		//wait two seconds so the client has loaded the world
		$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{
			if($player->isOnline()){
				$this->intro($player);
			}
		}), 40);
	}

	private function intro(Player $player) : void{
		$spawn = $player->getWorld()->getSpawnLocation()->asVector3();

		Cinematic::camera($player)
			->hideHud()
			->fade("black", 0.3, 0.4, 0.8)
			->play(
				OrbitModel::around($spawn)
					->radius(12)
					->height(6)
					->speed(25)
					->revolutions(1)
					->onFinish(fn(Camera $camera) => $camera->reset())
			);
	}
}
```

When the orbit has done one full turn it finishes, the view returns to the player (models clear the camera when they finish by themselves) and `reset()` shows the HUD again.

### Move the camera

```php
use cinematic\camera\Ease;
use cinematic\Cinematic;
use pocketmine\math\Vector3;

$camera = Cinematic::camera($player);
$camera->moveTo(new Vector3(0, 100, 0), lookAt: new Vector3(20, 64, 20), duration: 4.0, ease: Ease::IN_OUT_SINE);
// …later
$camera->reset();
```

### Play a model

```php
use cinematic\Cinematic;

Cinematic::camera($player)->follow($racer, distance: 6.0, height: 2.5)->smoothing(5)->duration(20);
Cinematic::playModel("topdown", ["target" => "@self", "distance" => 30, "duration" => 10], $player);
```

### Play a path

```php
use cinematic\camera\Ease;
use cinematic\Cinematic;
use cinematic\path\CameraPath;
use pocketmine\math\Vector3;

$castle = new Vector3(0, 70, 0);
$path = CameraPath::create("castle_intro")
	->lookingAt(new Vector3(0, 90, -40), $castle)
	->lookingAt(new Vector3(30, 80, -10), $castle, duration: 4)
	->lookingAt(new Vector3(30, 70, 30), $castle, duration: 4, ease: Ease::OUT_SINE, hold: 1);

Cinematic::camera($player)->playPath($path);
Cinematic::paths()->save($path); // plugin_data/CinematicAPI/paths/castle_intro.json
```

### Play a cutscene

```php
use cinematic\Cinematic;
use cinematic\cutscene\Cutscene;
use cinematic\cutscene\CutscenePlayer;

Cutscene::create("hello")
	->fade(0.0, "black", 0.5, 1.0, 0.5)
	->title(0.5, "§6Hello", "§7{player}")
	->sound(0.5, "random.levelup")
	->modelType(1.0, "orbit", ["center" => "@self", "radius" => 6, "duration" => 6])
	->call(7.0, fn(CutscenePlayer $playback) => $playback->getViewer()->sendMessage("Done!"))
	->play($player);

Cinematic::playCutscene("welcome", $player); // a cutscene loaded from JSON
```

### Record and watch a replay

```php
use cinematic\Cinematic;

$recorder = Cinematic::record("duel", $player->getWorld())
	->around($player->getPosition(), 40)
	->maxDuration(120)
	->start();

// …later
$replay = $recorder->stop(); // saved to plugin_data/CinematicAPI/replays/duel.replay
Cinematic::watchReplay($replay, $player)->speed(0.5)->follow($player->getName());
```

### Stop everything

```php
Cinematic::stop($player); // cutscene, replay, editor and camera
```

## Where next?

- [The Cinematic Facade](the-cinematic-facade.md) and [Camera Basics](camera-basics.md) for the details.
- [Recipes](recipes.md) for complete, real-world examples.
