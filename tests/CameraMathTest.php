<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\math\CameraMath;
use cinematic\math\Rotation;
use pocketmine\math\Vector3;
use PHPUnit\Framework\TestCase;

final class CameraMathTest extends TestCase{

	public function testLookAtFollowsMinecraftConventions() : void{
		$origin = new Vector3(0, 64, 0);
		//south (+Z) is yaw 0
		$south = Rotation::lookAt($origin, new Vector3(0, 64, 10));
		self::assertEqualsWithDelta(0.0, self::normalize($south->yaw), 1e-6);
		self::assertEqualsWithDelta(0.0, $south->pitch, 1e-6);
		//west (-X) is yaw 90
		self::assertEqualsWithDelta(90.0, self::normalize(Rotation::lookAt($origin, new Vector3(-10, 64, 0))->yaw), 1e-6);
		//north (-Z) is yaw 180
		self::assertEqualsWithDelta(180.0, self::normalize(Rotation::lookAt($origin, new Vector3(0, 64, -10))->yaw), 1e-6);
		//east (+X) is yaw 270
		self::assertEqualsWithDelta(270.0, self::normalize(Rotation::lookAt($origin, new Vector3(10, 64, 0))->yaw), 1e-6);
		//looking down is positive pitch
		self::assertEqualsWithDelta(90.0, Rotation::lookAt($origin, new Vector3(0, 54, 0))->pitch, 1e-6);
		self::assertEqualsWithDelta(-45.0, Rotation::lookAt($origin, new Vector3(0, 74, 10))->pitch, 1e-6);
	}

	public function testOrbitAnglesTurnClockwiseSeenFromAbove() : void{
		//map view: north (-Z) at the top, east (+X) on the right; clockwise is south -> west -> north -> east
		$center = Vector3::zero();
		$south = CameraMath::orbitPoint($center, 1.0, 0.0);
		$west = CameraMath::orbitPoint($center, 1.0, 90.0);
		$north = CameraMath::orbitPoint($center, 1.0, 180.0);
		self::assertEqualsWithDelta(1.0, $south->z, 1e-9);
		self::assertEqualsWithDelta(-1.0, $west->x, 1e-9);
		self::assertEqualsWithDelta(-1.0, $north->z, 1e-9);
		//screen coordinates (x right, y down) = (x, z); a positive cross product means clockwise on screen
		$cross = ($west->x - $south->x) * ($north->z - $west->z) - ($west->z - $south->z) * ($north->x - $west->x);
		self::assertGreaterThan(0.0, $cross);
	}

	public function testDirectionRoundTrip() : void{
		foreach([[0.0, 0.0], [90.0, 0.0], [45.0, 30.0], [200.0, -60.0]] as [$yaw, $pitch]){
			$direction = (new Rotation($yaw, $pitch))->toDirection();
			self::assertEqualsWithDelta(1.0, $direction->length(), 1e-9);
			$back = Rotation::lookAt(Vector3::zero(), $direction);
			self::assertEqualsWithDelta(self::normalize($yaw), self::normalize($back->yaw), 1e-6);
			self::assertEqualsWithDelta($pitch, $back->pitch, 1e-6);
		}
	}

	public function testRotationLerpTakesTheShortWay() : void{
		$mid = (new Rotation(350.0, 0.0))->lerp(new Rotation(10.0, 0.0), 0.5);
		self::assertEqualsWithDelta(0.0, self::normalize($mid->yaw), 1e-6);
	}

	public function testSmoothingFactorIsFrameRateIndependent() : void{
		$sharpness = 8.0;
		//two half steps must equal one full step
		$full = CameraMath::smoothingFactor($sharpness, 0.1);
		$half = CameraMath::smoothingFactor($sharpness, 0.05);
		self::assertEqualsWithDelta($full, 1 - (1 - $half) ** 2, 1e-9);
		self::assertGreaterThan(0.0, $full);
		self::assertLessThan(1.0, $full);
	}

	private static function normalize(float $yaw) : float{
		$yaw = fmod($yaw, 360.0);
		return $yaw < 0 ? $yaw + 360.0 : $yaw;
	}
}
