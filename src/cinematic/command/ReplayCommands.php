<?php

declare(strict_types=1);

namespace cinematic\command;

use cinematic\Loader;
use cinematic\path\PathManager;
use cinematic\replay\ReplayManager;
use cinematic\replay\ReplayPlayer;
use pocketmine\command\CommandSender;
use pocketmine\permission\PermissionManager;
use pocketmine\utils\TextFormat;
use function array_slice;
use function count;
use function date;
use function implode;
use function in_array;
use function round;
use function strtolower;

/**
 * `/cinematic replay ...`: record, list, watch and control replays.
 *
 * @internal
 */
final class ReplayCommands{

	public const PERMISSION = "cinematic.command.replay";
	public const WATCH_PERMISSION = "cinematic.command.replay.watch";

	private function __construct(){
		//NOOP
	}

	public static function register(CinematicCommand $command, Loader $plugin) : void{
		$replays = $plugin->getReplayManager();
		$paths = $plugin->getPathManager();

		PermissionManager::getInstance()->getPermission(self::PERMISSION)?->addChild(self::WATCH_PERMISSION, true);

		$command->addSubCommand(new SubCommand(
			"replay",
			"replay <record|stop|mark|list|info|delete|topath|play|pause|resume|speed|seek|skip|follow|pov|orbit|free|leave> ...",
			"Record and watch replays",
			self::WATCH_PERMISSION,
			function(CommandSender $sender, array $args) use ($replays, $paths, $command) : void{
				$action = strtolower($args[0] ?? "help");
				$manage = ["record", "stop", "mark", "list", "info", "delete", "topath"];
				if(in_array($action, $manage, true) && !$command->testPermissionSilent($sender, self::PERMISSION)){
					throw new \InvalidArgumentException("You don't have permission to manage replays");
				}
				if(in_array($action, $manage, true)){
					self::manage($sender, $replays, $paths, $action, array_slice($args, 1));
				}else{
					self::control($sender, $replays, $action, array_slice($args, 1));
				}
			},
			["replays"]
		));
	}

	/**
	 * @param string[] $args
	 */
	private static function manage(CommandSender $sender, ReplayManager $replays, PathManager $paths, string $action, array $args) : void{
		switch($action){
			case "record":
				$player = Args::sender($sender);
				$name = Args::required($args[0] ?? null, "replay name");
				$recorder = $replays->record($name, $player->getWorld())->author($player->getName());
				if(isset($args[1])){
					$recorder->around($player->getPosition(), Args::float($args[1], "radius", null, 1.0, 10000.0));
				}
				if(isset($args[2])){
					$recorder->maxDuration(Args::float($args[2], "max seconds", null, 1.0));
				}
				$recorder->start();
				$sender->sendMessage(TextFormat::GREEN . "Recording \"$name\"" . (isset($args[1]) ? " within {$args[1]} blocks" : " (whole world)") . ". " . TextFormat::GRAY . "Stop with /cinematic replay stop $name");
				return;

			case "stop":
				$recorders = $replays->getRecorders();
				$name = $args[0] ?? (count($recorders) === 1 ? $recorders[0]->getName() : null);
				$recorder = $replays->getRecorder(Args::required($name, "recording name"));
				if($recorder === null || !$recorder->isRecording()){
					throw new \InvalidArgumentException("No recording called \"$name\" is running");
				}
				$replay = $recorder->stop();
				$sender->sendMessage(TextFormat::GREEN . "Saved replay \"{$replay->getName()}\": " . ReplayPlayer::formatTime($replay->getDuration()) . ", " . count($replay->getActors()) . " actor(s)");
				return;

			case "mark":
				$label = implode(" ", $args);
				$marked = 0;
				foreach($replays->getRecorders() as $recorder){
					if($recorder->isRecording()){
						$recorder->mark($label === "" ? "Marker" : $label);
						$marked++;
					}
				}
				$sender->sendMessage($marked > 0 ? TextFormat::GREEN . "Marker added to $marked recording(s)" : TextFormat::RED . "Nothing is being recorded");
				return;

			case "list":
				$names = $replays->getNames();
				$recording = [];
				foreach($replays->getRecorders() as $recorder){
					if($recorder->isRecording()){
						$recording[] = $recorder->getName() . " (" . ReplayPlayer::formatTime($recorder->getElapsed()) . ")";
					}
				}
				$sender->sendMessage(TextFormat::AQUA . "Replays (" . count($names) . "): " . TextFormat::WHITE . (count($names) > 0 ? implode(", ", $names) : "none")
					. (count($recording) > 0 ? "\n" . TextFormat::RED . "● Recording: " . TextFormat::WHITE . implode(", ", $recording) : ""));
				return;

			case "info":
				$replay = $replays->load(Args::required($args[0] ?? null, "replay name"));
				$actors = [];
				foreach($replay->getActors() as $actor){
					$actors[] = $actor->name . TextFormat::DARK_GRAY . "#" . $actor->id . TextFormat::WHITE;
				}
				$lines = [
					TextFormat::AQUA . $replay->getName() . TextFormat::GRAY . " in " . $replay->getWorld() . ", " . ReplayPlayer::formatTime($replay->getDuration())
						. ($replay->getRecordedAt() > 0 ? ", recorded " . date("Y-m-d H:i", $replay->getRecordedAt()) : "")
						. ($replay->getAuthor() !== "" ? " by " . $replay->getAuthor() : ""),
					TextFormat::GRAY . "Actors: " . TextFormat::WHITE . implode(", ", $actors),
					TextFormat::GRAY . "Changed blocks: " . TextFormat::WHITE . count($replay->getInitialBlocks()),
				];
				foreach($replay->getMarkers() as $marker){
					$lines[] = TextFormat::YELLOW . " ◆ " . ReplayPlayer::formatTime($marker["tick"] / 20) . " " . $marker["label"];
				}
				$sender->sendMessage(implode("\n", $lines));
				return;

			case "delete":
				$name = Args::required($args[0] ?? null, "replay name");
				$sender->sendMessage($replays->delete($name) ? TextFormat::GREEN . "Deleted \"$name\"" : TextFormat::RED . "Unknown replay \"$name\"");
				return;

			case "topath":
				$replay = $replays->load(Args::required($args[0] ?? null, "replay name"));
				$actor = Args::required($args[1] ?? null, "actor name or id");
				$pathName = $args[2] ?? $replay->getName() . "_" . $actor;
				if(!PathManager::isValidName($pathName)){
					throw new \InvalidArgumentException("Invalid path name \"$pathName\"");
				}
				$path = $replay->toCameraPath($actor, $pathName, Args::float($args[3] ?? null, "keyframe spacing", 0.5, 0.05, 10.0));
				$paths->save($path);
				$sender->sendMessage(TextFormat::GREEN . "Saved camera path \"$pathName\" (" . $path->count() . " keyframes, " . round($path->getDuration(), 1) . "s)");
				return;
		}
	}

