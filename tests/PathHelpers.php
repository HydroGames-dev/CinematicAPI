<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\path\CameraPath;
use cinematic\path\Keyframe;
use PHPUnit\Framework\Assert;

trait PathHelpers{

	/** Keyframe at $index; a negative index counts from the end. */
	private static function keyframe(CameraPath $path, int $index) : Keyframe{
		$keyframe = $path->getKeyframe($index < 0 ? $path->count() + $index : $index);
		Assert::assertNotNull($keyframe, "keyframe $index exists");
		return $keyframe;
	}
}
