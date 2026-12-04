<?php

declare(strict_types=1);

namespace cinematic\model;

/**
 * Classic isometric (diablo-like) view: the camera looks diagonally towards the north-east (yaw 225°) from
 * ~35° above (arctan of 1/√2, the true isometric angle).
 *
 * ```php
 * $camera->play(IsometricModel::following($player)->distance(16));
 * ```
 */
final class IsometricModel extends FixedAngleModel{

	public function getName() : string{
		return "isometric";
	}

	protected function configureDefaults() : void{
		$this->yaw = 225.0;
		$this->pitch = 35.264;
		$this->distance = 16.0;
	}
}
