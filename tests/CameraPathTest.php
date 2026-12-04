<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\camera\Ease;
use cinematic\path\CameraPath;
use cinematic\path\Interpolation;
use cinematic\path\Keyframe;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\camera\CameraRotationOption;
use PHPUnit\Framework\TestCase;

final class CameraPathTest extends TestCase{
	use PathHelpers;

	private static function threePointPath(Interpolation $interpolation = Interpolation::LINEAR) : CameraPath{
		return CameraPath::create("test")
			->interpolation($interpolation)
			->point(new Vector3(0, 10, 0), 0, 0, 0.0)
			->point(new Vector3(10, 10, 0), 90, 0, 2.0)
			->point(new Vector3(10, 10, 10), 180, 0, 3.0, hold: 1.0);
	}

	private static function assertVector(Vector3 $expected, Vector3 $actual, float $delta = 1e-6) : void{
		self::assertEqualsWithDelta($expected->x, $actual->x, $delta, "x");
		self::assertEqualsWithDelta($expected->y, $actual->y, $delta, "y");
		self::assertEqualsWithDelta($expected->z, $actual->z, $delta, "z");
	}

	public function testDurationIncludesHolds() : void{
		$path = self::threePointPath();
		self::assertSame(3, $path->count());
		self::assertEqualsWithDelta(6.0, $path->getDuration(), 1e-9);
		self::assertSame([0.0, 2.0, 5.0], $path->getKeyframeTimes());
	}

	public function testSamplesHitKeyframesAtTheirTimes() : void{
		foreach([Interpolation::LINEAR, Interpolation::CATMULL_ROM, Interpolation::STEP] as $interpolation){
			$path = self::threePointPath($interpolation);
			foreach($path->getKeyframeTimes() as $index => $time){
				$keyframe = $path->getKeyframe($index);
				self::assertNotNull($keyframe);
				self::assertVector($keyframe->getPosition(), $path->sample($time)->position);
			}
			//past the end: stays on the last keyframe
			self::assertVector(new Vector3(10, 10, 10), $path->sample(100)->position);
			//before the start: first keyframe
			self::assertVector(new Vector3(0, 10, 0), $path->sample(-5)->position);
		}
	}

	public function testLinearMidpoint() : void{
		$sample = self::threePointPath()->sample(1.0);
		self::assertVector(new Vector3(5, 10, 0), $sample->position);
		self::assertSame(0, $sample->keyframe);
		self::assertEqualsWithDelta(0.5, $sample->segmentProgress, 1e-9);
	}

	public function testStepCutsInsteadOfMoving() : void{
		$path = self::threePointPath(Interpolation::STEP);
		self::assertVector(new Vector3(0, 10, 0), $path->sample(1.0)->position);
	}

	public function testCatmullRomIsSmoothButPassesThroughPoints() : void{
		$path = self::threePointPath(Interpolation::CATMULL_ROM);
		$mid = $path->sample(1.0)->position;
		//on a curve the midpoint is generally not on the straight line
		self::assertEqualsWithDelta(10.0, $mid->y, 1e-6);
		self::assertGreaterThan(0.0, $mid->x);
		self::assertLessThan(10.0, $mid->x);
	}

	public function testHoldKeepsTheCameraStill() : void{
		$path = self::threePointPath();
		self::assertVector(new Vector3(10, 10, 10), $path->sample(5.5)->position);
	}

	public function testEaseIsApplied() : void{
		$path = CameraPath::create("eased")
			->interpolation(Interpolation::LINEAR)
			->point(new Vector3(0, 0, 0), 0, 0, 0.0)
			->point(new Vector3(10, 0, 0), 0, 0, 2.0, Ease::IN_QUAD);
		//in_quad(0.5) = 0.25
		self::assertEqualsWithDelta(2.5, $path->sample(1.0)->position->x, 1e-6);
	}

	public function testLoopWrapsAround() : void{
		$path = CameraPath::create("loop")
			->interpolation(Interpolation::LINEAR)
			->loop()
			->point(new Vector3(0, 0, 0), 0, 0, 1.0)
			->point(new Vector3(10, 0, 0), 0, 0, 1.0);
		//the closing segment uses the first keyframe's duration
		self::assertEqualsWithDelta(2.0, $path->getDuration(), 1e-9);
		self::assertVector(new Vector3(5, 0, 0), $path->sample(1.5)->position);
		self::assertVector($path->sample(0.5)->position, $path->sample(2.5)->position);
	}

	public function testRotationTakesTheShortWay() : void{
		$path = CameraPath::create("rotation")
			->point(new Vector3(0, 0, 0), 350, 0, 0.0)
			->point(new Vector3(1, 0, 0), 10, 0, 2.0);
		$yaw = fmod($path->sample(1.0)->rotation->yaw + 360.0, 360.0);
		self::assertEqualsWithDelta(0.0, min($yaw, 360.0 - $yaw), 1e-6);
	}