	/**
	 * @param string[] $args
	 */
	private static function control(CommandSender $sender, ReplayManager $replays, string $action, array $args) : void{
		if($action === "help"){
			$sender->sendMessage(implode("\n", [
				TextFormat::AQUA . "Replay commands:",
				TextFormat::WHITE . "/cinematic replay record <name> [radius] [max seconds]" . TextFormat::GRAY . " - start recording",
				TextFormat::WHITE . "/cinematic replay stop [name]" . TextFormat::GRAY . " - stop and save a recording",
				TextFormat::WHITE . "/cinematic replay mark <label>" . TextFormat::GRAY . " - add a timeline marker",
				TextFormat::WHITE . "/cinematic replay list | info <name> | delete <name>",
				TextFormat::WHITE . "/cinematic replay topath <replay> <actor> [path] [spacing]" . TextFormat::GRAY . " - turn a movement into a camera path",
				TextFormat::WHITE . "/cinematic replay play <name> [player|@a]" . TextFormat::GRAY . " - watch a replay",
				TextFormat::WHITE . "/cinematic replay pause | resume | speed <x> | seek <seconds> | skip <±seconds>",
				TextFormat::WHITE . "/cinematic replay follow <actor> | pov <actor> | orbit <actor> | free | leave",
			]));
			return;
		}
		if($action === "play" || $action === "watch"){
			$name = Args::required($args[0] ?? null, "replay name");
			$viewers = Args::players($sender, $args[1] ?? null);
			$playback = $replays->play($name, ...$viewers);
			$sender->sendMessage($playback->isRunning()
				? TextFormat::GREEN . "Watching \"$name\" (" . ReplayPlayer::formatTime($playback->getDuration()) . "). " . TextFormat::GRAY . "/cinematic replay help for controls"
				: TextFormat::RED . "A plugin prevented the replay from starting");
			return;
		}

		$player = Args::sender($sender);
		$playback = $replays->getPlayback($player) ?? throw new \InvalidArgumentException("You are not watching a replay");
		switch($action){
			case "pause":
				$playback->pause();
				break;
			case "resume":
			case "unpause":
				$playback->resume();
				break;
			case "toggle":
				$playback->togglePause();
				break;
			case "speed":
				$playback->speed(Args::float($args[0] ?? null, "speed", null, ReplayPlayer::MIN_SPEED, ReplayPlayer::MAX_SPEED));
				$player->sendTip("Speed " . $playback->getSpeed() . "x");
				break;
			case "seek":
				$playback->seek(Args::float($args[0] ?? null, "seconds", null, 0.0));
				break;
			case "skip":
				$playback->skip(Args::float($args[0] ?? null, "seconds", 10.0));
				break;
			case "restart":
				$playback->restart();
				break;
			case "follow":
				$playback->follow(Args::required($args[0] ?? null, "actor"), Args::float($args[1] ?? null, "distance", 4.0, 0.5, 64.0));
				break;
			case "pov":
				$playback->pov(Args::required($args[0] ?? null, "actor"));
				break;
			case "orbit":
				$playback->orbit(Args::required($args[0] ?? null, "actor"), Args::float($args[1] ?? null, "radius", 6.0, 1.0, 64.0));
				break;
			case "free":
				$playback->freeCamera();
				break;
			case "leave":
			case "exit":
				$replays->stopWatching($player);
				break;
			default:
				throw new \InvalidArgumentException("Unknown action \"$action\". Try /cinematic replay help");
		}
	}
}
