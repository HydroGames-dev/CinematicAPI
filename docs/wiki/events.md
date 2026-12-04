# Events

CinematicAPI fires normal PocketMine-MP events, so any plugin can react to cutscenes, paths and replays with a `Listener`. All event classes are in the `cinematic\event` namespace.

| Event | Extends | Cancellable | Fired |
| --- | --- | --- | --- |
| [`CutsceneStartEvent`](#cutscenestartevent) | `PlayerEvent` | yes | before a cutscene starts for a player |
| [`CutsceneEndEvent`](#cutsceneendevent) | `PlayerEvent` | no | when a cutscene ends for a player |
| [`PathStartEvent`](#pathstartevent) | `PlayerEvent` | no | when a camera path starts playing for a player |
| [`PathEndEvent`](#pathendevent) | `PlayerEvent` | no | when a camera path stops for a player |
| [`ReplayRecordStartEvent`](#replayrecordstartevent) | `Event` | yes | before a recording starts |
| [`ReplayRecordStopEvent`](#replayrecordstopevent) | `Event` | no | when a recording stops |
| [`ReplayPlaybackStartEvent`](#replayplaybackstartevent) | `Event` | yes | before a replay playback starts |
| [`ReplayPlaybackEndEvent`](#replayplaybackendevent) | `Event` | no | when a replay playback ends |

The `getReason()` methods return a `cinematic\model\StopReason`: `FINISHED`, `STOPPED`, `REPLACED`, `SKIPPED`, `DISCONNECTED` or `INVALID` (see [Camera Models](camera-models.md#stop-reasons)).

## CutsceneStartEvent

Called before a cutscene starts for a player (`getPlayer()`). Cancel it to prevent the cutscene for that player: `Cutscene::play()` / `Cinematic::playCutscene()` then do not return a playback for them.

| Method | Returns |
| --- | --- |
| `getCutscene()` | `Cutscene` |

## CutsceneEndEvent

Called when a cutscene ends for a player: finished, skipped, stopped, replaced by another cutscene, or the player left. It is fired after the viewer has been restored (camera, HUD, freeze, position) and after the playback's `onEnd()` listeners.

| Method | Returns |
| --- | --- |
| `getCutscene()` | `Cutscene` |
| `getReason()` | `StopReason` |
| `wasSkipped()` | `bool` — `getReason() === StopReason::SKIPPED` |

## PathStartEvent

Called when a camera path starts playing for a player, right after the first camera position was sent. Fired for every `PathPlayback`: `playPath()`, cutscene `path` events, `path` models, editor previews and replay path cameras.

| Method | Returns |
| --- | --- |
| `getPlayback()` | `PathPlayback` (path, mode, speed, time…) |

## PathEndEvent

Called when a camera path stops playing for a player, for any reason (also `REPLACED` when another model starts, and `DISCONNECTED`). Fired after the playback's `onStop`/`onFinish` listeners.

| Method | Returns |
| --- | --- |
| `getPlayback()` | `PathPlayback` |
| `getReason()` | `StopReason` |

## ReplayRecordStartEvent

Called before a replay recording starts. Cancel it to prevent the recording: `ReplayRecorder::start()` then throws a `LogicException` (*Recording "…" was cancelled by a plugin*) and the recorder is discarded.

| Method | Returns |
| --- | --- |
| `getRecorder()` | `ReplayRecorder` (name, world…; `getReplay()` is still `null`) |

## ReplayRecordStopEvent

Called when a recording stops (by `stop()`, `maxDuration`, world unload or server shutdown). The finished replay can be inspected or modified: the event is fired **before** the recorder's `onStop()` listeners and before the replay is cached and auto-saved, so changes such as `describe()` or `rename()` end up in the saved file.

| Method | Returns |
| --- | --- |
| `getReplay()` | `Replay` |

## ReplayPlaybackStartEvent

Called before a replay starts playing (before the viewers are prepared). Cancel it to prevent the playback: `ReplayManager::play()` / `Cinematic::watchReplay()` then return a `ReplayPlayer` whose `isRunning()` is `false`.

| Method | Returns |
| --- | --- |
| `getReplayPlayer()` | `ReplayPlayer` (`getReplay()`, `getViewers()`…) |

## ReplayPlaybackEndEvent

Called when a replay playback ends, after the viewers were restored and after the playback's `onEnd()` listeners.

| Method | Returns |
| --- | --- |
| `getReplayPlayer()` | `ReplayPlayer` |
| `getReason()` | `StopReason` — `FINISHED`, `STOPPED` (also when the last viewer left), `DISCONNECTED` (every viewer disconnected) or `INVALID` (world unloaded) |

## Example listener

```php
<?php

declare(strict_types=1);

namespace myplugin;

use cinematic\Cinematic;
use cinematic\event\CutsceneEndEvent;
use cinematic\event\CutsceneStartEvent;
use cinematic\event\PathEndEvent;
use cinematic\event\ReplayPlaybackStartEvent;
use cinematic\event\ReplayRecordStopEvent;
use cinematic\model\StopReason;
use pocketmine\event\Listener;
use pocketmine\plugin\PluginBase;

final class Main extends PluginBase implements Listener{

	protected function onEnable() : void{
		$this->getServer()->getPluginManager()->registerEvents($this, $this);
	}

	/** Players in a match never get the lobby intro. */
	public function onCutsceneStart(CutsceneStartEvent $event) : void{
		if($event->getCutscene()->getName() === "lobby_intro" && $event->getPlayer()->getWorld()->getFolderName() !== "lobby"){
			$event->cancel();
		}
	}

	/** Reward players who watched the whole intro. */
	public function onCutsceneEnd(CutsceneEndEvent $event) : void{
		if($event->getCutscene()->getName() === "lobby_intro" && $event->getReason() === StopReason::FINISHED){
			$event->getPlayer()->sendMessage("§aThanks for watching!");
		}
	}

	public function onPathEnd(PathEndEvent $event) : void{
		$this->getLogger()->debug($event->getPlayer()->getName() . " stopped path " . $event->getPlayback()->getPath()->getName() . " (" . $event->getReason()->value . ")");
	}

	/** Only one replay at a time on this server. */
	public function onReplayStart(ReplayPlaybackStartEvent $event) : void{
		foreach(Cinematic::replays()->getPlaybacks() as $playback){
			if($playback->isRunning()){
				$event->cancel();
				return;
			}
		}
	}

	/** Add the date to every replay description before it is saved. */
	public function onRecordStop(ReplayRecordStopEvent $event) : void{
		$replay = $event->getReplay();
		$replay->describe(trim($replay->getDescription() . " (" . date("Y-m-d", $replay->getRecordedAt()) . ")"));
	}
}
```
