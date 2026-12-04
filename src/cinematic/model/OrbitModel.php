<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;
use function abs;

/**
 * Circles around a point or an entity while looking at it.
 *
 * ```php
 * // one slow revolution around the spawn statue
 * $camera->play(OrbitModel::around($statue)->radius(12)->height(6)->speed(15)->revolutions(1));
 *
 * // keep circling a moving player
 * $camera->play(OrbitModel::around($player)->radius(5)->speed(30));
 * ```
 */
class OrbitModel extends BaseModel{

	protected Anchor $center;
	protected float $radius = 6.0;
	protected float $height = 3.0;
	protected float $speed = 20.0;
	protected ?float $startAngle = null;
	protected float $lookOffsetY = 0.0;
	protected float $angle = 0.0;

	final protected function __construct(Vector3|Entity|Anchor $center){
		$this->center = Anchor::of($center);
	}

	/**
	 * @param Vector3|Entity|Anchor $center fixed point or an entity to orbit (followed while it moves)
	 */
	public static function around(Vector3|Entity|Anchor $center) : static{
		return new static($center);
	}

	public function getName() : string{
		return "orbit";
	}

	public function getRadius() : float{ return $this->radius; }

	public function getHeight() : float{ return $this->height; }

	public function getSpeed() : float{ return $this->speed; }

	/** Distance from the centre in blocks. */
	public function radius(float $radius) : static{
		$this->radius = $radius;
		return $this;
	}

	/** Height above the centre in blocks. */
	public function height(float $height) : static{
		$this->height = $height;
		return $this;
	}

	/** Degrees per second. Positive values orbit clockwise seen from above (north at the top), negative counter-clockwise. */
	public function speed(float $degreesPerSecond) : static{
		$this->speed = $degreesPerSecond;
		return $this;
	}

	/** Sets the direction while keeping the speed: clockwise or counter-clockwise seen from above (north at the top). */
	public function clockwise(bool $clockwise = true) : static{
		$this->speed = $clockwise ? abs($this->speed) : -abs($this->speed);
		return $this;
	}

	/**
	 * Starting angle in degrees (0 = south of the centre, 90 = west, 180 = north, 270 = east).
	 * By default the orbit starts behind the current camera so the transition is seamless.
	 */
	public function startAngle(?float $degrees) : static{
		$this->startAngle = $degrees;
		return $this;
	}

	/** Vertical offset of the point the camera looks at (e.g. 1.5 to look at a statue's head). */
	public function lookOffset(float $y) : static{
		$this->lookOffsetY = $y;
		return $this;
	}

	/** Stops after the given number of full turns. */
	public function revolutions(float $turns) : static{
		if($this->speed == 0){
			throw new \LogicException("Set a non-zero speed before revolutions()");
		}
		$this->duration = abs(360 * $turns / $this->speed);
		return $this;
	}

	protected function onStart(Camera $camera) : void{
		if($this->startAngle !== null){
			$this->angle = $this->startAngle;
		}else{
			//start on the side of the centre where the camera currently is
			$this->angle = CameraMath::lookAt($this->center->resolve(), $camera->getPosition())->yaw;
		}
	}

	protected function isValid(Camera $camera) : bool{
		return $this->center->isValid();
	}

	protected function radiusAt(float $time) : float{
		return $this->radius;
	}

	protected function heightAt(float $time) : float{
		return $this->height;
	}

	protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot{
		$center = $this->center->resolve();
		$angle = $this->angle + $this->speed * $time;
		$position = CameraMath::orbitPoint($center, $this->radiusAt($time), $angle, $this->heightAt($time));
		return $this->shotLookingAt($position, $center->add(0, $this->lookOffsetY, 0));
	}
}
