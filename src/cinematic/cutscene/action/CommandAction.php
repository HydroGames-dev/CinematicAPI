<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\cutscene\CutscenePlayer;
use cinematic\util\Json;
use pocketmine\console\ConsoleCommandSender;
use function ltrim;

/**
 * Runs a command, as the console (default) or as the viewer. Supports placeholders: `give {player} diamond 1`.
 */
final class CommandAction implements CutsceneAction{

	public function __construct(
		private string $command,
		private bool $asConsole = true
	){}

	public function getType() : string{
		return "command";
	}

	public function execute(CutscenePlayer $playback) : void{
		$player = $playback->getViewer();
		$server = $player->getServer();
		$command = ltrim(Placeholders::apply($this->command, $player), "/");
		$sender = $this->asConsole ? new ConsoleCommandSender($server, $server->getLanguage()) : $player;
		$server->dispatchCommand($sender, $command);
	}

	public function getDuration() : float{
		return 0.0;
	}

	public function toArray() : array{
		return ["command" => $this->command, "as" => $this->asConsole ? "console" : "player"];
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		return new self(Json::string($data["command"] ?? "", "command"), ($data["as"] ?? "console") !== "player");
	}
}
