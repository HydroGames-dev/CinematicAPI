<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Ease;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use cinematic\math\Rotation;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;

/**
 * Moves the camera along a straight track, optionally keeping a subject in frame. Also known as a tracking shot,
 * or a "fly-by" when the subject is passed on the way.
 *
 * ```php
 * $camera->play(
 *     DollyModel::between($start, $end)
 *         ->lookAt($statue)
 *         ->duration(6)
 *         ->ease(Ease::IN_OUT_SINE)
 * );
 * ```
 */
class DollyModel extends BaseModel{

	protected ?Vector3 $from;
	protected Vector3 $to;
	protected ?Anchor $lookAt = null;
	protected ?Rotation $fromRotation = null;
	protected ?Rotation $toRotation = null;
	protected Ease $ease = Ease::IN_OUT_SINE;
	private ?Vector3 $resolvedFrom = null;
	private ?Rotation $resolvedFromRotation = null;

	final protected function __construct(?Vector3 $from, Vector3 $to){
		$this->from = $from?->asVector3();
		$this->to = $to->asVector3();
		$this->duration = 5.0;
	}

	/**
	 * @param Vector3|null $from start of the track, or null to start from wherever the camera currently is
	 */
	public static function between(?Vector3 $from, Vector3 $to) : static{
		return new static($from, $to);
	}

	/** Track from the current camera position to $to. */
	public static function to(Vector3 $to) : static{
		return new static(null, $to);
	}

	public function getName() : string{
		return "dolly";
	}

	/** Keeps a point or entity in frame during the whole move. */
	public function lookAt(Vector3|Entity|Anchor|null $target) : static{
		$this->lookAt = $target === null ? null : Anchor::of($target);
		return $this;
	}

	/** Rotations to interpolate between when no lookAt target is set. */
	public function rotations(?Rotation $from, Rotation $to) : static{
		$this->fromRotation = $from;
		$this->toRotation = $to;
		return $this;
	}

	public function ease(Ease $ease) : static{
		$this->ease = $ease;
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		$this->resolvedFrom = $this->from ?? $camera->getPosition();
		$this->resolvedFromRotation = $this->fromRotation ?? $camera->getRotation();
	}

	protected function isValid(Camera $camera) : bool{
		return $this->lookAt === null || $this->lookAt->isValid();
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		$from = $this->resolvedFrom ?? $this->to;
		$t = $this->duration === null || $this->duration <= 0 ? 1.0 : $time / $this->duration;
		$u = $this->ease->apply($t);
		$position = CameraMath::lerpVector($from, $this->to, $u);
		if($this->lookAt !== null){
			return $this->shotLookingAt($position, $this->lookAt->resolve());
		}
		$fromRotation = $this->resolvedFromRotation ?? Rotation::zero();
		$rotation = $fromRotation->lerp($this->toRotation ?? $fromRotation, $u);
		return $this->shotWithRotation($position, $rotation->yaw, $rotation->pitch);
	}
}
