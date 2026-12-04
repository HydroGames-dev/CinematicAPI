<?php

declare(strict_types=1);

namespace cinematic\command;

use cinematic\Loader;
use cinematic\model\StopReason;
use pocketmine\command\CommandSender;
use pocketmine\utils\TextFormat;
use function count;
use function implode;
use function round;
use function strtolower;

/**
 * `/cinematic cutscene ...` and `/cinematic skip`.
 *
 * @internal
 */
final class CutsceneCommands{

	public const PERMISSION = "cinematic.command.cutscene";
	public const SKIP_PERMISSION = "cinematic.command.skip";

	private function __construct(){
		//NOOP
	}

	public static function register(CinematicCommand $command, Loader $plugin) : void{
		$cutscenes = $plugin->getCutsceneManager();
		$command->addSubCommand(
			new SubCommand("cutscene", "cutscene <list|play|stop|info|reload> ...", "Play cutscenes (timelines of camera shots, text, sounds...)", self::PERMISSION, function(CommandSender $sender, array $args) use ($cutscenes) : void{
				$action = strtolower($args[0] ?? "list");
				switch($action){
					case "list":
						$names = $cutscenes->getNames();
						$sender->sendMessage(TextFormat::AQUA . "Cutscenes (" . count($names) . "): " . TextFormat::WHITE . (count($names) > 0 ? implode(", ", $names) : "none, add JSON files to plugin_data/CinematicAPI/cutscenes"));
						return;
					case "play":
						$name = Args::required($args[1] ?? null, "cutscene name");
						$cutscene = $cutscenes->get($name) ?? throw new \InvalidArgumentException("Unknown cutscene \"$name\"");
						$started = $cutscenes->play($cutscene, ...Args::players($sender, $args[2] ?? null));
						$sender->sendMessage(TextFormat::GREEN . "Playing \"{$cutscene->getName()}\" for " . count($started) . " player(s)");
						return;
					case "stop":
						$stopped = 0;
						foreach(Args::players($sender, $args[1] ?? null) as $player){
							$stopped += $cutscenes->stop($player, StopReason::STOPPED) ? 1 : 0;
						}
						$sender->sendMessage(TextFormat::GREEN . "Stopped $stopped cutscene(s)");
						return;
					case "info":
						$name = Args::required($args[1] ?? null, "cutscene name");
						$cutscene = $cutscenes->get($name) ?? throw new \InvalidArgumentException("Unknown cutscene \"$name\"");
						$lines = [TextFormat::AQUA . $cutscene->getName() . TextFormat::GRAY . " (" . round($cutscene->getDuration(), 1) . "s, " . count($cutscene->getEvents()) . " events)" . ($cutscene->getDescription() !== "" ? " - " . $cutscene->getDescription() : "")];
						foreach($cutscene->getEvents() as $event){
							$lines[] = TextFormat::DARK_GRAY . " " . round($event->time, 2) . "s " . TextFormat::WHITE . $event->action->getType();
						}
						$sender->sendMessage(implode("\n", $lines));
						return;
					case "reload":
						$sender->sendMessage(TextFormat::GREEN . "Loaded " . $cutscenes->reload() . " cutscene file(s)");
						return;
					default:
						throw new \InvalidArgumentException("Unknown action \"$action\"");
				}
			}, ["cs", "cutscenes"]),

			new SubCommand("skip", "skip", "Skip the cutscene you are watching", self::SKIP_PERMISSION, function(CommandSender $sender, array $args) use ($cutscenes) : void{
				$player = Args::sender($sender);
				if(!$cutscenes->skip($player)){
					$sender->sendMessage(TextFormat::RED . "There is nothing to skip");
				}
			}),
		);
	}
}
