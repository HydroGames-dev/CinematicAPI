<?php

declare(strict_types=1);

namespace cinematic\math;

use pocketmine\math\Vector3;
use function abs;
use function atan2;
use function cos;
use function count;
use function deg2rad;
use function exp;
use function fmod;
use function max;
use function min;
use function rad2deg;
use function sin;
use function sqrt;

/**
 * Pure math helpers shared by models, paths and the editor. Nothing in here touches the server,
 * so everything is unit-testable and mirrors the JavaScript used by the web editor.
 */
final class CameraMath{

	private function __construct(){
		//NOOP
	}

	/** Rotation needed to look from $from towards $to (Minecraft conventions). */
	public static function lookAt(Vector3 $from, Vector3 $to) : Rotation{
		$dx = $to->x - $from->x;
		$dy = $to->y - $from->y;
		$dz = $to->z - $from->z;
		$horizontal = sqrt($dx * $dx + $dz * $dz);
		if($horizontal < 1.0e-9 && abs($dy) < 1.0e-9){
			return Rotation::zero();
		}
		$yaw = $horizontal < 1.0e-9 ? 0.0 : rad2deg(atan2($dz, $dx)) - 90.0;
		$pitch = -rad2deg(atan2($dy, $horizontal));
		return new Rotation(self::wrapDegrees($yaw), $pitch);
	}

	/** Unit direction vector for a yaw/pitch, identical to Entity::getDirectionVector(). */
	public static function direction(float $yaw, float $pitch) : Vector3{
		$y = -sin(deg2rad($pitch));
		$xz = cos(deg2rad($pitch));
		$x = -$xz * sin(deg2rad($yaw));
		$z = $xz * cos(deg2rad($yaw));
		return new Vector3($x, $y, $z);
	}

	/** Horizontal (y = 0) unit vector for a yaw. */
	public static function horizontalDirection(float $yaw) : Vector3{
		return new Vector3(-sin(deg2rad($yaw)), 0.0, cos(deg2rad($yaw)));
	}

	/**
	 * Returns the point on a horizontal circle around $center.
	 * Angle 0 is south (+Z), 90 west, 180 north, 270 east (matching yaw): increasing angles turn clockwise seen from
	 * above with north at the top.
	 */
	public static function orbitPoint(Vector3 $center, float $radius, float $angleDegrees, float $height = 0.0) : Vector3{
		$rad = deg2rad($angleDegrees);
		return new Vector3(
			$center->x - sin($rad) * $radius,
			$center->y + $height,
			$center->z + cos($rad) * $radius
		);
	}

	/** Wraps an angle into the range (-180, 180]. */
	public static function wrapDegrees(float $angle) : float{
		$angle = fmod($angle, 360.0);
		if($angle <= -180.0){
			$angle += 360.0;
		}elseif($angle > 180.0){
			$angle -= 360.0;
		}
		return $angle;
	}

	public static function clampPitch(float $pitch) : float{
		return max(-90.0, min(90.0, $pitch));
	}

	/** Shortest signed difference to go from angle $from to angle $to. */
	public static function angleDelta(float $from, float $to) : float{
		return self::wrapDegrees($to - $from);
	}

	public static function lerpAngle(float $from, float $to, float $t) : float{
		return $from + self::angleDelta($from, $to) * $t;
	}

	public static function lerp(float $a, float $b, float $t) : float{
		return $a + ($b - $a) * $t;
	}

	public static function lerpVector(Vector3 $a, Vector3 $b, float $t) : Vector3{
		return new Vector3(
			$a->x + ($b->x - $a->x) * $t,
			$a->y + ($b->y - $a->y) * $t,
			$a->z + ($b->z - $a->z) * $t
		);
	}

	/**
	 * Makes a list of yaw angles continuous so that consecutive values never differ by more than 180°.
	 * Interpolating the result never "spins the long way round" (e.g. 170 → -170 becomes 170 → 190).
	 *
	 * @param float[] $angles
	 * @phpstan-param list<float> $angles
	 * @return float[]
	 * @phpstan-return list<float>
	 */
	public static function unwrapAngles(array $angles) : array{
		$result = [];
		$previous = null;
		foreach($angles as $angle){
			$value = $previous === null ? $angle : $previous + self::angleDelta($previous, $angle);
			$result[] = $value;
			$previous = $value;
		}
		return $result;
	}

	/**
	 * Uniform Catmull-Rom interpolation between $p1 and $p2 for a scalar value.
	 */
	public static function catmullRom(float $p0, float $p1, float $p2, float $p3, float $t) : float{
		$t2 = $t * $t;
		$t3 = $t2 * $t;
		return 0.5 * (
			(2 * $p1) +
			(-$p0 + $p2) * $t +
			(2 * $p0 - 5 * $p1 + 4 * $p2 - $p3) * $t2 +
			(-$p0 + 3 * $p1 - 3 * $p2 + $p3) * $t3
		);
	}

	public static function catmullRomVector(Vector3 $p0, Vector3 $p1, Vector3 $p2, Vector3 $p3, float $t) : Vector3{
		return new Vector3(
			self::catmullRom($p0->x, $p1->x, $p2->x, $p3->x, $t),
			self::catmullRom($p0->y, $p1->y, $p2->y, $p3->y, $t),
			self::catmullRom($p0->z, $p1->z, $p2->z, $p3->z, $t)
		);
	}

	/**
	 * Samples a Catmull-Rom curve through all $points (endpoints are duplicated so the curve passes through every point).
	 *
	 * @param Vector3[] $points
	 * @phpstan-param list<Vector3> $points
	 * @param int $segment index of the segment start (0 .. count-2)
	 * @param float $t progress inside that segment 0..1
	 */
	public static function catmullRomOnPoints(array $points, int $segment, float $t) : Vector3{
		$count = count($points);
		$p1 = $points[$segment];
		$p2 = $points[min($segment + 1, $count - 1)];
		$p0 = $points[max($segment - 1, 0)];
		$p3 = $points[min($segment + 2, $count - 1)];
		return self::catmullRomVector($p0, $p1, $p2, $p3, $t);
	}

	/**
	 * Exponential smoothing factor that is frame-rate independent.
	 *
	 * @param float $sharpness how quickly the value catches up (higher = snappier). 0 disables smoothing.
	 */
	public static function smoothingFactor(float $sharpness, float $deltaSeconds) : float{
		if($sharpness <= 0.0){
			return 1.0;
		}
		return 1.0 - exp(-$sharpness * $deltaSeconds);
	}
}
