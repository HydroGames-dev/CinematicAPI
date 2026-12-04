<?php

declare(strict_types=1);

namespace cinematic;

use cinematic\camera\Camera;
use cinematic\camera\CameraManager;
use cinematic\camera\preset\PresetRegistry;
use cinematic\cutscene\Cutscene;
use cinematic\cutscene\CutsceneManager;
use cinematic\cutscene\CutscenePlayer;
use cinematic\editor\EditorManager;
use cinematic\model\CameraModel;
use cinematic\model\ModelFactory;
use cinematic\model\StopReason;
use cinematic\path\CameraPath;
use cinematic\path\PathManager;
use cinematic\path\PathPlayback;
use cinematic\path\PlaybackMode;
use cinematic\replay\Replay;
use cinematic\replay\ReplayManager;
use cinematic\replay\ReplayPlayer;
use cinematic\replay\ReplayRecorder;
use pocketmine\player\Player;
use pocketmine\world\World;

/**
 * The entry point of CinematicAPI. Every feature is reachable from here:
 *
 * ```php
 * use cinematic\Cinematic;
 *
 * Cinematic::camera($player)->fade()->orbit($statue, radius: 8)->duration(10);   // camera + models
 * Cinematic::playPath("castle_flyover", $player);                                 // saved camera paths
 * Cinematic::playCutscene("intro", ...$players);                                  // timelines
 * $recorder = Cinematic::record("final", $world)->start();                         // replays
 * Cinematic::watchReplay("final", $player)->follow("Steve");
 * ```
 *
 * Add `depend: [CinematicAPI]` to your plugin.yml so this plugin is enabled before yours.
 */
final class Cinematic{

	public const VERSION = "2.0.0";

	private static ?Loader $plugin = null;

	private function __construct(){
		//NOOP
	}

	/** @internal called by the plugin when it is enabled/disabled */
	public static function setPlugin(?Loader $plugin) : void{
		self::$plugin = $plugin;
	}

	public static function isEnabled() : bool{
		return self::$plugin !== null && self::$plugin->isEnabled();
	}

	public static function plugin() : Loader{
		return self::$plugin ?? throw new \LogicException("CinematicAPI is not enabled. Add \"depend: [CinematicAPI]\" to your plugin.yml and only use the API after your plugin is enabled.");
	}

	/** The camera controller of a player. Every player has exactly one. */
	public static function camera(Player $player) : Camera{
		return self::plugin()->getCameraManager()->get($player);
	}

	public static function cameras() : CameraManager{
		return self::plugin()->getCameraManager();
	}

	/** Camera presets that are sent to every player when they join. */
	public static function presets() : PresetRegistry{
		return self::plugin()->getPresetRegistry();
	}

	/** Saved camera paths (`plugin_data/CinematicAPI/paths`). */
	public static function paths() : PathManager{
		return self::plugin()->getPathManager();
	}

	/** Cutscenes (`plugin_data/CinematicAPI/cutscenes`) and running cutscene playbacks. */
	public static function cutscenes() : CutsceneManager{
		return self::plugin()->getCutsceneManager();
	}

	/** Replay recording, storage (`plugin_data/CinematicAPI/replays`) and playback. */
	public static function replays() : ReplayManager{
		return self::plugin()->getReplayManager();
	}

	/** Creates camera models from a type name, used by JSON files and commands. */
	public static function models() : ModelFactory{
		return self::plugin()->getModelFactory();
	}

	/** In-game path editing sessions. */
	public static function editors() : EditorManager{
		return self::plugin()->getEditorManager();
	}

	/**
	 * Plays a camera path for each player.
	 *
	 * @return PathPlayback[]
	 * @phpstan-return list<PathPlayback>
	 */
	public static function playPath(CameraPath|string $path, Player ...$players) : array{
		$playbacks = [];
		foreach($players as $player){
			$playbacks[] = self::camera($player)->playPath($path, PlaybackMode::SMOOTH);
		}
		return $playbacks;
	}

	/**
	 * Creates a camera model by type for each player (see {@see ModelFactory}) and plays it.
	 *
	 * @param mixed[] $params
	 * @return CameraModel[]
	 * @phpstan-return list<CameraModel>
	 */
	public static function playModel(string $type, array $params, Player ...$players) : array{
		$models = [];
		foreach($players as $player){
			$models[] = self::camera($player)->play(self::models()->create($type, $params, $player));
		}
		return $models;
	}

	/**
	 * @return CutscenePlayer[] the playbacks that started (a plugin may cancel some)
	 * @phpstan-return list<CutscenePlayer>
	 */
	public static function playCutscene(Cutscene|string $cutscene, Player ...$players) : array{
		return self::cutscenes()->play($cutscene, ...$players);
	}

	/**
	 * Prepares a replay recording of a world. Configure it, then call `start()`.
	 */
	public static function record(string $name, World $world) : ReplayRecorder{
		return self::replays()->record($name, $world);
	}

	/**
	 * Starts watching a replay (by object or saved name).
	 */
	public static function watchReplay(Replay|string $replay, Player ...$viewers) : ReplayPlayer{
		return self::replays()->play($replay, ...$viewers);
	}

	/**
	 * Stops everything CinematicAPI is doing to a player: cutscene, replay, editor and camera.
	 */
	public static function stop(Player $player) : void{
		$plugin = self::plugin();
		$plugin->getCutsceneManager()->stop($player, StopReason::STOPPED);
		$plugin->getReplayManager()->stopWatching($player);
		$plugin->getEditorManager()->close($player);
		$plugin->getCameraManager()->get($player)->reset();
	}
}
