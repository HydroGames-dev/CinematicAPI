<?php

declare(strict_types=1);

namespace cinematic\path;

use cinematic\camera\Ease;
use cinematic\math\CameraMath;
use pocketmine\math\Vector3;
use function cos;
use function deg2rad;
use function max;
use function sin;

/**
 * Builds common camera paths procedurally. The web editor offers the same generators.
 *
 * ```php
 * $path = PathGenerator::orbit("arena_orbit", $center, radius: 25, height: 12, duration: 20);
 * Cinematic::camera($player)->playPath($path);
 * ```
 */
final class PathGenerator{

	private function __construct(){
		//NOOP
	}

	/**
	 * A circle around a point, looking at it.
	 *
	 * @param float $degrees    how far to go around (360 = full circle, closes into a loop)
	 * @param float $startAngle 0 = south of the centre, 90 = west...
	 */
	public static function orbit(string $name, Vector3 $center, float $radius = 10.0, float $height = 5.0, float $duration = 12.0, int $points = 12, float $degrees = 360.0, float $startAngle = 0.0, float $lookHeight = 0.0) : CameraPath{
		$points = max(3, $points);
		$full = $degrees >= 360.0;
		$path = CameraPath::create($name)->interpolation(Interpolation::CATMULL_ROM)->loop($full);
		$count = $full ? $points : $points + 1;
		$segmentTime = $duration / $points;
		$lookAt = $center->add(0, $lookHeight, 0);
		for($i = 0; $i < $count; ++$i){
			$angle = $startAngle + $degrees * $i / $points;
			$path->lookingAt(CameraMath::orbitPoint($center, $radius, $angle, $height), $lookAt, $segmentTime);
		}
		return $path;
	}

	/**
	 * An orbit that changes radius and height while turning — a classic "reveal".
	 */
	public static function spiral(string $name, Vector3 $center, float $fromRadius, float $toRadius, float $fromHeight, float $toHeight, float $turns = 1.0, float $duration = 15.0, int $pointsPerTurn = 12, float $startAngle = 0.0) : CameraPath{
		$total = max(4, (int) ($pointsPerTurn * $turns));
		$path = CameraPath::create($name)->interpolation(Interpolation::CATMULL_ROM);
		$segmentTime = $duration / $total;
		for($i = 0; $i <= $total; ++$i){
			$t = $i / $total;
			$angle = $startAngle + 360.0 * $turns * $t;
			$radius = CameraMath::lerp($fromRadius, $toRadius, $t);
			$height = CameraMath::lerp($fromHeight, $toHeight, $t);
			$path->lookingAt(CameraMath::orbitPoint($center, $radius, $angle, $height), $center, $segmentTime);
		}
		return $path;
	}

	/**
	 * A straight move, optionally keeping a point in view (dolly / fly-by).
	 */
	public static function line(string $name, Vector3 $from, Vector3 $to, ?Vector3 $lookAt = null, float $duration = 5.0, Ease $ease = Ease::IN_OUT_SINE) : CameraPath{
		$path = CameraPath::create($name)->interpolation(Interpolation::LINEAR);
		$direction = CameraMath::lookAt($from, $to);
		$start = new Keyframe($from, $direction->yaw, $direction->pitch, $lookAt, 0.0);
		$end = new Keyframe($to, $direction->yaw, $direction->pitch, $lookAt, $duration, 0.0, $ease);
		return $path->add($start, $end);
	}

	/**
	 * A figure-eight (lemniscate) around a point.
	 */
	public static function figureEight(string $name, Vector3 $center, float $radius = 12.0, float $height = 6.0, float $duration = 16.0, int $points = 16) : CameraPath{
		$points = max(8, $points);
		$path = CameraPath::create($name)->interpolation(Interpolation::CATMULL_ROM)->loop();
		for($i = 0; $i < $points; ++$i){
			$t = deg2rad(360.0 * $i / $points);
			$denominator = 1 + sin($t) ** 2;
			$x = $radius * cos($t) / $denominator;
			$z = $radius * sin($t) * cos($t) / $denominator * 2;
			$path->lookingAt($center->add($x, $height, $z), $center, $duration / $points);
		}
		return $path;
	}

	/**
	 * Rises straight up above a point while looking down at it (crane / drone take-off).
	 */
	public static function crane(string $name, Vector3 $base, float $fromHeight, float $toHeight, float $duration = 6.0, float $backOffset = 6.0) : CameraPath{
		$from = $base->add(0, $fromHeight, $backOffset);
		$to = $base->add(0, $toHeight, $backOffset);
		return self::line($name, $from, $to, $base, $duration);
	}
}
