<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\command\Args;
use PHPUnit\Framework\TestCase;

final class ArgsTest extends TestCase{

	public function testKeyValues() : void{
		$params = Args::keyValues(["radius=8", "Clockwise=true", "center=10,64,-5", "offset=0.5,1", "entity=@player:Steve", "ease=in_out_sine"]);
		self::assertSame([
			"radius" => 8.0,
			"clockwise" => true,
			"center" => [10.0, 64.0, -5.0],
			"offset" => [0.5, 1.0],
			"entity" => "@player:Steve",
			"ease" => "in_out_sine",
		], $params);
	}

	public function testValueMayContainEquals() : void{
		self::assertSame(["text" => "a=b"], Args::keyValues(["text=a=b"]));
	}

	public function testMissingEqualsIsRejected() : void{
		$this->expectException(\InvalidArgumentException::class);
		Args::keyValues(["radius"]);
	}

	public function testRelativeCoordinatesNeedAPlayer() : void{
		$this->expectException(\InvalidArgumentException::class);
		Args::keyValues(["center=~,~5,~"]);
	}

	public function testNumbers() : void{
		self::assertSame(2.5, Args::float("2.5", "speed"));
		self::assertSame(1.0, Args::float(null, "speed", 1.0));
		self::assertSame(3, Args::int("3", "page"));
		self::assertTrue(Args::bool("on", "loop"));
		self::assertFalse(Args::bool("no", "loop"));
		self::assertTrue(Args::bool(null, "loop", true));
	}

	public function testRangeIsChecked() : void{
		$this->expectException(\InvalidArgumentException::class);
		Args::float("50", "speed", null, 0.1, 10);
	}

	public function testRequired() : void{
		self::assertSame("intro", Args::required("intro", "path"));
		$this->expectException(\InvalidArgumentException::class);
		Args::required(null, "path");
	}
}
