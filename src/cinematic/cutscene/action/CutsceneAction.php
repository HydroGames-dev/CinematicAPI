<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\cutscene\CutscenePlayer;

/**
 * Something that happens at a point of a cutscene timeline: move the camera, show a title, play a sound...
 *
 * Implement this interface (and register a factory with ActionFactory::register()) to add custom action types
 * that also work in JSON cutscene files.
 */
interface CutsceneAction{

	/** Identifier used in JSON files, e.g. "title". */
	public function getType() : string;

	/** Runs the action for one viewer. */
	public function execute(CutscenePlayer $playback) : void;

	/** How long the action lasts (used to compute the cutscene length automatically). */
	public function getDuration() : float;

	/**
	 * JSON representation without the "time" and "type" keys.
	 *
	 * @return mixed[]
	 */
	public function toArray() : array;
}
