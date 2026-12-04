<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\preset\Preset;
use cinematic\camera\Shot;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;

/**
 * Uses the client's native entity attachment: the camera behaves exactly like the player's own third person
 * (or orbit) camera, but around another entity — with full client-side smoothness and collision.
 *
 * ```php
 * // third person view of a boss while the player keeps control of their own character
 * $camera->play(EntityAttachModel::to($boss)->preset(Preset::FOLLOW_ORBIT)->duration(10));
 * ```
 */
final class EntityAttachModel extends BaseModel{

	private Anchor $target;
	private string $attachPreset = Preset::THIRD_PERSON;
	private ?Vector3 $entityOffset = null;
	private bool $targetEntity = false;

	private function __construct(Entity $entity){
		$this->target = Anchor::entity($entity);
	}

	public static function to(Entity $entity) : self{
		return new self($entity);
	}

	public function getName() : string{
		return "attach";
	}

	/** Preset used while attached: third_person (default), third_person_front, follow_orbit or a custom one. */
	public function preset(string $preset) : self{
		$this->attachPreset = $preset;
		return $this;
	}

	public function entityOffset(?Vector3 $offset) : self{
		$this->entityOffset = $offset;
		return $this;
	}

	/** Also make the camera target (look at) the entity — useful with follow_orbit. */
	public function lockOn(bool $lockOn = true) : self{
		$this->targetEntity = $lockOn;
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		$entity = $this->target->getEntity();
		if($entity === null){
			return;
		}
		$shot = Shot::preset($this->attachPreset);
		if($this->entityOffset !== null){
			$shot = $shot->entityOffset($this->entityOffset);
		}
		$camera->set($shot);
		$camera->attachToEntity($entity);
		if($this->targetEntity){
			$camera->targetEntity($entity);
		}
	}

	protected function onStopped(Camera $camera, StopReason $reason) : void{
		if($camera->isOnline() && $camera->isAttached()){
			$camera->detachFromEntity();
		}
	}

	protected function isValid(Camera $camera) : bool{
		return $this->target->isValid();
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		return null; //the client does all the work
	}
}
