<?php

declare(strict_types=1);

namespace cinematic\path;

use cinematic\math\Rotation;
use pocketmine\math\Vector3;

/** The state of a {@see CameraPath} at one point in time. */
final class PathSample{

	public function __construct(
		public readonly Vector3 $position,
		public readonly Rotation $rotation,
		public readonly ?float $fov,
		/** Index of the keyframe the camera is at or moving away from. */
		public readonly int $keyframe,
		/** Eased progress between that keyframe and the next one (0 while holding). */
		public readonly float $segmentProgress
	){}
}
