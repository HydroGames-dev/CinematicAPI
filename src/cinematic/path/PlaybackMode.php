<?php

declare(strict_types=1);

namespace cinematic\path;

use function strtolower;
use function trim;

/** How a {@see CameraPath} is sent to the client. */
enum PlaybackMode : string{
	/**
	 * The server samples the path every tick and the client interpolates between samples.
	 * Supports every interpolation, look-at targets and FOV. Recommended.
	 */
	case SMOOTH = "smooth";
	/**
	 * One camera instruction per keyframe; the client eases between keyframes in straight lines.
	 * Very few packets, but curves (catmull_rom) are flattened.
	 */
	case KEYFRAME = "keyframe";
	/**
	 * Experimental: the whole path is sent once as a native client-side camera spline.
	 * Smoothest possible motion, but depends on client support and ignores FOV.
	 */
	case SPLINE = "spline";

	public static function fromString(string $name) : self{
		return match(strtolower(trim($name))){
			"smooth", "server", "sampled" => self::SMOOTH,
			"keyframe", "keyframes", "native", "ease" => self::KEYFRAME,
			"spline", "client" => self::SPLINE,
			default => throw new \InvalidArgumentException("Unknown playback mode \"$name\" (use smooth, keyframe or spline)")
		};
	}
}
