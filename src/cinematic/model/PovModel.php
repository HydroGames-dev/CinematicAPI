<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;

/**
 * Point-of-view camera: see exactly what another entity sees. Perfect for spectator modes, replays and killcams.
 *
 * ```php
 * $camera->play(PovModel::of($target));               // first person
 * $camera->play(PovModel::of($target)->behind(3.0));  // pulled back slightly
 * ```
 */
final class PovModel extends BaseModel{

	private Anchor $target;
	private float $behind = 0.0;
	private Vector3 $offset;

	private function __construct(Entity $entity){
		$this->target = Anchor::entity($entity);
		$this->offset = Vector3::zero();
	}

	public static function of(Entity $entity) : self{
		return new self($entity);
	}

	public function getName() : string{
		return "pov";
	}

	/** Pulls the camera back along the view direction (0 = exactly at the eyes). */
	public function behind(float $blocks) : self{
		$this->behind = $blocks;
		return $this;
	}

	/** World-space offset added to the eye position. */
	public function offset(Vector3 $offset) : self{
		$this->offset = $offset;
		return $this;
	}

	public function getEntity() : ?Entity{
		return $this->target->getEntity();
	}

	protected function isValid(Camera $camera) : bool{
		return $this->target->isValid();
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		$yaw = $this->target->getYaw();
		$pitch = $this->target->getPitch();
		$position = $this->target->resolve()->addVector($this->offset);
		if($this->behind != 0.0){
			$position = $position->subtractVector(CameraMath::direction($yaw, $pitch)->multiply($this->behind));
		}
		return $this->shotWithRotation($position, $yaw, $pitch);
	}
}
