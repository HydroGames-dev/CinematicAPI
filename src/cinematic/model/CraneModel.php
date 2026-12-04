<?php

declare(strict_types=1);

namespace cinematic\model;

use pocketmine\math\Vector3;

/**
 * Vertical camera move (crane / pedestal shot): rises or descends above a base point while keeping a subject in frame.
 *
 * ```php
 * // rise from 2 to 30 blocks above the gate while looking at it
 * $camera->play(CraneModel::rise($gate, 2, 30)->lookAt($gate)->duration(8));
 * ```
 */
final class CraneModel extends DollyModel{

	public static function rise(Vector3 $base, float $fromHeight, float $toHeight) : static{
		return static::between($base->add(0, $fromHeight, 0), $base->add(0, $toHeight, 0));
	}

	public function getName() : string{
		return "crane";
	}
}
