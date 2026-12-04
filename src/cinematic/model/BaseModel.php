<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use cinematic\camera\Ease;
use cinematic\camera\preset\Preset;
use cinematic\camera\Shot;
use cinematic\math\CameraMath;
use cinematic\math\Rotation;
use pocketmine\math\Vector3;
use function max;
use function min;

/**
 * Base class for server-driven camera models.
 *
 * Every {@see BaseModel::interval()} ticks the model computes where the camera should be a moment later and sends it
 * with a short linear ease, so the client interpolates smoothly between updates.
 *
 * Subclasses only implement {@see BaseModel::compute()}.
 */
abstract class BaseModel implements CameraModel, Invalidatable{
	public const TICK_SECONDS = 0.05;

	protected float $elapsed = 0.0;
	protected ?float $duration = null;
	protected int $updateInterval = 1;
	protected bool $clearOnFinish = true;
	protected string $preset = Preset::FREE;
	protected ?Vector3 $lastPosition = null;
	protected ?Rotation $lastRotation = null;
	private int $ticksSinceUpdate = 0;
	private float $timeSinceUpdate = 0.0;
	private bool $running = false;
	private bool $invalidated = false;

	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(Camera, StopReason) : void>
	 */
	private array $stopListeners = [];

	/**
	 * Stops the model automatically after this many seconds. null = run until stopped.
	 */
	public function duration(?float $seconds) : static{
		$this->duration = $seconds;
		return $this;
	}

	public function getDuration() : ?float{ return $this->duration; }

	/**
	 * How many ticks between camera updates. 1 is the smoothest, higher values send fewer packets.
	 */
	public function interval(int $ticks) : static{
		$this->updateInterval = max(1, $ticks);
		return $this;
	}

	/**
	 * Return the view to the player when the model finishes by itself (default true).
	 */
	public function clearOnFinish(bool $clear = true) : static{
		$this->clearOnFinish = $clear;
		return $this;
	}

	public function shouldClearOnFinish() : bool{
		return $this->clearOnFinish;
	}

	/** Camera preset used for the shots (default minecraft:free). */
	public function withPreset(string $preset) : static{
		$this->preset = $preset;
		return $this;
	}

	/**
	 * Registers a listener called once when the model stops (finished, stopped, replaced...).
	 *
	 * @phpstan-param \Closure(Camera, StopReason) : void $listener
	 */
	public function onStop(\Closure $listener) : static{
		$this->stopListeners[] = $listener;
		return $this;
	}

	/**
	 * Shorthand for onStop() that only fires when the model reached its end.
	 *
	 * @phpstan-param \Closure(Camera) : void $listener
	 */
	public function onFinish(\Closure $listener) : static{
		$this->stopListeners[] = static function(Camera $camera, StopReason $reason) use ($listener) : void{
			if($reason === StopReason::FINISHED){
				$listener($camera);
			}
		};
		return $this;
	}

	public function getElapsed() : float{ return $this->elapsed; }

	public function isRunning() : bool{ return $this->running; }

	/** Whether the model stopped because its target became invalid (see {@see Invalidatable}). */
	public function isInvalidated() : bool{ return $this->invalidated; }

	/** 0..1 when a duration is set, otherwise 0. */
	public function getProgress() : float{
		return $this->duration === null || $this->duration <= 0 ? 0.0 : min(1.0, $this->elapsed / $this->duration);
	}

	public function start(Camera $camera) : void{
		$this->elapsed = 0.0;
		$this->ticksSinceUpdate = 0;
		$this->timeSinceUpdate = 0.0;
		$this->running = true;
		$this->invalidated = false;
		$this->lastPosition = null;
		$this->lastRotation = null;
		$this->onStart($camera);
		$shot = $this->compute($camera, 0.0, 0.0);
		if($shot !== null){
			$this->send($camera, $shot->cut());
		}
	}

	public function tick(Camera $camera, float $deltaSeconds) : bool{
		if(!$this->running){
			return false;
		}
		$this->elapsed += $deltaSeconds;
		$this->timeSinceUpdate += $deltaSeconds;
		if(!$this->isValid($camera)){
			$this->invalidated = true;
			return false;
		}
		$finished = $this->duration !== null && $this->elapsed >= $this->duration;
		if(++$this->ticksSinceUpdate >= $this->updateInterval || $finished){
			$step = $this->updateInterval * self::TICK_SECONDS;
			$target = $this->elapsed + $step;
			if($this->duration !== null){
				$target = min($target, $this->duration);
			}
			$shot = $this->compute($camera, $target, $this->timeSinceUpdate);
			if($shot !== null){
				$this->send($camera, $shot->getEase() === null ? $shot->ease(Ease::LINEAR, $step) : $shot);
			}
			$this->ticksSinceUpdate = 0;
			$this->timeSinceUpdate = 0.0;
		}
		return !$finished;
	}

	public function stop(Camera $camera, StopReason $reason) : void{
		if(!$this->running){
			return;
		}
		$this->running = false;
		$this->onStopped($camera, $reason);
		foreach($this->stopListeners as $listener){
			$listener($camera, $reason);
		}
	}

	protected function send(Camera $camera, Shot $shot) : void{
		$rotation = $shot->getRotation();
		if($rotation !== null && $this->lastRotation !== null){
			//keep yaw continuous (170 -> 190 instead of 170 -> -170) so the client never spins the long way round
			$yaw = $this->lastRotation->yaw + CameraMath::angleDelta($this->lastRotation->yaw, $rotation->yaw);
			if($yaw !== $rotation->yaw){
				$shot = $shot->rotation($yaw, $rotation->pitch);
			}
		}
		$this->lastPosition = $shot->getPosition() ?? $this->lastPosition;
		$this->lastRotation = $shot->getRotation() ?? $this->lastRotation;
		$camera->set($shot);
	}

	/**
	 * Builds a free-preset shot at $position looking at $target.
	 */
	protected function shotLookingAt(Vector3 $position, Vector3 $target) : Shot{
		return Shot::preset($this->preset)->position($position)->aimAt($target);
	}

	protected function shotWithRotation(Vector3 $position, float $yaw, float $pitch) : Shot{
		return Shot::preset($this->preset)->position($position)->rotation($yaw, $pitch);
	}

	/** Hook called when the model starts, before the first shot is computed. */
	protected function onStart(Camera $camera) : void{
		//NOOP
	}

	/** Hook called once when the model stops. */
	protected function onStopped(Camera $camera, StopReason $reason) : void{
		//NOOP
	}

	/** Return false to stop the model early (for example when the followed entity despawned). */
	protected function isValid(Camera $camera) : bool{
		return true;
	}

	/**
	 * Computes the shot for a point in time.
	 *
	 * @param float $time         model time (seconds since start) the shot should represent
	 * @param float $deltaSeconds time since the previous computation, useful for smoothing filters
	 * @return Shot|null the shot to send, or null to leave the camera unchanged
	 */
	abstract protected function compute(Camera $camera, float $time, float $deltaSeconds) : ?Shot;
}
