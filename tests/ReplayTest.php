<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\path\Interpolation;
use cinematic\replay\Replay;
use cinematic\replay\ReplayActor;
use cinematic\replay\ReplayFrame;
use pocketmine\math\Vector3;
use PHPUnit\Framework\TestCase;

final class ReplayTest extends TestCase{

	private static function sampleReplay() : Replay{
		$replay = new Replay("parkour", "world", new Vector3(0, 64, 0), 1_700_000_000, "Steve", "A run");
		$replay->addActor(new ReplayActor(1, ReplayActor::KIND_PLAYER, "minecraft:player", "Steve", 0.6, 1.8));
		$replay->addActor(new ReplayActor(2, ReplayActor::KIND_ENTITY, "minecraft:zombie", "Zombie", 0.6, 1.95));
		$replay->addActor(new ReplayActor(3, ReplayActor::KIND_ENTITY, "minecraft:armor_stand", "Steve", 0.5, 1.975));

		$first = $replay->frame(0);
		$first->addSpawn(1);
		$first->addSpawn(2);
		for($tick = 0; $tick <= 40; ++$tick){
			$replay->frame($tick)->setMove(1, $tick * 0.25, 64.0, 0.0, 270.0, 0.0);
		}
		$replay->frame(10)->mergeState(1, ["sneaking" => true]);
		$replay->frame(10)->mergeState(1, ["name_tag" => "Steve"]);
		$replay->frame(12)->addEvent(["type" => ReplayFrame::EVENT_SWING, "actor" => 1]);
		$replay->frame(20)->addEvent(["type" => ReplayFrame::EVENT_MARKER, "label" => "checkpoint", "data" => ["n" => 1]]);
		$replay->frame(25)->addDespawn(2);
		$replay->frame(45); //empty, dropped on save
		$replay->setDurationTicks(40);
		return $replay;
	}

	public function testMetadata() : void{
		$replay = self::sampleReplay();
		self::assertSame("parkour", $replay->getName());
		self::assertSame(40, $replay->getDurationTicks());
		self::assertEqualsWithDelta(2.0, $replay->getDuration(), 1e-9);
		self::assertCount(3, $replay->getActors());
	}

	public function testFindActorPrefersPlayers() : void{
		$replay = self::sampleReplay();
		self::assertSame(1, $replay->findActor("steve")?->id);
		self::assertSame(2, $replay->findActor("Zombie")?->id);
		self::assertSame(3, $replay->findActor(3)?->id);
		self::assertSame(2, $replay->findActor("2")?->id);
		self::assertNull($replay->findActor("Alex"));
		self::assertTrue($replay->findActor(1)?->isHuman());
		self::assertFalse($replay->findActor(2)?->isHuman());
	}

	public function testFramesAreSorted() : void{
		$replay = self::sampleReplay();
		$replay->frame(5)->addEvent(["type" => ReplayFrame::EVENT_HURT, "actor" => 1]);
		$ticks = $replay->getFrameTicks();
		$sorted = $ticks;
		sort($sorted);
		self::assertSame($sorted, $ticks);
	}

	public function testStateChangesMerge() : void{
		$state = self::sampleReplay()->getFrame(10)?->getStates()[1] ?? [];
		self::assertSame(["sneaking" => true, "name_tag" => "Steve"], $state);
	}

	public function testMarkers() : void{
		$markers = self::sampleReplay()->getMarkers();
		self::assertSame([["tick" => 20, "label" => "checkpoint", "data" => ["n" => 1]]], $markers);
	}

	public function testEncodeDecodeRoundTrip() : void{
		$replay = self::sampleReplay();
		$encoded = $replay->encode();
		self::assertSame("\x1f\x8b", substr($encoded, 0, 2), "gzip header");

		$decoded = Replay::decode($encoded);
		self::assertSame($replay->toArray(), $decoded->toArray());
		self::assertNull($decoded->getFrame(45), "empty frames are not saved");
		self::assertSame([1, 2], $decoded->getFrame(0)?->getSpawns());
		self::assertSame([2], $decoded->getFrame(25)?->getDespawns());
		self::assertSame("Steve", $decoded->getAuthor());
		self::assertSame(1_700_000_000, $decoded->getRecordedAt());

		//plain JSON is accepted as well
		self::assertSame($replay->toArray(), Replay::decode($replay->toJson())->toArray());
	}

	public function testCompactDropsEmptyFrames() : void{
		$replay = self::sampleReplay();
		self::assertNotNull($replay->getFrame(45));
		$replay->compact();
		self::assertNull($replay->getFrame(45));
	}

	public function testNewerFormatIsRejected() : void{
		$data = self::sampleReplay()->toArray();
		$data["format"] = Replay::FORMAT_VERSION + 1;
		$this->expectException(\InvalidArgumentException::class);
		$this->expectExceptionMessage("newer");
		Replay::fromArray($data);
	}

	public function testCorruptedDataIsAnInvalidArgument() : void{
		$this->expectException(\InvalidArgumentException::class);
		Replay::decode("{this is not json");
	}

	public function testToCameraPath() : void{
		$path = self::sampleReplay()->toCameraPath("Steve", "run", 0.5);
		self::assertSame("run", $path->getName());
		self::assertSame("world", $path->getWorld());
		self::assertSame(Interpolation::CATMULL_ROM, $path->getInterpolation());
		//one keyframe every 10 ticks over 40 ticks
		self::assertSame(5, $path->count());
		self::assertEqualsWithDelta(2.0, $path->getDuration(), 1e-9);
		$first = $path->getKeyframe(0)?->getPosition();
		self::assertNotNull($first);
		self::assertEqualsWithDelta(64.0 + 1.62, $first->y, 1e-9);
		self::assertEqualsWithDelta(10.0, $path->getLastKeyframe()?->getPosition()->x ?? 0, 1e-9);

		$this->expectException(\InvalidArgumentException::class);
		self::sampleReplay()->toCameraPath("Alex");
	}

	public function testActorRoundTrip() : void{
		$actor = new ReplayActor(7, ReplayActor::KIND_HUMAN, "minecraft:player", "NPC", 0.6, 1.8, [
			"id" => "custom",
			"data" => base64_encode(str_repeat("\x80", 64 * 64 * 4)),
			"cape" => "",
			"geometryName" => "geometry.humanoid.custom",
			"geometry" => ""
		]);
		$copy = ReplayActor::fromArray($actor->toArray());
		self::assertSame($actor->toArray(), $copy->toArray());
		self::assertSame("NPC", $copy->name);
		self::assertFalse(isset($actor->toArray(false)["skin"]));
	}

	public function testBlockPaletteDeduplicates() : void{
		$replay = self::sampleReplay();
		$a = $replay->blockIndex("minecraft:stone", "nbt-a");
		$b = $replay->blockIndex("minecraft:dirt", "nbt-b");
		self::assertNotSame($a, $b);
		self::assertSame($a, $replay->blockIndex("minecraft:stone", "nbt-a"));
		self::assertSame("minecraft:dirt", $replay->getBlockName($b));

		$replay->setInitialBlock(1, 64, 1, $a);
		self::assertTrue($replay->hasInitialBlock(1, 64, 1));
		self::assertFalse($replay->hasInitialBlock(2, 64, 1));
		self::assertSame([[1, 64, 1, $a]], array_values($replay->getInitialBlocks()));
	}
}
