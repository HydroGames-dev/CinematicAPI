<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Camera;
use function array_values;
use function count;

/**
 * Plays several models one after another. Every model except possibly the last needs a duration.
 *
 * ```php
 * $camera->play(SequenceModel::of(
 *     FixedModel::at($a)->lookAt($gate)->duration(3),
 *     DollyModel::between($a, $b)->lookAt($gate)->duration(5),
 *     OrbitModel::around($gate)->radius(10)->revolutions(1),
 * )->loop());
 * ```
 */
final class SequenceModel implements CameraModel, Invalidatable{

	/**
	 * @var CameraModel[]
	 * @phpstan-var list<CameraModel>
	 */
	private array $models;
	private int $index = 0;
	private bool $loop = false;
	private bool $clearOnFinish = true;
	private bool $invalidated = false;
	private bool $running = false;

	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(Camera, StopReason) : void>
	 */
	private array $stopListeners = [];

	private function __construct(CameraModel ...$models){
		if(count($models) === 0){
			throw new \InvalidArgumentException("A sequence needs at least one model");
		}
		$this->models = array_values($models);
	}

	public static function of(CameraModel ...$models) : self{
		return new self(...$models);
	}

	public function getName() : string{
		return "sequence";
	}

	public function then(CameraModel $model) : self{
		$this->models[] = $model;
		return $this;
	}

	public function loop(bool $loop = true) : self{
		$this->loop = $loop;
		return $this;
	}

	public function clearOnFinish(bool $clear = true) : self{
		$this->clearOnFinish = $clear;
		return $this;
	}

	/**
	 * @phpstan-param \Closure(Camera, StopReason) : void $listener
	 */
	public function onStop(\Closure $listener) : self{
		$this->stopListeners[] = $listener;
		return $this;
	}

	public function getCurrent() : CameraModel{
		return $this->models[$this->index];
	}

	public function getIndex() : int{
		return $this->index;
	}

	public function isInvalidated() : bool{
		return $this->invalidated;
	}

	public function shouldClearOnFinish() : bool{
		return $this->clearOnFinish;
	}

	public function start(Camera $camera) : void{
		$this->index = 0;
		$this->running = true;
		$this->invalidated = false;
		$this->models[0]->start($camera);
	}

	public function tick(Camera $camera, float $deltaSeconds) : bool{
		if(!$this->running){
			return false;
		}
		$current = $this->models[$this->index];
		if($current->tick($camera, $deltaSeconds)){
			return true;
		}
		if($current instanceof Invalidatable && $current->isInvalidated()){
			$current->stop($camera, StopReason::INVALID);
			$this->invalidated = true;
			return false;
		}
		$current->stop($camera, StopReason::FINISHED);
		$next = $this->index + 1;
		if($next >= count($this->models)){
			if(!$this->loop){
				return false;
			}
			$next = 0;
		}
		$this->index = $next;
		$this->models[$next]->start($camera);
		return true;
	}

	public function stop(Camera $camera, StopReason $reason) : void{
		if(!$this->running){
			return;
		}
		$this->running = false;
		if($reason !== StopReason::FINISHED && !$this->invalidated){
			$this->models[$this->index]->stop($camera, $reason);
		}
		foreach($this->stopListeners as $listener){
			$listener($camera, $reason);
		}
	}
}
