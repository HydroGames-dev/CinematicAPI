<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\cutscene\Cutscene;
use pocketmine\event\Cancellable;
use pocketmine\event\CancellableTrait;
use pocketmine\event\player\PlayerEvent;
use pocketmine\player\Player;

/**
 * Called before a cutscene starts for a player. Cancel it to prevent the cutscene.
 */
final class CutsceneStartEvent extends PlayerEvent implements Cancellable{
	use CancellableTrait;

	public function __construct(Player $player, private Cutscene $cutscene){
		$this->player = $player;
	}

	public function getCutscene() : Cutscene{
		return $this->cutscene;
	}
}
