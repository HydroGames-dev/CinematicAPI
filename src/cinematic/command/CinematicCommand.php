<?php

declare(strict_types=1);

namespace cinematic\command;

use cinematic\Loader;
use pocketmine\command\Command;
use pocketmine\command\CommandSender;
use pocketmine\plugin\Plugin;
use pocketmine\plugin\PluginOwned;
use pocketmine\utils\TextFormat;
use function array_shift;
use function array_slice;
use function array_values;
use function ceil;
use function count;
use function implode;
use function is_numeric;
use function max;
use function min;
use function str_starts_with;
use function strtolower;

/**
 * `/cinematic` (aliases `/cin`, `/cm`): every feature of CinematicAPI from the chat. Run `/cinematic help`.
 *
 * Other plugins can add sub-commands with {@see CinematicCommand::addSubCommand()}.
 */
final class CinematicCommand extends Command implements PluginOwned{

	private const HELP_PAGE_SIZE = 8;

	/**
	 * @var SubCommand[]
	 * @phpstan-var array<string, SubCommand>
	 */
	private array $subCommands = [];

	/** @phpstan-var array<string, string> */
	private array $subCommandAliases = [];

	public function __construct(private Loader $plugin){
		parent::__construct("cinematic", "Cameras, paths, cutscenes and replays", "/cinematic help", ["cin", "cm"]);
		$this->setPermission("cinematic.command");
	}

	public function getOwningPlugin() : Plugin{
		return $this->plugin;
	}

	public function addSubCommand(SubCommand ...$subCommands) : void{
		foreach($subCommands as $subCommand){
			$this->subCommands[strtolower($subCommand->name)] = $subCommand;
			foreach($subCommand->aliases as $alias){
				$this->subCommandAliases[strtolower($alias)] = strtolower($subCommand->name);
			}
		}
	}

	public function getSubCommand(string $name) : ?SubCommand{
		$name = strtolower($name);
		return $this->subCommands[$name] ?? $this->subCommands[$this->subCommandAliases[$name] ?? ""] ?? null;
	}

	/**
	 * @param string[] $args
	 */
	public function execute(CommandSender $sender, string $commandLabel, array $args) : bool{
		$args = array_values($args);
		$name = array_shift($args);
		if($name === null || strtolower($name) === "help" || $name === "?"){
			$this->sendHelp($sender, $args[0] ?? null);
			return true;
		}
		$subCommand = $this->getSubCommand($name);
		if($subCommand === null){
			$sender->sendMessage(TextFormat::RED . "Unknown sub-command \"$name\". " . TextFormat::GRAY . "Try /$commandLabel help");
			return true;
		}
		if(!$this->testPermissionSilent($sender, $subCommand->permission)){
			$sender->sendMessage(TextFormat::RED . "You don't have permission to use /$commandLabel {$subCommand->name}");
			return true;
		}
		try{
			($subCommand->handler)($sender, $args);
		}catch(\InvalidArgumentException|\LogicException $e){
			$sender->sendMessage(TextFormat::RED . $e->getMessage());
			$sender->sendMessage(TextFormat::GRAY . "Usage: /$commandLabel " . $subCommand->usage);
		}
		return true;
	}

	private function sendHelp(CommandSender $sender, ?string $filter) : void{
		$available = [];
		foreach($this->subCommands as $subCommand){
			if($this->testPermissionSilent($sender, $subCommand->permission)){
				if($filter === null || is_numeric($filter) || str_starts_with(strtolower($subCommand->name), strtolower($filter))){
					$available[] = $subCommand;
				}
			}
		}
		if(count($available) === 0){
			$sender->sendMessage(TextFormat::RED . "No matching commands");
			return;
		}
		$pages = (int) max(1, ceil(count($available) / self::HELP_PAGE_SIZE));
		$page = is_numeric($filter) ? (int) max(1, min($pages, (int) $filter)) : 1;
		$shown = $filter !== null && !is_numeric($filter) ? $available : array_slice($available, ($page - 1) * self::HELP_PAGE_SIZE, self::HELP_PAGE_SIZE);

		$lines = [TextFormat::AQUA . "CinematicAPI " . TextFormat::GRAY . "(page $page/$pages, /cinematic help <page|command>)"];
		foreach($shown as $subCommand){
			$lines[] = TextFormat::WHITE . "/cinematic " . $subCommand->usage . TextFormat::GRAY . " - " . $subCommand->description;
		}
		$sender->sendMessage(implode("\n", $lines));
	}
}
