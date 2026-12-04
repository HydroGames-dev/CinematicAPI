<?php

declare(strict_types=1);

namespace cinematic\path;

use cinematic\camera\Camera;
use cinematic\camera\Ease;
use cinematic\camera\Shot;
use cinematic\event\PathEndEvent;
use cinematic\event\PathStartEvent;
use cinematic\math\CameraMath;
use cinematic\model\BaseModel;
use cinematic\model\CameraModel;
use cinematic\model\StopReason;
use function abs;
use function count;
use function fmod;
use function max;
use function min;

/**
 * Plays a {@see CameraPath} on a camera. Created by `Camera::playPath()`, or manually:
 *
 * ```php
 * $playback = $camera->play(
 *     (new PathPlayback($path, PlaybackMode::SMOOTH))
 *         ->speed(1.5)
 *         ->onKeyframe(fn(Camera $c, int $i, Keyframe $k) => $c->getPlayer()->sendTip("Shot " . ($i + 1)))
 *         ->onFinish(fn(Camera $c) => $c->getPlayer()->sendMessage("Done!"))
 * );
 * $playback->pause();
 * $playback->seek(10.0);
 * $playback->resume();
 * ```
 */
final class PathPlayback implements CameraModel{

	private float $time = 0.0;
	private float $speed = 1.0;
	private bool $paused = false;
	private ?bool $loop = null;
	private bool $clearOnFinish = true;
	private int $interval = 1;
	private int $ticksSinceUpdate = 0;
	private int $nextKeyframe = 0;
	private int $nextDeparture = 0;
	private bool $cutNext = false;
	private ?float $lastYaw = null;
	private ?float $lastFov = null;
	private bool $fovChanged = false;
	private bool $running = false;
	private int $loops = 0;

	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(Camera, StopReason) : void>
	 */
	private array $stopListeners = [];
	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(Camera, int, Keyframe) : void>
	 */
	private array $keyframeListeners = [];

	public function __construct(
		private CameraPath $path,
		private PlaybackMode $mode = PlaybackMode::SMOOTH
	){}

	public function getName() : string{
		return "path";
	}

	public function getPath() : CameraPath{ return $this->path; }

	public function getMode() : PlaybackMode{ return $this->mode; }

	/** Current position on the path timeline, in path seconds. */
	public function getTime() : float{ return $this->time; }

	public function getProgress() : float{
		$duration = $this->path->getDuration();
		return $duration <= 0 ? 1.0 : min(1.0, $this->time / $duration);
	}

	/** How many times a looping path has wrapped around. */
	public function getLoopCount() : int{ return $this->loops; }

	public function isRunning() : bool{ return $this->running; }

	/**
	 * Playback speed multiplier: 2.0 = twice as fast, 0.5 = slow motion. In SPLINE mode the client plays the spline at
	 * the speed set when it is sent (at the start and at each loop).
	 */
	public function speed(float $multiplier) : self{
		$this->speed = max(0.01, $multiplier);
		return $this;
	}

	public function getSpeed() : float{ return $this->speed; }

	/** Overrides the path's own loop setting. */
	public function loop(?bool $loop = true) : self{
		$this->loop = $loop;
		return $this;
	}

	/** Ticks between camera updates in smooth mode (1 = smoothest). */
	public function interval(int $ticks) : self{
		$this->interval = max(1, $ticks);
		return $this;
	}

	public function clearOnFinish(bool $clear = true) : self{
		$this->clearOnFinish = $clear;
		return $this;
	}

	public function shouldClearOnFinish() : bool{
		return $this->clearOnFinish;
	}

	/**
	 * @phpstan-param \Closure(Camera, StopReason) : void $listener
	 */
	public function onStop(\Closure $listener) : self{
		$this->stopListeners[] = $listener;
		return $this;
	}

	/**
	 * @phpstan-param \Closure(Camera) : void $listener
	 */
	public function onFinish(\Closure $listener) : self{
		$this->stopListeners[] = static function(Camera $camera, StopReason $reason) use ($listener) : void{
			if($reason === StopReason::FINISHED){
				$listener($camera);
			}
		};
		return $this;
	}

