<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;

/**
 * A camera model is a behaviour that drives a {@see Camera} over time: orbiting a point, following an entity,
 * playing a path... Models are ticked every server tick while active.
 *
 * Most models extend {@see BaseModel}, which handles durations, update intervals and smooth client-side easing.
 * Implement this interface directly for full control.
 */
interface CameraModel{

	/** Short identifier, e.g. "orbit". */
	public function getName() : string;

	/** Called once when the model becomes active on a camera. */
	public function start(Camera $camera) : void;

	/**
	 * Called every server tick while active.
	 *
	 * @param float $deltaSeconds real time since the previous tick
	 * @return bool true to keep running, false when the model has finished
	 */
	public function tick(Camera $camera, float $deltaSeconds) : bool;

	/** Called exactly once when the model stops for any reason. */
	public function stop(Camera $camera, StopReason $reason) : void;

	/** Whether the camera should return to the player when this model finishes by itself. */
	public function shouldClearOnFinish() : bool;
}
