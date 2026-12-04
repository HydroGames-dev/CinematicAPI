<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\cutscene\action\ActionFactory;
use cinematic\cutscene\action\PathAction;
use cinematic\util\Colors;
use cinematic\util\Json;
use pocketmine\block\utils\DyeColor;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class UtilTest extends TestCase{

	public function testJsonBool() : void{
		foreach([true, 1, 1.0, "true", "YES", "on", "1"] as $value){
			self::assertTrue(Json::bool($value), var_export($value, true));
		}
		foreach([false, 0, 0.0, "false", "no", "Off", "0"] as $value){
			self::assertFalse(Json::bool($value), var_export($value, true));
		}
		$this->expectException(\InvalidArgumentException::class);
		Json::bool("maybe");
	}

	public function testColors() : void{
		self::assertSame([0, 0, 0], self::rgb(Colors::parse(DyeColor::BLACK)));
		self::assertSame([0, 0, 0], self::rgb(Colors::parse("black")));
		self::assertSame([0, 0, 0], self::rgb(Colors::parse(null)));
		self::assertSame([255, 255, 255], self::rgb(Colors::parse(DyeColor::WHITE)));
		self::assertSame([255, 136, 0], self::rgb(Colors::parse("#ff8800")));
		self::assertSame([255, 136, 0], self::rgb(Colors::parse("F80")));
		self::assertSame(self::rgb(DyeColor::LIGHT_BLUE->getRgbValue()), self::rgb(Colors::parse("light blue")));
		$this->expectException(\InvalidArgumentException::class);
		Colors::parse("not a colour");
	}

	/**
	 * @return int[]
	 */
	private static function rgb(\pocketmine\color\Color $color) : array{
		return [$color->getR(), $color->getG(), $color->getB()];
	}

	/**
	 * @return \Generator<string, array{array<string, mixed>}>
	 */
	public static function invalidEventProvider() : \Generator{
		yield "negative fade" => [["type" => "fade", "fadeIn" => -1]];
		yield "text fade time" => [["type" => "fade", "stay" => "long"]];
		yield "negative shake" => [["type" => "shake", "intensity" => -0.5]];
		yield "bad fov" => [["type" => "fov", "fov" => "wide"]];
		yield "bad command sender" => [["type" => "command", "command" => "say hi", "as" => "operator"]];
		yield "zero path speed" => [["type" => "path", "path" => "intro", "speed" => 0]];
	}

	/**
	 * @param array<string, mixed> $event
	 */
	#[DataProvider("invalidEventProvider")]
	public function testInvalidEventsAreRejectedWhenLoading(array $event) : void{
		$this->expectException(\InvalidArgumentException::class);
		ActionFactory::fromArray($event);
	}

	public function testCommandSenderIsCaseInsensitive() : void{
		$action = ActionFactory::fromArray(["type" => "command", "command" => "say hi", "as" => "Player"]);
		self::assertSame("player", $action->toArray()["as"]);
	}

	public function testPathSpeed() : void{
		$this->expectException(\InvalidArgumentException::class);
		new PathAction("intro", speed: -2);
	}
}
