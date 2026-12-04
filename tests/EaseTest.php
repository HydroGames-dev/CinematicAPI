<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\camera\Ease;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class EaseTest extends TestCase{

	/**
	 * @return \Generator<string, array{Ease}>
	 */
	public static function easeProvider() : \Generator{
		foreach(Ease::cases() as $ease){
			yield $ease->value => [$ease];
		}
	}

	#[DataProvider("easeProvider")]
	public function testEndpoints(Ease $ease) : void{
		self::assertEqualsWithDelta(0.0, $ease->apply(0.0), 1e-6, "$ease->value(0)");
		self::assertEqualsWithDelta(1.0, $ease->apply(1.0), 1e-6, "$ease->value(1)");
	}

	#[DataProvider("easeProvider")]
	public function testProtocolRoundTrip(Ease $ease) : void{
		self::assertSame($ease, Ease::fromProtocol($ease->toProtocol()));
	}

	#[DataProvider("easeProvider")]
	public function testOrdinalMatchesProtocol(Ease $ease) : void{
		self::assertSame($ease, Ease::fromOrdinal($ease->toProtocol()->toOrdinal()));
	}

	public function testLinearIsIdentity() : void{
		foreach([0.1, 0.25, 0.5, 0.9] as $t){
			self::assertEqualsWithDelta($t, Ease::LINEAR->apply($t), 1e-9);
		}
	}

	public function testSymmetricInOut() : void{
		self::assertEqualsWithDelta(0.5, Ease::IN_OUT_SINE->apply(0.5), 1e-6);
		self::assertEqualsWithDelta(0.5, Ease::IN_OUT_CUBIC->apply(0.5), 1e-6);
		self::assertLessThan(0.5, Ease::IN_QUAD->apply(0.5));
		self::assertGreaterThan(0.5, Ease::OUT_QUAD->apply(0.5));
	}

	public function testFromStringSpellings() : void{
		self::assertSame(Ease::IN_OUT_SINE, Ease::fromString("in_out_sine"));
		self::assertSame(Ease::IN_OUT_SINE, Ease::fromString("inOutSine"));
		self::assertSame(Ease::IN_OUT_SINE, Ease::fromString("ease-in-out-sine"));
		self::assertSame(Ease::IN_OUT_SINE, Ease::fromString(" IN OUT SINE "));
		self::assertNull(Ease::tryFromString("wobbly"));
	}

	public function testUnknownEaseListsValidValues() : void{
		$this->expectException(\InvalidArgumentException::class);
		$this->expectExceptionMessage("in_out_sine");
		Ease::fromString("wobbly");
	}
}
