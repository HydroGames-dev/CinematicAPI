<?php

declare(strict_types=1);

namespace cinematic\model;

/**
 * 2D platformer style camera that watches the target from the side.
 *
 * ```php
 * // camera on the south side looking north, level fixed at y=70
 * $camera->play(SideScrollerModel::following($player)->angle(yaw: 180, pitch: 5)->distance(14)->lockY(70));
 * ```
 */
final class SideScrollerModel extends FixedAngleModel{

	public function getName() : string{
		return "sidescroller";
	}

	protected function configureDefaults() : void{
		$this->yaw = 180.0;
		$this->pitch = 5.0;
		$this->distance = 14.0;
		$this->smoothing = 8.0;
	}
}
