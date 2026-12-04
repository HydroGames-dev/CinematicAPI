<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use pocketmine\player\Player;
use function count;
use function str_replace;

/**
 * Replaces {player}, {display_name}, {world}, {x}, {y}, {z} and {online} in cutscene texts and commands.
 */
final class Placeholders{

	private function __construct(){
		//NOOP
	}

	public static function apply(string $text, Player $player) : string{
		$position = $player->getPosition();
		return str_replace(
			["{player}", "{name}", "{display_name}", "{world}", "{x}", "{y}", "{z}", "{online}"],
			[
				$player->getName(),
				$player->getName(),
				$player->getDisplayName(),
				$player->getWorld()->getFolderName(),
				(string) $position->getFloorX(),
				(string) $position->getFloorY(),
				(string) $position->getFloorZ(),
				(string) count($player->getServer()->getOnlinePlayers()),
			],
			$text
		);
	}
}
