<?php

declare(strict_types=1);

namespace cinematic\model;

/**
 * Bird's-eye camera looking straight down (or at a steep angle) on a target. Great for minigame overviews and RTS views.
 *
 * ```php
 * $camera->play(TopDownModel::following($player)->distance(20));
 * $camera->play(TopDownModel::following($arenaCenter)->angle(yaw: 0, pitch: 70)->distance(40));
 * ```
 */
final class TopDownModel extends FixedAngleModel{

	public function getName() : string{
		return "topdown";
	}

	protected function configureDefaults() : void{
		$this->yaw = 180.0; //north is "up" on screen
		$this->pitch = 89.9; //exactly 90 makes the yaw meaningless on some clients
		$this->distance = 18.0;
	}
}
