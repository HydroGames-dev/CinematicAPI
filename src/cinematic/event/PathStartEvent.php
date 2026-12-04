<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\path\PathPlayback;
use pocketmine\event\player\PlayerEvent;
use pocketmine\player\Player;

/**
 * Called when a camera path starts playing for a player.
 */
final class PathStartEvent extends PlayerEvent{

	public function __construct(Player $player, private PathPlayback $playback){
		$this->player = $player;
	}

	public function getPlayback() : PathPlayback{
		return $this->playback;
	}
}
