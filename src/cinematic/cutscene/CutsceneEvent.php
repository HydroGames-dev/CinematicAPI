<?php

declare(strict_types=1);

namespace cinematic\cutscene;

use cinematic\cutscene\action\CutsceneAction;

/** An action scheduled at a time (seconds from the start) of a cutscene. */
final class CutsceneEvent{

	public function __construct(
		public readonly float $time,
		public readonly CutsceneAction $action
	){}
}
