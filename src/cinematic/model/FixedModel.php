<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\math\Rotation;
use pocketmine\math\Vector3;

/**
 * A static camera: one position, one direction. Useful as a "shot" inside sequences and cutscenes.
 *
 * ```php
 * $camera->play(FixedModel::at($pos)->lookAt($statue)->duration(5));
 * ```
 */
final class FixedModel extends BaseModel{

	private ?Vector3 $lookAt = null;
	private ?Rotation $rotation = null;
	private bool $sent = false;

	private function __construct(private Vector3 $position){}

	public static function at(Vector3 $position) : self{
		return new self($position->asVector3());
	}

	public function getName() : string{
		return "fixed";
	}

	public function lookAt(Vector3 $target) : self{
		$this->lookAt = $target->asVector3();
		return $this;
	}

	public function rotation(float $yaw, float $pitch) : self{
		$this->rotation = new Rotation($yaw, $pitch);
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		$this->sent = false;
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		if($this->sent){
			return null;
		}
		$this->sent = true;
		if($this->lookAt !== null){
			return $this->shotLookingAt($this->position, $this->lookAt);
		}
		$rotation = $this->rotation ?? $camera->getRotation();
		return $this->shotWithRotation($this->position, $rotation->yaw, $rotation->pitch);
	}
}
