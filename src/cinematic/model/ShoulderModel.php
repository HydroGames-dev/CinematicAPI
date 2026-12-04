<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;

/**
 * Over-the-shoulder camera: behind and slightly to the side of an entity, looking where the entity looks.
 * Typical for dialogue scenes and action games.
 *
 * ```php
 * $camera->play(ShoulderModel::of($player)->side(0.8)->distance(2.5));
 * ```
 */
final class ShoulderModel extends BaseModel{

	private Anchor $target;
	private float $distance = 2.5;
	private float $side = 0.8;
	private float $height = 0.2;
	private float $smoothing = 12.0;
	private ?Vector3 $current = null;

	private function __construct(Entity $entity){
		$this->target = Anchor::entity($entity);
	}

	public static function of(Entity $entity) : self{
		return new self($entity);
	}

	public function getName() : string{
		return "shoulder";
	}

	public function distance(float $blocks) : self{
		$this->distance = $blocks;
		return $this;
	}

	/** Positive = right shoulder, negative = left shoulder. */
	public function side(float $blocks) : self{
		$this->side = $blocks;
		return $this;
	}

	/** Height relative to the entity's eyes. */
	public function height(float $blocks) : self{
		$this->height = $blocks;
		return $this;
	}

	public function smoothing(float $sharpness) : self{
		$this->smoothing = $sharpness;
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		$this->current = null;
	}

	protected function isValid(Camera $camera) : bool{
		return $this->target->isValid();
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		$eyes = $this->target->resolve();
		$yaw = $this->target->getYaw();
		$pitch = $this->target->getPitch();
		$look = CameraMath::direction($yaw, $pitch);
		$right = CameraMath::horizontalDirection($yaw + 90.0)->multiply($this->side);
		$desired = $eyes->subtractVector($look->multiply($this->distance))->addVector($right)->add(0, $this->height, 0);

		if($this->current === null || $this->smoothing <= 0){
			$this->current = $desired;
		}else{
			$this->current = CameraMath::lerpVector($this->current, $desired, CameraMath::smoothingFactor($this->smoothing, $deltaSeconds));
		}
		//aim far ahead along the entity's view so the crosshair direction matches
		return $this->shotLookingAt($this->current, $eyes->addVector($look->multiply(32)));
	}
}
