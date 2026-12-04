<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;

/**
 * Chase camera: stays behind an entity, turning with it, with optional smoothing for a cinematic "drone" feel.
 *
 * ```php
 * $camera->play(FollowModel::behind($racer)->distance(6)->height(2.5)->smoothing(5));
 * ```
 */
final class FollowModel extends BaseModel{

	private Anchor $target;
	private float $distance = 5.0;
	private float $height = 2.0;
	private float $side = 0.0;
	/** null = the target's eye height */
	private ?float $lookHeight = null;
	private float $resolvedLookHeight = 1.6;
	private float $smoothing = 8.0;
	private ?float $fixedYaw = null;
	private ?Vector3 $current = null;

	private function __construct(Entity $entity){
		$this->target = Anchor::entity($entity, eyeLevel: false);
	}

	public static function behind(Entity $entity) : self{
		return new self($entity);
	}

	public function getName() : string{
		return "follow";
	}

	/** Horizontal distance behind the entity. Negative values put the camera in front. */
	public function distance(float $blocks) : self{
		$this->distance = $blocks;
		return $this;
	}

	/** Height above the entity's feet. */
	public function height(float $blocks) : self{
		$this->height = $blocks;
		return $this;
	}

	/** Sideways offset, positive = to the entity's right. */
	public function side(float $blocks) : self{
		$this->side = $blocks;
		return $this;
	}

	/** Height above the feet that the camera aims at; null (the default) = the target's eye level. */
	public function lookHeight(?float $blocks) : self{
		$this->lookHeight = $blocks;
		return $this;
	}

	/** Position smoothing sharpness. 0 = rigid, 3..10 = smooth drone feel (default 8). */
	public function smoothing(float $sharpness) : self{
		$this->smoothing = $sharpness;
		return $this;
	}

	/** Use a fixed direction instead of turning with the entity. */
	public function fixedYaw(?float $yaw) : self{
		$this->fixedYaw = $yaw;
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		$this->current = null;
		$entity = $this->target->getEntity();
		$this->resolvedLookHeight = $this->lookHeight ?? ($entity !== null ? $entity->getEyeHeight() : 1.6);
	}

	protected function isValid(Camera $camera) : bool{
		return $this->target->isValid();
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : Shot{
		$feet = $this->target->resolve();
		$yaw = $this->fixedYaw ?? $this->target->getYaw();
		$back = CameraMath::horizontalDirection($yaw)->multiply(-$this->distance);
		$right = CameraMath::horizontalDirection($yaw + 90.0)->multiply($this->side);
		$desired = $feet->addVector($back)->addVector($right)->add(0, $this->height, 0);

		if($this->current === null || $this->smoothing <= 0){
			$this->current = $desired;
		}else{
			$this->current = CameraMath::lerpVector($this->current, $desired, CameraMath::smoothingFactor($this->smoothing, $deltaSeconds));
		}
		return $this->shotLookingAt($this->current, $feet->add(0, $this->resolvedLookHeight, 0));
	}
}
