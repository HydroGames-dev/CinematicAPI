<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\model\BaseModel;
use cinematic\model\CameraModel;
use cinematic\model\ModelFactory;
use cinematic\model\ModelParams;
use cinematic\model\OrbitModel;
use cinematic\path\CameraPath;
use cinematic\path\PathManager;
use cinematic\path\PathPlayback;
use pocketmine\math\Vector3;
use PHPUnit\Framework\TestCase;

final class ModelFactoryTest extends TestCase{

	private ModelFactory $factory;

	protected function setUp() : void{
		$this->factory = new ModelFactory();
	}

	public function testDefaultTypesAreRegistered() : void{
		$types = $this->factory->getTypes();
		foreach(["fixed", "target", "orbit", "spiral", "follow", "shoulder", "fixed_angle", "topdown", "isometric", "sidescroller", "pov", "dolly", "crane", "attach", "path"] as $type){
			self::assertArrayHasKey($type, $types);
			self::assertNotSame("", $types[$type], "$type has a description");
		}
		self::assertSame("orbit", $this->factory->getAliases()["turntable"] ?? null);
	}

	/**
	 * @return \Generator<string, array{string, array<string, mixed>, string}>
	 */
	public static function modelProvider() : \Generator{
		yield "fixed" => ["fixed", ["position" => [0, 70, 0], "look_at" => [10, 64, 10]], "fixed"];
		yield "static alias" => ["static", ["position" => [0, 70, 0], "yaw" => 90, "pitch" => 10], "fixed"];
		yield "target" => ["target", ["position" => [0, 70, 0], "target" => [5, 64, 5], "smoothing" => 4], "target"];
		yield "orbit" => ["orbit", ["center" => [0, 64, 0], "radius" => 8, "height" => 3, "speed" => 20, "clockwise" => true], "orbit"];
		yield "circle alias" => ["CIRCLE", ["center" => ["x" => 0, "y" => 64, "z" => 0]], "orbit"];
		yield "spiral" => ["spiral", ["center" => [0, 64, 0], "radius_from" => 2, "radius_to" => 10, "ease" => "in_out_sine"], "spiral"];
		yield "topdown" => ["birdseye", ["target" => [0, 64, 0], "distance" => 20], "topdown"];
		yield "dolly" => ["dolly", ["from" => [0, 70, 0], "to" => [20, 70, 0], "look_at" => [10, 64, 10], "to_rotation" => [90, 0]], "dolly"];
		yield "crane" => ["jib", ["base" => [0, 64, 0], "from_height" => 1, "to_height" => 20, "ease" => "outCubic"], "crane"];
	}

	/**
	 * @param array<string, mixed> $params
	 */
	#[\PHPUnit\Framework\Attributes\DataProvider("modelProvider")]
	public function testCreate(string $type, array $params, string $expectedName) : void{
		$model = $this->factory->create($type, $params + ["duration" => 5, "interval" => 2, "clear_on_finish" => false]);
		self::assertSame($expectedName, $model->getName());
		self::assertInstanceOf(BaseModel::class, $model);
		self::assertSame(5.0, $model->getDuration());
		self::assertFalse($model->shouldClearOnFinish());
	}

	public function testSpiralKeepsDefaultsForMissingRangeEnds() : void{
		$model = $this->factory->create("spiral", ["center" => [0, 64, 0], "radius_to" => 20, "height_from" => 2]);
		self::assertInstanceOf(\cinematic\model\SpiralModel::class, $model);
		self::assertSame(6.0, $model->getRadius());
		self::assertSame(20.0, $model->getEndRadius());
		self::assertSame(2.0, $model->getHeight());
		self::assertSame(12.0, $model->getEndHeight());
		self::assertSame(\cinematic\model\SpiralModel::DEFAULT_DURATION, $model->getDuration());
	}

	public function testFixedAngleKeepsTheOtherDefault() : void{
		$model = $this->factory->create("topdown", ["target" => [0, 64, 0], "yaw" => 90]);
		self::assertInstanceOf(\cinematic\model\FixedAngleModel::class, $model);
		self::assertSame(90.0, $model->getYaw());
		self::assertGreaterThan(89.0, $model->getPitch());
	}

	public function testUnknownTypeListsValidTypes() : void{
		$this->expectException(\InvalidArgumentException::class);
		$this->expectExceptionMessage("orbit");
		$this->factory->create("wobble");
	}

	public function testMissingRequiredParameter() : void{
		$this->expectException(\InvalidArgumentException::class);
		$this->expectExceptionMessage("position");
		//no viewer to fall back to
		$this->factory->create("fixed");
	}

	public function testInvalidParameterType() : void{
		$this->expectException(\InvalidArgumentException::class);
		$this->factory->create("orbit", ["center" => [0, 64, 0], "radius" => "far"]);
	}

	public function testCustomTypes() : void{
		$this->factory->register("lobby", fn(ModelParams $p) : CameraModel => OrbitModel::around(new Vector3(0, 80, 0))->radius($p->float("radius", 30)), "Lobby fly-by", "hub");
		self::assertTrue($this->factory->has("lobby"));
		self::assertTrue($this->factory->has("HUB"));
		self::assertSame("orbit", $this->factory->create("hub", ["radius" => 12])->getName());

		$this->factory->unregister("lobby");
		self::assertFalse($this->factory->has("lobby"));
		self::assertFalse($this->factory->has("hub"));
	}

	public function testPathType() : void{
		$directory = sys_get_temp_dir() . "/cinematic-test-" . bin2hex(random_bytes(4));
		$logger = new TestLogger();
		try{
			$paths = new PathManager($directory, $logger);
			$paths->register(CameraPath::create("intro")->point(new Vector3(0, 70, 0))->point(new Vector3(10, 70, 0)));
			$factory = new ModelFactory($paths);
			$model = $factory->create("path", ["path" => "intro", "speed" => 2, "loop" => true]);
			self::assertInstanceOf(PathPlayback::class, $model);

			$this->expectException(\InvalidArgumentException::class);
			$factory->create("path", ["path" => "missing"]);
		}finally{
			@rmdir($directory);
		}
	}

	public function testParams() : void{
		$p = new ModelParams([
			"a" => 1,
			"b" => "2.5",
			"flag" => "yes",
			"rotation" => ["yaw" => 45],
			"list_rotation" => [10, 20],
			"pos" => ["x" => 1, "y" => 2, "z" => 3],
		]);
		self::assertSame(1.0, $p->float("a", 0));
		self::assertSame(2.5, $p->float("b", 0));
		self::assertSame(7.0, $p->float("missing", 7));
		self::assertNull($p->floatOrNull("missing"));
		self::assertTrue($p->bool("flag", false));
		self::assertEqualsWithDelta(45.0, $p->rotationOrNull("rotation")->yaw ?? 0, 1e-9);
		self::assertEqualsWithDelta(20.0, $p->rotationOrNull("list_rotation")->pitch ?? 0, 1e-9);
		self::assertEquals(new Vector3(1, 2, 3), $p->vector("pos"));
		self::assertEquals(new Vector3(1, 2, 3), $p->anchor("pos"));
		self::assertNull($p->getViewer());

		$applied = null;
		$p->withFloat("a", function(float $v) use (&$applied) : void{ $applied = $v; });
		self::assertSame(1.0, $applied);
	}
}
