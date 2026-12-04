<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\camera\preset\Preset;
use cinematic\camera\preset\PresetRegistry;
use cinematic\camera\preset\Presets;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstructionEaseType;
use PHPUnit\Framework\TestCase;

final class PresetTest extends TestCase{

	public function testVanillaPresetsComeFirst() : void{
		$registry = new PresetRegistry();
		self::assertSame(0, $registry->getIndex("minecraft:free"));
		self::assertSame(0, $registry->getIndex("free"));
		self::assertTrue($registry->has("third_person"));
		self::assertTrue(PresetRegistry::isVanilla("minecraft:free"));
		self::assertFalse(PresetRegistry::isVanilla("myserver:minecraft:free"));
		self::assertFalse($registry->unregister("minecraft:free", false));
	}

	public function testExtraPresets() : void{
		$registry = new PresetRegistry();
		$before = count($registry->all());
		Presets::registerAll($registry);
		$names = array_map(fn(Preset $p) => $p->getName(), Presets::all());
		self::assertSame(count($names), count(array_unique($names)), "unique names");
		self::assertCount($before + count($names), $registry->all());
		foreach($names as $name){
			self::assertStringStartsWith("cinematic:", $name);
			self::assertSame($name, $registry->getByIndex($registry->getIndex($name))?->getName());
			//every preset must be convertible for the network
			self::assertSame($name, $registry->get($name)?->toProtocol()->getName());
		}
		self::assertCount(count($registry->all()), $registry->createPacket()->getPresets());
	}

	public function testRegisterReplacesKeepingIndex() : void{
		$registry = new PresetRegistry();
		$registry->register(Preset::create("test:a")->inherit("minecraft:free"), false);
		$registry->register(Preset::create("test:b")->inherit("minecraft:free"), false);
		$index = $registry->getIndex("test:a");
		$registry->register(Preset::create("test:a")->inherit("minecraft:third_person")->radius(3.0), false);
		self::assertSame($index, $registry->getIndex("test:a"));
		self::assertSame("minecraft:third_person", $registry->get("test:a")?->getParent());

		self::assertTrue($registry->unregister("test:a", false));
		self::assertFalse($registry->has("test:a"));
		$this->expectException(\InvalidArgumentException::class);
		$registry->getIndex("test:a");
	}

	public function testFromArray() : void{
		$preset = Preset::fromArray([
			"name" => "myserver:chase",
			"inherit" => "minecraft:follow_orbit",
			"radius" => 6,
			"view_offset" => [0.5, 0.2],
			"entity_offset" => [0, 1, 0],
			"rotation" => ["yaw" => 45, "pitch" => 30],
			"audio_listener" => "player",
			"player_effects" => false,
			"yaw_limits" => [-90, 90],
			"rotation_speed" => 2,
			"snap_to_target" => true,
		]);
		self::assertSame("myserver:chase", $preset->getName());
		self::assertSame("minecraft:follow_orbit", $preset->getParent());
		$protocol = $preset->toProtocol();
		self::assertSame(6.0, $protocol->getRadius());
		self::assertSame(45.0, $protocol->getYaw());
	}

	public function testFromArrayValidation() : void{
		$this->expectException(\InvalidArgumentException::class);
		Preset::fromArray(["name" => "x:y", "audio_listener" => "nowhere"]);
	}

	public function testProtocolEnumMatchesOurEases() : void{
		self::assertCount(count(CameraSetInstructionEaseType::cases()), \cinematic\camera\Ease::cases());
	}
}
