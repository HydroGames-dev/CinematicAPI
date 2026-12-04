<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\camera\Shot;
use cinematic\cutscene\action\ActionFactory;
use cinematic\cutscene\action\CutsceneAction;
use cinematic\cutscene\Cutscene;
use cinematic\cutscene\CutscenePlayer;
use pocketmine\math\Vector3;
use PHPUnit\Framework\TestCase;

final class CutsceneTest extends TestCase{

	public function testBundledExampleLoads() : void{
		$json = file_get_contents(__DIR__ . "/../resources/cutscenes/welcome.json");
		self::assertIsString($json);
		$cutscene = Cutscene::fromJson($json);
		self::assertSame("welcome", $cutscene->getName());
		self::assertEqualsWithDelta(10.0, $cutscene->getDuration(), 1e-9);
		self::assertCount(6, $cutscene->getEvents());

		//round trip is stable
		$again = Cutscene::fromJson($cutscene->toJson());
		self::assertSame($cutscene->toArray(), $again->toArray());
	}

	public function testBuilderRoundTrip() : void{
		$cutscene = Cutscene::create("intro")
			->description("Test")
			->skippable()
			->skipHint("Sneak to skip")
			->freeze(false)
			->shot(0, Shot::preset("minecraft:free")->position(new Vector3(0, 80, 0))->rotation(45, 20))
			->modelType(0, "orbit", ["center" => [0, 64, 0], "radius" => 10, "duration" => 5])
			->title(0.5, "Hello", "{player}")
			->sound(1, "random.levelup")
			->fade(4, "#000000", 0.5, 0.5, 0.5)
			->fov(1, 50, 1.0)
			->shake(2, 0.3, 1.0)
			->message(3, "Done")
			->teleport(4.5, new Vector3(0, 64, 0), 90, 0)
			->command(5, "say {player} watched the intro")
			->clearCamera(6);

		self::assertSame("intro", $cutscene->getName());
		self::assertFalse($cutscene->isFreezing());
		self::assertGreaterThanOrEqual(6.0, $cutscene->getDuration());

		$times = array_map(fn($event) => $event->time, $cutscene->getEvents());
		$sorted = $times;
		sort($sorted);
		self::assertSame($sorted, $times, "events are ordered by time");

		$copy = Cutscene::fromJson($cutscene->toJson());
		self::assertSame($cutscene->toJson(), $copy->toJson());
		self::assertEquals($cutscene->toArray(), $copy->toArray());
	}

	public function testModelEventsUseTheModelsDefaultDuration() : void{
		$cutscene = Cutscene::fromArray(["events" => [
			["time" => 1, "type" => "model", "model" => "dolly", "params" => ["from" => [0, 70, 0], "to" => [10, 70, 0]]],
			["time" => 2, "type" => "model", "model" => "spiral", "params" => ["center" => [0, 64, 0]]],
			["time" => 3, "type" => "model", "model" => "orbit", "params" => ["center" => [0, 64, 0], "speed" => 30, "revolutions" => 2]],
		]]);
		//dolly 1 + 5, spiral 2 + 10, orbit 3 + 24
		self::assertEqualsWithDelta(27.0, $cutscene->getDuration(), 1e-9);
		//a model that needs a viewer cannot be measured in advance
		$self = Cutscene::fromArray(["events" => [["time" => 1, "type" => "model", "model" => "orbit", "params" => ["center" => "@self"]]]]);
		self::assertEqualsWithDelta(1.0, $self->getDuration(), 1e-9);
	}

	public function testEmptyModelParamsStayAnObject() : void{
		$json = Cutscene::create("x")->modelType(0, "orbit")->toJson();
		self::assertStringContainsString('"params": {}', $json);
	}

	public function testCallbacksCannotBeSaved() : void{
		$cutscene = Cutscene::create("code")->call(1, function() : void{});
		$this->expectException(\LogicException::class);
		$cutscene->toArray();
	}

	public function testUnknownEventType() : void{
		try{
			Cutscene::fromArray(["events" => [["time" => 0, "type" => "title", "title" => "ok"], ["time" => 1, "type" => "explode"]]]);
			self::fail("Expected an exception");
		}catch(\InvalidArgumentException $e){
			self::assertStringContainsString("Event #2", $e->getMessage());
			self::assertStringContainsString("explode", $e->getMessage());
		}
	}

	public function testCustomActionTypes() : void{
		ActionFactory::register("confetti", fn(array $data) : CutsceneAction => new class((int) ($data["amount"] ?? 1)) implements CutsceneAction{
			public function __construct(private int $amount){}
			public function getType() : string{ return "confetti"; }
			public function execute(CutscenePlayer $playback) : void{}
			public function getDuration() : float{ return 0.0; }
			public function toArray() : array{ return ["amount" => $this->amount]; }
		});
		self::assertContains("confetti", ActionFactory::getTypes());
		$cutscene = Cutscene::fromArray(["name" => "party", "events" => [["time" => 2, "type" => "confetti", "amount" => 5]]]);
		$event = $cutscene->toArray()["events"][0];
		self::assertSame(["time" => 2.0, "type" => "confetti", "amount" => 5], $event);
	}
}
