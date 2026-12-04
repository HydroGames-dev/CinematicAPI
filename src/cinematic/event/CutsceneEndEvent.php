<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\cutscene\Cutscene;
use cinematic\model\StopReason;
use pocketmine\event\player\PlayerEvent;
use pocketmine\player\Player;

/**
 * Called when a cutscene ends for a player: finished, skipped, stopped or the player left.
 */
final class CutsceneEndEvent extends PlayerEvent{

	public function __construct(Player $player, private Cutscene $cutscene, private StopReason $reason){
		$this->player = $player;
	}

	public function getCutscene() : Cutscene{
		return $this->cutscene;
	}

	public function getReason() : StopReason{
		return $this->reason;
	}

	public function wasSkipped() : bool{
		return $this->reason === StopReason::SKIPPED;
	}
}