	public function testLookAtOverridesRotation() : void{
		$path = CameraPath::create("look")
			->lookingAt(new Vector3(0, 0, 0), new Vector3(0, 0, 10), 0.0);
		$rotation = $path->sample(0)->rotation;
		self::assertEqualsWithDelta(0.0, $rotation->pitch, 1e-6);
		self::assertEqualsWithDelta(0.0, fmod($rotation->yaw + 360.0, 360.0), 1e-6);
	}

	public function testSetSpeed() : void{
		$path = CameraPath::create("speed")
			->interpolation(Interpolation::LINEAR)
			->point(new Vector3(0, 0, 0), 0, 0, 0.0)
			->point(new Vector3(10, 0, 0), 0, 0, 99.0)
			->point(new Vector3(10, 0, 20), 0, 0, 99.0)
			->setSpeed(5.0);
		self::assertEqualsWithDelta(2.0, self::keyframe($path, 1)->getDuration(), 1e-6);
		self::assertEqualsWithDelta(4.0, self::keyframe($path, 2)->getDuration(), 1e-6);
	}

	public function testSetTotalDurationKeepsHolds() : void{
		$path = self::threePointPath()->setTotalDuration(11.0);
		self::assertEqualsWithDelta(11.0, $path->getDuration(), 1e-6);
		self::assertEqualsWithDelta(1.0, self::keyframe($path, 2)->getHold(), 1e-9);
		//2:3 ratio kept, 10 seconds of travel
		self::assertEqualsWithDelta(4.0, self::keyframe($path, 1)->getDuration(), 1e-6);
		self::assertEqualsWithDelta(6.0, self::keyframe($path, 2)->getDuration(), 1e-6);
	}

	public function testReversedPlaysBackwards() : void{
		$path = self::threePointPath();
		$reversed = $path->reversed();
		self::assertSame($path->count(), $reversed->count());
		self::assertVector(new Vector3(10, 10, 10), $reversed->sample(0)->position);
		self::assertVector(new Vector3(0, 10, 0), $reversed->sample(1000)->position);
	}

	public function testReversedLoopKeepsSegmentTimings() : void{
		$path = CameraPath::create("loop")
			->interpolation(Interpolation::LINEAR)
			->loop()
			->point(new Vector3(0, 0, 0), 0, 0, 4.0) //closing segment C -> A takes 4s
			->point(new Vector3(10, 0, 0), 0, 0, 1.0) //A -> B takes 1s
			->point(new Vector3(10, 0, 10), 0, 0, 2.0); //B -> C takes 2s
		$reversed = $path->reversed();
		self::assertEqualsWithDelta($path->getDuration(), $reversed->getDuration(), 1e-9);
		//reversed order C, B, A: C -> B 2s, B -> A 1s, closing A -> C 4s
		self::assertSame([0.0, 2.0, 3.0], $reversed->getKeyframeTimes());
		self::assertEqualsWithDelta(4.0, self::keyframe($reversed, 0)->getDuration(), 1e-9);
	}

	public function testStepPathsHaveALength() : void{
		$path = CameraPath::create("cuts")
			->interpolation(Interpolation::STEP)
			->point(new Vector3(0, 0, 0), 0, 0, 0.0)
			->point(new Vector3(0, 0, 10), 0, 0, 1.0);
		self::assertEqualsWithDelta(10.0, $path->getLength(), 1e-9);
		$path->setSpeed(5.0);
		self::assertEqualsWithDelta(2.0, $path->getDuration(), 1e-9);
	}

	public function testCopyIsIndependent() : void{
		$path = self::threePointPath();
		$copy = $path->copy("other");
		self::keyframe($copy, 0)->setPosition(new Vector3(99, 99, 99));
		self::assertSame("other", $copy->getName());
		self::assertVector(new Vector3(0, 10, 0), self::keyframe($path, 0)->getPosition());
	}

	public function testEditing() : void{
		$path = self::threePointPath();
		$removed = $path->remove(1);
		self::assertNotNull($removed);
		self::assertSame(2, $path->count());
		$path->insert(0, $removed);
		self::assertVector(new Vector3(10, 10, 0), self::keyframe($path, 0)->getPosition());
		$path->move(0, 2);
		self::assertVector(new Vector3(10, 10, 0), self::keyframe($path, -1)->getPosition());
		self::assertNull($path->remove(10));
		self::assertTrue($path->clear()->isEmpty());
	}

	public function testJsonRoundTrip() : void{
		$path = self::threePointPath(Interpolation::CATMULL_ROM)
			->loop()
			->world("lobby")
			->preset("minecraft:free")
			->author("Steve")
			->description("A test");
		self::keyframe($path, 1)->fov(70.0)->label("corner")->lookAt(new Vector3(1, 2, 3));

		$copy = CameraPath::fromJson($path->toJson());
		self::assertSame($path->toArray(), $copy->toArray());
		self::assertSame("test", $copy->getName());
		self::assertSame(Interpolation::CATMULL_ROM, $copy->getInterpolation());
		self::assertTrue($copy->isLooping());
		self::assertSame("lobby", $copy->getWorld());
		self::assertSame("Steve", $copy->getAuthor());
		self::assertSame("corner", self::keyframe($copy, 1)->getLabel());
		self::assertSame(70.0, self::keyframe($copy, 1)->getFov());
	}

