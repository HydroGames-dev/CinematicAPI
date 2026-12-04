<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use cinematic\math\Rotation;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;

/**
 * A camera standing still that turns to keep a target in view — like a security camera or a sports broadcast camera.
 *
 * ```php
 * $camera->play(TargetModel::from(new Vector3(0, 80, 0))->target($runner)->smoothing(6));
 * ```
 */
final class TargetModel extends BaseModel{

	private ?Anchor $target = null;
	private float $smoothing = 0.0;
	private ?Rotation $current = null;

	private function __construct(private Vector3 $position){}

	public static function from(Vector3 $position) : self{
		return new self($position->asVector3());
	}

	public function getName() : string{
		return "target";
	}

	public function target(Vector3|Entity|Anchor $target) : self{
		$this->target = Anchor::of($target);
		return $this;
	}

	public function position(Vector3 $position) : self{
		$this->position = $position->asVector3();
		return $this;
	}

	/**
	 * Delays the rotation so fast targets are followed like by a human operator. 0 = instant (default), 4..10 = cinematic.
	 */
	public function smoothing(float $sharpness) : self{
		$this->smoothing = $sharpness;
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		if($this->target === null){
			throw new \LogicException("TargetModel needs a target, call target() before playing it");
		}
		$this->current = null;
	}

	protected function isValid(Camera $camera) : bool{
		return $this->target === null || $this->target->isValid();
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		if($this->target === null){
			return null;
		}
		$desired = CameraMath::lookAt($this->position, $this->target->resolve());
		if($this->current === null || $this->smoothing <= 0){
			$this->current = $desired;
		}else{
			$this->current = $this->current->lerp($desired, CameraMath::smoothingFactor($this->smoothing, $deltaSeconds));
		}
		return $this->shotWithRotation($this->position, $this->current->yaw, $this->current->pitch);
	}
}
