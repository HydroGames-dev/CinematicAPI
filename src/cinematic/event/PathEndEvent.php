<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\model\StopReason;
use cinematic\path\PathPlayback;
use pocketmine\event\player\PlayerEvent;
use pocketmine\player\Player;

/**
 * Called when a camera path stops playing for a player, for any reason.
 */
final class PathEndEvent extends PlayerEvent{

	public function __construct(Player $player, private PathPlayback $playback, private StopReason $reason){
		$this->player = $player;
	}

	public function getPlayback() : PathPlayback{
		return $this->playback;
	}

	public function getReason() : StopReason{
		return $this->reason;
	}
}
