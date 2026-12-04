<?php

declare(strict_types=1);

namespace cinematic\model;

use pocketmine\entity\Entity;
use pocketmine\entity\Living;
use pocketmine\math\Vector3;

/**
 * A point the camera can orbit, follow or look at: either a fixed position or an entity (which can move).
 */
final class Anchor{

	private function __construct(
		private ?Vector3 $point,
		private ?Entity $entity,
		private Vector3 $offset,
		private bool $eyeLevel
	){}

	/**
	 * @param Vector3|Entity|Anchor $value an entity is followed at its eye level
	 */
	public static function of(Vector3|Entity|Anchor $value) : self{
		if($value instanceof self){
			return $value;
		}
		if($value instanceof Entity){
			return self::entity($value);
		}
		return self::point($value);
	}

	public static function point(Vector3 $point) : self{
		return new self($point->asVector3(), null, Vector3::zero(), false);
	}

	/**
	 * @param bool $eyeLevel aim at the entity's eyes instead of its feet
	 */
	public static function entity(Entity $entity, ?Vector3 $offset = null, bool $eyeLevel = true) : self{
		return new self(null, $entity, $offset ?? Vector3::zero(), $eyeLevel);
	}

	public function withOffset(Vector3 $offset) : self{
		return new self($this->point, $this->entity, $offset, $this->eyeLevel);
	}

	public function getOffset() : Vector3{
		return $this->offset;
	}

	public function getEntity() : ?Entity{
		return $this->entity;
	}

	public function isEntity() : bool{
		return $this->entity !== null;
	}

	/** False once a followed entity has despawned or died. */
	public function isValid() : bool{
		if($this->entity === null){
			return true;
		}
		if($this->entity->isClosed() || $this->entity->isFlaggedForDespawn()){
			return false;
		}
		return !($this->entity instanceof Living) || $this->entity->isAlive();
	}

	/** Current world position (including the offset). */
	public function resolve() : Vector3{
		if($this->entity !== null){
			$base = $this->eyeLevel ? $this->entity->getEyePos() : $this->entity->getPosition()->asVector3();
			return $base->addVector($this->offset);
		}
		/** @var Vector3 $point */
		$point = $this->point;
		return $point->addVector($this->offset);
	}

	/** Yaw of the entity, or 0 for fixed points. */
	public function getYaw() : float{
		return $this->entity?->getLocation()->yaw ?? 0.0;
	}

	public function getPitch() : float{
		return $this->entity?->getLocation()->pitch ?? 0.0;
	}
}
