<?php

declare(strict_types=1);

namespace cinematic\cutscene;

use cinematic\camera\Camera;
use cinematic\event\CutsceneEndEvent;
use cinematic\event\CutsceneStartEvent;
use cinematic\model\StopReason;
use pocketmine\entity\Location;
use pocketmine\player\Player;
use pocketmine\Server;
use function count;
use function min;

/**
 * One playback of a {@see Cutscene} for one viewer. Returned by `Cutscene::play()`.
 *
 * ```php
 * foreach($intro->play($player) as $playback){
 *     $playback->onEnd(function(CutscenePlayer $playback, StopReason $reason) : void{
 *         $playback->getViewer()->sendMessage($reason === StopReason::SKIPPED ? "Skipped!" : "Welcome!");
 *     });
 * }
 * ```
 */
final class CutscenePlayer{

	private float $elapsed = 0.0;
	private int $nextEvent = 0;
	private bool $running = false;
	private float $hintTimer = 0.0;
	private ?Location $origin = null;
	private bool $wasInvisible = false;

	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(CutscenePlayer, StopReason) : void>
	 */
	private array $endListeners = [];

	public function __construct(
		private Cutscene $cutscene,
		private Player $viewer,
		private Camera $camera
	){}

	public function getCutscene() : Cutscene{ return $this->cutscene; }

	public function getViewer() : Player{ return $this->viewer; }

	public function getCamera() : Camera{ return $this->camera; }

	public function getElapsed() : float{ return $this->elapsed; }

	public function getProgress() : float{
		$duration = $this->cutscene->getDuration();
		return $duration <= 0 ? 1.0 : min(1.0, $this->elapsed / $duration);
	}

	public function isRunning() : bool{ return $this->running; }

	/**
	 * @phpstan-param \Closure(CutscenePlayer, StopReason) : void $listener
	 */
	public function onEnd(\Closure $listener) : self{
		$this->endListeners[] = $listener;
		return $this;
	}

	/**
	 * @internal use Cutscene::play()
	 * @return bool false if a plugin cancelled the CutsceneStartEvent
	 */
	public function start() : bool{
		$event = new CutsceneStartEvent($this->viewer, $this->cutscene);
		$event->call();
		if($event->isCancelled()){
			return false;
		}
		$this->running = true;
		$this->origin = $this->viewer->getLocation();
		$this->wasInvisible = $this->viewer->isInvisible();

		if($this->cutscene->isHidingHud()){
			$this->camera->hideHud();
		}
		if($this->cutscene->isFreezing()){
			$this->viewer->setNoClientPredictions(true);
		}
		if($this->cutscene->isInvisible()){
			$this->viewer->setInvisible(true);
		}
		$this->showSkipHint();
		$this->runDueEvents();
		return true;
	}

	/**
	 * @internal
	 * @return bool false once finished
	 */
	public function tick(float $deltaSeconds) : bool{
		if(!$this->running){
			return false;
		}
		if(!$this->viewer->isConnected()){
			$this->stop(StopReason::DISCONNECTED);
			return false;
		}
		$this->elapsed += $deltaSeconds;
		$this->runDueEvents();
		if(!$this->running){
			return false; //an action stopped the cutscene
		}

		$this->hintTimer += $deltaSeconds;
		if($this->hintTimer >= 2.0){
			$this->hintTimer = 0.0;
			$this->showSkipHint();
		}

		if($this->elapsed >= $this->cutscene->getDuration()){
			$this->stop(StopReason::FINISHED);
			return false;
		}
		return true;
	}

	private function runDueEvents() : void{
		$events = $this->cutscene->getEvents();
		$count = count($events);
		while($this->running && $this->nextEvent < $count && $events[$this->nextEvent]->time <= $this->elapsed){
			$event = $events[$this->nextEvent++];
			try{
				$event->action->execute($this);
			}catch(\Throwable $e){
				Server::getInstance()->getLogger()->error("Cutscene \"{$this->cutscene->getName()}\": " . $event->action->getType() . " action at {$event->time}s failed: " . $e->getMessage());
				Server::getInstance()->getLogger()->logException($e);
			}
		}
	}

	/**
	 * Delays the next skip hint, so an action bar message sent by the cutscene stays visible.
	 */
	public function holdSkipHint(float $seconds) : void{
		//the hint is refreshed when the timer reaches 2 seconds
		$this->hintTimer = min($this->hintTimer, 2.0 - $seconds);
	}

	private function showSkipHint() : void{
		$hint = $this->cutscene->getSkipHint();
		if($hint !== null && $hint !== "" && $this->cutscene->isSkippable()){
			$this->viewer->sendActionBarMessage($hint);
		}
	}

	/** Skips the cutscene if it is skippable. */
	public function skip() : bool{
		if(!$this->running || !$this->cutscene->isSkippable()){
			return false;
		}
		$this->stop(StopReason::SKIPPED);
		return true;
	}

	/**
	 * Ends the cutscene immediately and restores the viewer.
	 */
	public function stop(StopReason $reason = StopReason::STOPPED) : void{
		if(!$this->running){
			return;
		}
		$this->running = false;
		if($this->viewer->isConnected()){
			$this->camera->reset();
			if($this->cutscene->isFreezing()){
				$this->viewer->setNoClientPredictions(false);
			}
			if($this->cutscene->isInvisible()){
				$this->viewer->setInvisible($this->wasInvisible);
			}
			if($this->cutscene->isRestoringPosition() && $this->origin !== null && $this->origin->isValid()){
				$this->viewer->teleport($this->origin);
			}
			$this->viewer->sendActionBarMessage("");
		}else{
			$this->camera->stop(false, StopReason::DISCONNECTED);
		}
		foreach($this->endListeners as $listener){
			$listener($this, $reason);
		}
		(new CutsceneEndEvent($this->viewer, $this->cutscene, $reason))->call();
	}
}
