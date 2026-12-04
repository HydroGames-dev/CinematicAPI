<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;

/**
 * Follows a target from a fixed viewing angle (the camera never rotates). This is the base of the
 * {@see TopDownModel}, {@see SideScrollerModel} and {@see IsometricModel}, and can be used directly for any angle.
 *
 * ```php
 * $camera->play(FixedAngleModel::following($player)->angle(yaw: 30, pitch: 50)->distance(14));
 * ```
 */
class FixedAngleModel extends BaseModel{

	protected Anchor $target;
	protected float $yaw = 0.0;
	protected float $pitch = 45.0;
	protected float $distance = 12.0;
	protected float $smoothing = 6.0;
	protected ?float $lockedY = null;
	protected ?Vector3 $current = null;

	final protected function __construct(Vector3|Entity|Anchor $target){
		$this->target = $target instanceof Entity ? Anchor::entity($target, eyeLevel: false) : Anchor::of($target);
		$this->configureDefaults();
	}

	public static function following(Vector3|Entity|Anchor $target) : static{
		return new static($target);
	}

	public function getName() : string{
		return "fixed_angle";
	}

	protected function configureDefaults() : void{
		//NOOP
	}

	/** Viewing direction: the camera looks along this yaw/pitch at the target. */
	public function angle(float $yaw, float $pitch) : static{
		$this->yaw = $yaw;
		$this->pitch = $pitch;
		return $this;
	}

	public function getYaw() : float{ return $this->yaw; }

	public function getPitch() : float{ return $this->pitch; }

	/** Distance from the target in blocks. */
	public function distance(float $blocks) : static{
		$this->distance = $blocks;
		return $this;
	}

	public function smoothing(float $sharpness) : static{
		$this->smoothing = $sharpness;
		return $this;
	}

	/** Keeps the camera at a fixed Y instead of following the target vertically. */
	public function lockY(?float $y) : static{
		$this->lockedY = $y;
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		$this->current = null;
	}

	protected function isValid(Camera $camera) : bool{
		return $this->target->isValid();
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		$target = $this->target->resolve();
		$desired = $target->subtractVector(CameraMath::direction($this->yaw, $this->pitch)->multiply($this->distance));
		if($this->lockedY !== null){
			$desired = new Vector3($desired->x, $this->lockedY, $desired->z);
		}
		if($this->current === null || $this->smoothing <= 0){
			$this->current = $desired;
		}else{
			$this->current = CameraMath::lerpVector($this->current, $desired, CameraMath::smoothingFactor($this->smoothing, $deltaSeconds));
		}
		return $this->shotWithRotation($this->current, $this->yaw, $this->pitch);
	}
}
