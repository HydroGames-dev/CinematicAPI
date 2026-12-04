<?php

declare(strict_types=1);

namespace cinematic\path;

use function strtolower;
use function trim;

/** How a {@see CameraPath} moves between its keyframes. */
enum Interpolation : string{
	/** Straight lines between keyframes. */
	case LINEAR = "linear";
	/** Smooth curve passing through every keyframe (Catmull-Rom spline). */
	case CATMULL_ROM = "catmull_rom";
	/** No movement: the camera cuts from keyframe to keyframe, like a shot list. */
	case STEP = "step";

	public static function fromString(string $name) : self{
		return match(strtolower(trim($name))){
			"linear", "line", "straight" => self::LINEAR,
			"catmull_rom", "catmull-rom", "catmullrom", "catmull", "smooth", "spline", "curve" => self::CATMULL_ROM,
			"step", "cut", "cuts", "none" => self::STEP,
			default => throw new \InvalidArgumentException("Unknown interpolation \"$name\" (use linear, catmull_rom or step)")
		};
	}

	public function next() : self{
		return match($this){
			self::LINEAR => self::CATMULL_ROM,
			self::CATMULL_ROM => self::STEP,
			self::STEP => self::LINEAR,
		};
	}
}
