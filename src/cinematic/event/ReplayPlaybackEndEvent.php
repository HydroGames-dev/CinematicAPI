<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\model\StopReason;
use cinematic\replay\ReplayPlayer;
use pocketmine\event\Event;

/**
 * Called when a replay playback ends.
 */
final class ReplayPlaybackEndEvent extends Event{

	public function __construct(private ReplayPlayer $player, private StopReason $reason){}

	public function getReplayPlayer() : ReplayPlayer{
		return $this->player;
	}

	public function getReason() : StopReason{
		return $this->reason;
	}
}