	public function testImportsVersion1Waypoints() : void{
		$json = '[{"position":{"x":0,"y":5,"z":0},"yaw":10,"pitch":5,"easeTime":1.5,"easeType":0},'
			. '{"position":[4,5,0],"easeTime":2,"easeType":16}]';
		$path = CameraPath::fromJson($json, "legacy");
		self::assertSame("legacy", $path->getName());
		self::assertSame(Interpolation::LINEAR, $path->getInterpolation());
		self::assertSame(2, $path->count());
		self::assertSame(Ease::IN_OUT_SINE, self::keyframe($path, 1)->getEase());
		self::assertEqualsWithDelta(2.0, $path->getDuration(), 1e-9);
	}

	public function testInvalidDataIsReported() : void{
		try{
			CameraPath::fromJson('{"keyframes":[{"position":[0,0,0]},{"position":"nowhere"}]}');
			self::fail("Expected an exception");
		}catch(\InvalidArgumentException $e){
			self::assertStringContainsString("Keyframe #2", $e->getMessage());
		}
		$this->expectException(\InvalidArgumentException::class);
		CameraPath::fromJson("{not json");
	}

	public function testEmptyPathCannotBeSampled() : void{
		$this->expectException(\LogicException::class);
		CameraPath::create()->sample(0);
	}

	public function testInterpolationNames() : void{
		self::assertSame(Interpolation::CATMULL_ROM, Interpolation::fromString("Smooth"));
		self::assertSame(Interpolation::STEP, Interpolation::fromString("cut"));
		self::assertSame(Interpolation::LINEAR, Interpolation::STEP->next());
	}

	public function testSplineInstructionHasEveryPoint() : void{
		$path = self::threePointPath(Interpolation::CATMULL_ROM);
		$definition = $path->toSplineDefinition();
		self::assertSame("catmull_rom", $definition->getSplineType());
		self::assertCount(3, $definition->getControlPoints());
		self::assertEqualsWithDelta($path->getDuration(), $definition->getTotalTime(), 1e-9);
	}

	public function testSplineYawsAreUnwrapped() : void{
		$path = CameraPath::fromArray(["name" => "turn", "loop" => true, "keyframes" => [
			["position" => [0, 0, 0], "yaw" => 170, "duration" => 1],
			["position" => [5, 0, 0], "yaw" => -170, "duration" => 1],
			["position" => [5, 0, 5], "yaw" => -90, "duration" => 1],
		]], "turn");
		$yaws = array_map(fn(CameraRotationOption $r) => $r->getValue()->y, $path->toSplineInstruction()->getRotationOptions());
		// 170 -> 190 (= -170, the short way across 180), on to 270 (= -90), and the loop turns back the short way to 170
		self::assertEqualsWithDelta([170.0, 190.0, 270.0, 170.0], $yaws, 1e-9);
	}

	public function testSplineSpeedScalesTheTimes() : void{
		$path = self::threePointPath(Interpolation::CATMULL_ROM);
		$normal = $path->toSplineInstruction();
		$fast = $path->toSplineInstruction(Ease::LINEAR, 2.0);
		self::assertEqualsWithDelta($path->getDuration() / 2, $fast->getTotalTime(), 1e-9);
		foreach($fast->getProgressKeyFrames() as $i => $key){
			self::assertEqualsWithDelta($normal->getProgressKeyFrames()[$i]->getTime() / 2, $key->getTime(), 1e-9);
			self::assertEqualsWithDelta($normal->getProgressKeyFrames()[$i]->getValue(), $key->getValue(), 1e-9);
		}
		self::assertEqualsWithDelta($path->getDuration(), $path->toSplineDefinition()->getTotalTime(), 1e-9, "definitions keep the path's own timing");
	}

	public function testPitchIsClamped() : void{
		self::assertSame(90.0, Keyframe::fromArray(["position" => [0, 0, 0], "pitch" => 120])->getPitch());
		self::assertSame(-90.0, (new Keyframe(Vector3::zero(), 0, -200))->getPitch());
	}

	public function testEmptyObjectIsAnEmptyPath() : void{
		$path = CameraPath::fromJson("{}", "empty");
		self::assertTrue($path->isEmpty());
		self::assertSame(Interpolation::CATMULL_ROM, $path->getInterpolation(), "not read as a 1.x waypoint list");
	}

	public function testKeyframeFromArrayDefaults() : void{
		$keyframe = Keyframe::fromArray(["position" => [1, 2, 3]]);
		self::assertEqualsWithDelta(2.0, $keyframe->getDuration(), 1e-9);
		self::assertSame(Ease::LINEAR, $keyframe->getEase());
		self::assertNull($keyframe->getLookAt());
	}
}
