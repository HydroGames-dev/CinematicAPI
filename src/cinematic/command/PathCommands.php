<?php

declare(strict_types=1);

namespace cinematic\command;

use cinematic\camera\Ease;
use cinematic\Loader;
use cinematic\model\ModelParams;
use cinematic\path\PathGenerator;
use cinematic\path\PathManager;
use cinematic\path\PathPlayback;
use cinematic\path\PlaybackMode;
use pocketmine\command\CommandSender;
use pocketmine\player\Player;
use pocketmine\utils\TextFormat;
use function array_slice;
use function count;
use function implode;
use function round;
use function strtolower;

/**
 * Path sub-commands: list, play, info, delete, copy, reverse, generate.
 *
 * @internal
 */
final class PathCommands{

	public const PERMISSION = "cinematic.command.path";

	private function __construct(){
		//NOOP
	}

	public static function register(CinematicCommand $command, Loader $plugin) : void{
		$paths = $plugin->getPathManager();
		$cameras = $plugin->getCameraManager();

		$command->addSubCommand(new SubCommand(
			"path",
			"path <list|play|info|delete|copy|reverse|generate|reload> ...",
			"Manage and play camera paths",
			self::PERMISSION,
			function(CommandSender $sender, array $args) use ($paths, $cameras) : void{
				$action = strtolower($args[0] ?? "list");
				switch($action){
					case "list":
						$names = $paths->getNames();
						$sender->sendMessage(TextFormat::AQUA . "Paths (" . count($names) . "): " . TextFormat::WHITE . (count($names) > 0 ? implode(", ", $names) : "none yet, create one with /cinematic editor <name>"));
						return;

					case "play":
						$name = Args::required($args[1] ?? null, "path name");
						$path = $paths->get($name) ?? throw new \InvalidArgumentException("Unknown path \"$name\"");
						$mode = PlaybackMode::fromString($args[3] ?? "smooth");
						$speed = Args::float($args[4] ?? null, "speed", 1.0, 0.05, 20.0);
						foreach(Args::players($sender, $args[2] ?? null) as $player){
							$cameras->get($player)->play((new PathPlayback($path, $mode))->speed($speed));
						}
						$sender->sendMessage(TextFormat::GREEN . "Playing \"{$path->getName()}\" (" . round($path->getDuration() / $speed, 1) . "s)");
						return;

					case "info":
						$name = Args::required($args[1] ?? null, "path name");
						$path = $paths->get($name) ?? throw new \InvalidArgumentException("Unknown path \"$name\"");
						$lines = [
							TextFormat::AQUA . $path->getName() . TextFormat::GRAY . ($path->getDescription() !== "" ? " - " . $path->getDescription() : ""),
							TextFormat::GRAY . "Keyframes: " . TextFormat::WHITE . $path->count() . TextFormat::GRAY . "  Duration: " . TextFormat::WHITE . round($path->getDuration(), 2) . "s" . TextFormat::GRAY . "  Length: " . TextFormat::WHITE . round($path->getLength(), 1) . " blocks",
							TextFormat::GRAY . "Interpolation: " . TextFormat::WHITE . $path->getInterpolation()->value . TextFormat::GRAY . "  Loop: " . TextFormat::WHITE . ($path->isLooping() ? "yes" : "no") . TextFormat::GRAY . "  World: " . TextFormat::WHITE . ($path->getWorld() ?? "any"),
						];
						foreach($path->getKeyframes() as $i => $keyframe){
							$p = $keyframe->getPosition();
							$lines[] = TextFormat::DARK_GRAY . " #" . ($i + 1) . TextFormat::GRAY . " " . round($p->x, 1) . " " . round($p->y, 1) . " " . round($p->z, 1)
								. " in " . $keyframe->getDuration() . "s" . ($keyframe->getHold() > 0 ? " hold " . $keyframe->getHold() . "s" : "")
								. " " . $keyframe->getEase()->value . ($keyframe->getLookAt() !== null ? " look-at" : "");
						}
						$sender->sendMessage(implode("\n", $lines));
						return;

					case "delete":
						$name = Args::required($args[1] ?? null, "path name");
						$sender->sendMessage($paths->delete($name) ? TextFormat::GREEN . "Deleted \"$name\"" : TextFormat::RED . "Unknown path \"$name\"");
						return;

					case "copy":
					case "reverse":
						$name = Args::required($args[1] ?? null, "path name");
						$target = Args::required($args[2] ?? null, "new name");
						$path = $paths->get($name) ?? throw new \InvalidArgumentException("Unknown path \"$name\"");
						$copy = $action === "reverse" ? $path->reversed()->rename($target) : $path->copy($target);
						$paths->save($copy);
						$sender->sendMessage(TextFormat::GREEN . "Saved \"$target\"");
						return;

					case "generate":
						self::generate($sender, $paths, array_slice($args, 1));
						return;

					case "reload":
						$sender->sendMessage(TextFormat::GREEN . "Loaded " . $paths->reload() . " path file(s)");
						return;

					default:
						throw new \InvalidArgumentException("Unknown action \"$action\"");
				}
			},
			["paths"]
		));
	}

