<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\cutscene\CutscenePlayer;

/**
 * Runs PHP code at a point of the cutscene. Not saveable to JSON.
 *
 * ```php
 * $cutscene->call(5.0, function(CutscenePlayer $playback) : void{
 *     $playback->getViewer()->getInventory()->addItem(VanillaItems::DIAMOND());
 * });
 * ```
 */
final class CallbackAction implements CutsceneAction{

	/**
	 * @phpstan-param \Closure(CutscenePlayer) : void $callback
	 */
	public function __construct(private \Closure $callback){}

	public function getType() : string{
		return "callback";
	}

	public function execute(CutscenePlayer $playback) : void{
		($this->callback)($playback);
	}

	public function getDuration() : float{
		return 0.0;
	}

	public function toArray() : array{
		throw new \LogicException("Callback actions cannot be saved to JSON");
	}
}
