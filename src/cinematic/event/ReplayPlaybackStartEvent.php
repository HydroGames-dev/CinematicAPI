<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\replay\ReplayPlayer;
use pocketmine\event\Cancellable;
use pocketmine\event\CancellableTrait;
use pocketmine\event\Event;

/**
 * Called before a replay starts playing. Cancel it to prevent the playback.
 */
final class ReplayPlaybackStartEvent extends Event implements Cancellable{
	use CancellableTrait;

	public function __construct(private ReplayPlayer $player){}

	public function getReplayPlayer() : ReplayPlayer{
		return $this->player;
	}
}
