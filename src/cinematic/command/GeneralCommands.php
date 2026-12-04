<?php

declare(strict_types=1);

namespace cinematic\command;

use cinematic\Cinematic;
use cinematic\Loader;
use pocketmine\command\CommandSender;
use pocketmine\utils\TextFormat;
use function count;

/**
 * `/cinematic version` and `/cinematic reload`.
 *
 * @internal
 */
final class GeneralCommands{

	public const RELOAD_PERMISSION = "cinematic.command.reload";

	private function __construct(){
		//NOOP
	}

	public static function register(CinematicCommand $command, Loader $plugin) : void{
		$command->addSubCommand(
			new SubCommand("version", "version", "Plugin version and statistics", "cinematic.command", function(CommandSender $sender, array $args) use ($plugin) : void{
				$sender->sendMessage(TextFormat::AQUA . "CinematicAPI " . Cinematic::VERSION . TextFormat::GRAY
					. " | paths: " . TextFormat::WHITE . $plugin->getPathManager()->count() . TextFormat::GRAY
					. " | cutscenes: " . TextFormat::WHITE . count($plugin->getCutsceneManager()->getNames()) . TextFormat::GRAY
					. " | replays: " . TextFormat::WHITE . count($plugin->getReplayManager()->getNames()) . TextFormat::GRAY
					. " | presets: " . TextFormat::WHITE . count($plugin->getPresetRegistry()->getNames()) . "\n"
					. TextFormat::GRAY . "Docs & web editor: " . TextFormat::WHITE . "https://hydrogames-dev.github.io/CinematicAPI/");
			}, ["about", "info"]),

			new SubCommand("reload", "reload", "Reload paths and cutscenes from disk", self::RELOAD_PERMISSION, function(CommandSender $sender, array $args) use ($plugin) : void{
				$paths = $plugin->getPathManager()->reload();
				$cutscenes = $plugin->getCutsceneManager()->reload();
				$plugin->getReplayManager()->clearCache();
				$sender->sendMessage(TextFormat::GREEN . "Reloaded $paths path(s) and $cutscenes cutscene(s)");
			}),
		);
	}
}