	/**
	 * /cinematic path generate <orbit|spiral|line|figure8|crane> <name> key=value...
	 *
	 * @param string[] $args
	 */
	private static function generate(CommandSender $sender, PathManager $paths, array $args) : void{
		$type = strtolower(Args::required($args[0] ?? null, "generator (orbit, spiral, line, figure8, crane)"));
		$name = Args::required($args[1] ?? null, "path name");
		if(!PathManager::isValidName($name)){
			throw new \InvalidArgumentException("Invalid path name \"$name\"");
		}
		$player = $sender instanceof Player ? $sender : null;
		$p = new ModelParams(Args::keyValues(array_slice($args, 2), $player), $player);
		$path = match($type){
			"orbit", "circle" => PathGenerator::orbit($name, $p->vector("center", true), $p->float("radius", 10.0), $p->float("height", 5.0), $p->float("duration", 12.0), $p->int("points", 12), $p->float("degrees", 360.0), $p->float("start_angle", 0.0), $p->float("look_height", 0.0)),
			"spiral", "helix" => PathGenerator::spiral($name, $p->vector("center", true), $p->float("radius_from", 4.0), $p->float("radius_to", 14.0), $p->float("height_from", 1.0), $p->float("height_to", 12.0), $p->float("turns", 1.0), $p->float("duration", 15.0), $p->int("points", 12), $p->float("start_angle", 0.0)),
			"line", "dolly" => PathGenerator::line($name, $p->vector("from", true), $p->vector("to"), $p->vectorOrNull("look_at"), $p->float("duration", 5.0), $p->ease("ease", Ease::IN_OUT_SINE)),
			"figure8", "figure_eight", "eight" => PathGenerator::figureEight($name, $p->vector("center", true), $p->float("radius", 12.0), $p->float("height", 6.0), $p->float("duration", 16.0), $p->int("points", 16)),
			"crane", "rise" => PathGenerator::crane($name, $p->vector("base", true), $p->float("from_height", 1.0), $p->float("to_height", 12.0), $p->float("duration", 6.0), $p->float("back", 6.0)),
			default => throw new \InvalidArgumentException("Unknown generator \"$type\" (orbit, spiral, line, figure8, crane)")
		};
		if($player !== null){
			$path->world($player->getWorld()->getFolderName())->author($player->getName());
		}
		$paths->save($path);
		$sender->sendMessage(TextFormat::GREEN . "Generated \"$name\": " . $path->count() . " keyframes, " . round($path->getDuration(), 1) . "s. " . TextFormat::GRAY . "Play it with /cinematic path play $name or edit it with /cinematic editor $name");
	}
}
