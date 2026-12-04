<?php

declare(strict_types=1);

namespace cinematic\event;

use cinematic\replay\ReplayRecorder;
use pocketmine\event\Cancellable;
use pocketmine\event\CancellableTrait;
use pocketmine\event\Event;

/**
 * Called before a replay recording starts. Cancel it to prevent the recording.
 */
final class ReplayRecordStartEvent extends Event implements Cancellable{
	use CancellableTrait;

	public function __construct(private ReplayRecorder $recorder){}

	public function getRecorder() : ReplayRecorder{
		return $this->recorder;
	}
}