	/**
	 * Called whenever the camera reaches a keyframe.
	 *
	 * @phpstan-param \Closure(Camera, int, Keyframe) : void $listener
	 */
	public function onKeyframe(\Closure $listener) : self{
		$this->keyframeListeners[] = $listener;
		return $this;
	}

	public function pause() : self{
		$this->paused = true;
		return $this;
	}

	public function resume() : self{
		$this->paused = false;
		return $this;
	}

	public function isPaused() : bool{ return $this->paused; }

	/** Jumps to a point of the path (in seconds). Keyframe callbacks in between are not fired. */
	public function seek(float $seconds) : self{
		$this->time = max(0.0, min($this->path->getDuration(), $seconds));
		$times = $this->path->getKeyframeTimes();
		$this->nextKeyframe = 0;
		while($this->nextKeyframe < count($times) && $times[$this->nextKeyframe] <= $this->time){
			$this->nextKeyframe++;
		}
		$this->nextDeparture = 0;
		while($this->nextDeparture < count($times) && $this->departureTime($this->nextDeparture) <= $this->time){
			$this->nextDeparture++;
		}
		$this->cutNext = true;
		return $this;
	}

	public function isLooping() : bool{
		return $this->loop ?? $this->path->isLooping();
	}

	/** How long one playback takes at the current speed, in seconds; null when it loops forever. */
	public function getExpectedDuration() : ?float{
		return $this->isLooping() ? null : $this->path->getDuration() / $this->speed;
	}

	private function departureTime(int $index) : float{
		$keyframe = $this->path->getKeyframe($index);
		return $this->path->getKeyframeTimes()[$index] + ($keyframe?->getHold() ?? 0.0);
	}

	public function start(Camera $camera) : void{
		if($this->path->isEmpty()){
			throw new \InvalidArgumentException("Path \"{$this->path->getName()}\" has no keyframes");
		}
		$this->running = true;
		$this->time = 0.0;
		$this->nextKeyframe = 0;
		$this->nextDeparture = 0;
		$this->ticksSinceUpdate = 0;
		$this->lastYaw = null;
		$this->lastFov = null;
		$this->fovChanged = false;
		$this->loops = 0;

		$this->sendSample($camera, $this->path->sample(0.0), 0.0);
		if($this->mode === PlaybackMode::SPLINE){
			$camera->spline($this->path->toSplineInstruction(Ease::LINEAR, $this->speed));
		}
		(new PathStartEvent($camera->getPlayer(), $this))->call();
		$this->fireKeyframes($camera);
		if($this->mode === PlaybackMode::KEYFRAME){
			// leave the first keyframe now (or after its hold), not one tick late
			$this->sendKeyframeDepartures($camera);
		}
	}

	public function tick(Camera $camera, float $deltaSeconds) : bool{
		if(!$this->running){
			return false;
		}
		if($this->paused){
			return true;
		}
		$duration = $this->path->getDuration();
		$this->time += $deltaSeconds * $this->speed;

		if($this->time >= $duration){
			if($this->isLooping() && $duration > 0){
				$this->fireKeyframes($camera);
				$this->time = fmod($this->time, $duration);
				$this->nextKeyframe = 0;
				$this->nextDeparture = 0;
				$this->loops++;
				if($this->mode === PlaybackMode::SPLINE){
					$camera->spline($this->path->toSplineInstruction(Ease::LINEAR, $this->speed));
				}
			}else{
				$this->time = $duration;
				$this->fireKeyframes($camera);
				if($this->mode !== PlaybackMode::SPLINE){
					$this->sendSample($camera, $this->path->sample($duration), BaseModel::TICK_SECONDS);
				}
				return false;
			}
		}

		$this->fireKeyframes($camera);

		if($this->cutNext && $this->mode !== PlaybackMode::SPLINE){
			$this->cutNext = false;
			$this->sendSample($camera, $this->path->sample($this->time), 0.0);
			return true;
		}

		if($this->mode === PlaybackMode::SMOOTH){
			if(++$this->ticksSinceUpdate >= $this->interval){
				$this->ticksSinceUpdate = 0;
				$step = $this->interval * BaseModel::TICK_SECONDS;
				$target = $this->time + $step * $this->speed;
				if(!$this->isLooping()){
					$target = min($target, $duration);
				}
				$cut = $this->path->getInterpolation() === Interpolation::STEP;
				$this->sendSample($camera, $this->path->sample($target), $cut ? 0.0 : $step);
			}
		}elseif($this->mode === PlaybackMode::KEYFRAME){
			$this->sendKeyframeDepartures($camera);
		}
		return true;
	}

