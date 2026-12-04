<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Ease;
use cinematic\math\CameraMath;

/**
 * An orbit whose radius and height change over time — great for reveal shots that rise above a build.
 *
 * ```php
 * $camera->play(
 *     SpiralModel::around($castle)
 *         ->radiusRange(8, 30)
 *         ->heightRange(2, 25)
 *         ->speed(25)
 *         ->duration(12)
 *         ->ease(Ease::IN_OUT_SINE)
 * );
 * ```
 */
final class SpiralModel extends OrbitModel{

	/** Used when no duration is set: the radius/height change needs an end. */
	public const DEFAULT_DURATION = 10.0;

	private float $endRadius = 12.0;
	private float $endHeight = 12.0;
	private Ease $ease = Ease::IN_OUT_SINE;

	public function getName() : string{
		return "spiral";
	}

	public function getEndRadius() : float{ return $this->endRadius; }

	public function getEndHeight() : float{ return $this->endHeight; }

	public function getDuration() : ?float{
		return $this->duration ?? self::DEFAULT_DURATION;
	}

	public function radiusRange(float $from, float $to) : static{
		$this->radius = $from;
		$this->endRadius = $to;
		return $this;
	}

	public function heightRange(float $from, float $to) : static{
		$this->height = $from;
		$this->endHeight = $to;
		return $this;
	}

	/** Easing applied to the radius/height change. */
	public function ease(Ease $ease) : static{
		$this->ease = $ease;
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		if($this->duration === null){
			$this->duration = self::DEFAULT_DURATION;
		}
		parent::onStart($camera);
	}

	private function progress(float $time) : float{
		return $this->ease->apply($this->duration === null || $this->duration <= 0 ? 1.0 : $time / $this->duration);
	}

	protected function radiusAt(float $time) : float{
		return CameraMath::lerp($this->radius, $this->endRadius, $this->progress($time));
	}

	protected function heightAt(float $time) : float{
		return CameraMath::lerp($this->height, $this->endHeight, $this->progress($time));
	}
}
