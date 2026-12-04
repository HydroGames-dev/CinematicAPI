<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\math\CameraMath;
use cinematic\path\Interpolation;
use cinematic\path\PathGenerator;
use pocketmine\math\Vector3;
use PHPUnit\Framework\TestCase;

final class PathGeneratorTest extends TestCase{

	public function testFullOrbitLoopsAtTheRightRadius() : void{
		$center = new Vector3(100, 64, 100);
		$path = PathGenerator::orbit("orbit", $center, 10.0, 5.0, 12.0, 12);
		self::assertTrue($path->isLooping());
		self::assertSame(Interpolation::CATMULL_ROM, $path->getInterpolation());
		self::assertSame(12, $path->count());
		self::assertEqualsWithDelta(12.0, $path->getDuration(), 1e-6);
		foreach($path->getKeyframes() as $keyframe){
			$position = $keyframe->getPosition();
			self::assertEqualsWithDelta(10.0, (new Vector3($position->x - 100, 0, $position->z - 100))->length(), 1e-6);
			self::assertEqualsWithDelta(69.0, $position->y, 1e-6);
			self::assertEquals($center, $keyframe->getLookAt());
		}
	}

	public function testPartialOrbitIsOpen() : void{
		$path = PathGenerator::orbit("half", Vector3::zero(), 5.0, 0.0, 6.0, 6, 180.0);
		self::assertFalse($path->isLooping());
		self::assertSame(7, $path->count());
		self::assertEqualsWithDelta(6.0, $path->getDuration(), 1e-6);
	}

	public function testSpiralChangesRadiusAndHeight() : void{
		$path = PathGenerator::spiral("spiral", Vector3::zero(), 4.0, 12.0, 2.0, 20.0, 2.0, 10.0);
		$first = $path->getKeyframe(0)?->getPosition();
		$last = $path->getLastKeyframe()?->getPosition();
		self::assertNotNull($first);
		self::assertNotNull($last);
		self::assertEqualsWithDelta(4.0, (new Vector3($first->x, 0, $first->z))->length(), 1e-6);
		self::assertEqualsWithDelta(12.0, (new Vector3($last->x, 0, $last->z))->length(), 1e-6);
		self::assertEqualsWithDelta(2.0, $first->y, 1e-6);
		self::assertEqualsWithDelta(20.0, $last->y, 1e-6);
		self::assertEqualsWithDelta(10.0, $path->getDuration(), 1e-6);
	}

	public function testLineAndCrane() : void{
		$line = PathGenerator::line("line", new Vector3(0, 0, 0), new Vector3(0, 0, 20), null, 4.0);
		self::assertSame(2, $line->count());
		self::assertEqualsWithDelta(4.0, $line->getDuration(), 1e-9);

		$base = new Vector3(0, 64, 0);
		$crane = PathGenerator::crane("crane", $base, 2.0, 30.0, 6.0);
		self::assertEqualsWithDelta(66.0, $crane->getKeyframe(0)?->getPosition()->y ?? 0, 1e-9);
		self::assertEqualsWithDelta(94.0, $crane->getLastKeyframe()?->getPosition()->y ?? 0, 1e-9);
		//looks down at the base at the top of the move
		self::assertGreaterThan(0.0, $crane->sample(6.0)->rotation->pitch);
	}

	public function testFigureEightLoops() : void{
		$path = PathGenerator::figureEight("eight", Vector3::zero(), 12.0, 6.0, 16.0, 16);
		self::assertTrue($path->isLooping());
		self::assertEqualsWithDelta(16.0, $path->getDuration(), 1e-6);
	}

	public function testOrbitPointConvention() : void{
		//0 degrees = south (+Z) of the centre
		$point = CameraMath::orbitPoint(Vector3::zero(), 5.0, 0.0);
		self::assertEqualsWithDelta(0.0, $point->x, 1e-9);
		self::assertEqualsWithDelta(5.0, $point->z, 1e-9);
	}
}
