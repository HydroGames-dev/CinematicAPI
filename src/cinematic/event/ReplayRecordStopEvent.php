<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\replay\Replay;
use pocketmine\event\Event;

/**
 * Called when a replay recording stops. The finished replay can be inspected, modified or saved.
 */
final class ReplayRecordStopEvent extends Event{

	public function __construct(private Replay $replay){}

	public function getReplay() : Replay{
		return $this->replay;
	}
}