	private function fireKeyframes(Camera $camera) : void{
		$times = $this->path->getKeyframeTimes();
		$count = count($times);
		while($this->nextKeyframe < $count && $this->time >= $times[$this->nextKeyframe]){
			$index = $this->nextKeyframe++;
			$keyframe = $this->path->getKeyframe($index);
			if($keyframe === null){
				continue;
			}
			if($this->mode === PlaybackMode::KEYFRAME && $this->path->getInterpolation() === Interpolation::STEP && ($index > 0 || $this->loops > 0)){
				$this->sendSample($camera, $this->path->sample($times[$index]), 0.0);
			}
			foreach($this->keyframeListeners as $listener){
				$listener($camera, $index, $keyframe);
			}
		}
	}

	/** KEYFRAME mode: when leaving a keyframe, tell the client to ease to the next one. */
	private function sendKeyframeDepartures(Camera $camera) : void{
		if($this->path->getInterpolation() === Interpolation::STEP){
			return;
		}
		$count = $this->path->count();
		while($this->nextDeparture < $count && $this->time >= $this->departureTime($this->nextDeparture)){
			$index = $this->nextDeparture++;
			$segment = $this->path->getSegmentDuration($index);
			if($segment <= 0){
				continue;
			}
			$next = $this->path->getKeyframe(($index + 1) % $count);
			if($next === null){
				continue;
			}
			$rotation = $next->getRotation();
			$yaw = $this->continuousYaw($rotation->yaw);
			$shot = Shot::preset($this->path->getPreset())
				->position($next->getPosition())
				->rotation($yaw, $rotation->pitch)
				->ease($next->getEase(), $segment / $this->speed);
			$camera->set($shot);
			if($next->getFov() !== null){
				$this->sendFov($camera, $next->getFov(), $segment / $this->speed, $next->getEase());
			}
		}
	}

	private function continuousYaw(float $yaw) : float{
		$this->lastYaw = $this->lastYaw === null ? $yaw : $this->lastYaw + CameraMath::angleDelta($this->lastYaw, $yaw);
		return $this->lastYaw;
	}

	private function sendSample(Camera $camera, PathSample $sample, float $easeSeconds) : void{
		$shot = Shot::preset($this->path->getPreset())
			->position($sample->position)
			->rotation($this->continuousYaw($sample->rotation->yaw), $sample->rotation->pitch);
		$camera->set($easeSeconds > 0 ? $shot->ease(Ease::LINEAR, $easeSeconds) : $shot);
		if($sample->fov !== null){
			$this->sendFov($camera, $sample->fov, $easeSeconds, Ease::LINEAR);
		}
	}

	private function sendFov(Camera $camera, float $fov, float $seconds, Ease $ease) : void{
		if($this->lastFov !== null && abs($this->lastFov - $fov) < 0.05){
			return;
		}
		$this->lastFov = $fov;
		$this->fovChanged = true;
		$camera->fov($fov, $seconds, $ease);
	}

	public function stop(Camera $camera, StopReason $reason) : void{
		if(!$this->running){
			return;
		}
		$this->running = false;
		if($this->fovChanged && $camera->isOnline()){
			$camera->resetFov(0.3);
		}
		foreach($this->stopListeners as $listener){
			$listener($camera, $reason);
		}
		(new PathEndEvent($camera->getPlayer(), $this, $reason))->call();
	}
}
