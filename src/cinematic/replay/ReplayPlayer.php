<?php

declare(strict_types=1);

namespace cinematic\replay;

use cinematic\camera\CameraManager;
use cinematic\event\ReplayPlaybackEndEvent;
use cinematic\event\ReplayPlaybackStartEvent;
use cinematic\model\FollowModel;
use cinematic\model\OrbitModel;
use cinematic\model\PovModel;
use cinematic\model\StopReason;
use cinematic\path\CameraPath;
use cinematic\path\PathPlayback;
use cinematic\replay\entity\ReplayEntity;
use cinematic\replay\entity\ReplayHuman;
use cinematic\replay\entity\ReplayMob;
use pocketmine\entity\Living;
use pocketmine\entity\Location;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\BlockPosition;
use pocketmine\network\mcpe\protocol\UpdateBlockPacket;
use pocketmine\player\GameMode;
use pocketmine\player\Player;
use pocketmine\utils\TextFormat;
use pocketmine\world\World;
use function array_keys;
use function count;
use function floor;
use function intdiv;
use function is_array;
use function is_int;
use function is_string;
use function max;
use function min;
use function round;
use function spl_object_id;
use function sprintf;

/**
 * Plays a {@see Replay} for one or more viewers. Recorded players and mobs are re-enacted by ghost entities only the
 * viewers can see, and recorded block changes are shown to the viewers only (the real world is never modified).
 *
 * ```php
 * $playback = Cinematic::watchReplay("bedwars-final", $player)
 *     ->speed(2.0)
 *     ->follow("Steve")
 *     ->onMarker(fn(ReplayPlayer $p, string $label) => $p->speed(0.5))
 *     ->onEnd(fn(ReplayPlayer $p, StopReason $reason) => $player->sendMessage("Replay over"));
 *
 * $playback->seek(30);  // jump to 0:30
 * $playback->pause();
 * ```
 */
final class ReplayPlayer{

	public const MIN_SPEED = 0.1;
	public const MAX_SPEED = 10.0;

	/** Ghost entities further than this from their last position are teleported instead of interpolated. */
	private const TELEPORT_DISTANCE_SQUARED = 64.0;

	private bool $running = false;
	private bool $paused = false;
	private float $speed = 1.0;
	private bool $loop = false;
	private bool $spectatorMode = true;
	private bool $showChat = true;
	private bool $showHud = true;
	private bool $restorePosition = true;

	/** Every frame with a tick lower than this has been applied. */
	private float $position = 0.0;
	private int $frameIndex = 0;

	/**
	 * @var ReplayFrame[]
	 * @phpstan-var list<ReplayFrame>
	 */
	private array $frames = [];

	/**
	 * @var Player[]
	 * @phpstan-var array<int, Player>
	 */
	private array $viewers = [];

	/** @phpstan-var array<int, array{GameMode, Location}> */
	private array $viewerStates = [];

	/**
	 * @var Living[]|ReplayEntity[]
	 * @phpstan-var array<int, Living&ReplayEntity>
	 */
	private array $entities = [];

	/** @phpstan-var array<int, array{float, float, float, float, float}> actor id => last known move (alive actors only) */
	private array $actorMoves = [];

	/** @phpstan-var array<int, array<string, mixed>> actor id => merged state (alive actors only) */
	private array $actorStates = [];

	/** @phpstan-var array<string, array{int, int, int, int}> "x:y:z" => [x, y, z, palette index] currently shown */
	private array $blockStates = [];

	private int $blockResyncCountdown = 0;
	private int $tickCounter = 0;

	/** @phpstan-var array{string, int|null, float, float} camera mode, actor, param1, param2 */
	private array $cameraMode = ["free", null, 0.0, 0.0];

	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(ReplayPlayer, StopReason) : void>
	 */
	private array $endListeners = [];

	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(ReplayPlayer, string, array<mixed>) : void>
	 */
	private array $markerListeners = [];

	public function __construct(
		private Replay $replay,
		private World $world,
		private CameraManager $cameras,
		Player ...$viewers
	){
		foreach($viewers as $viewer){
			$this->viewers[spl_object_id($viewer)] = $viewer;
		}
		$this->frames = [];
		foreach($replay->getFrames() as $frame){
			$this->frames[] = $frame;
		}
	}

	public function getReplay() : Replay{ return $this->replay; }

	public function getWorld() : World{ return $this->world; }

	/**
	 * @return Player[]
	 * @phpstan-return array<int, Player>
	 */
	public function getViewers() : array{ return $this->viewers; }

	public function isViewer(Player $player) : bool{
		return isset($this->viewers[spl_object_id($player)]);
	}

	public function isRunning() : bool{ return $this->running; }

	public function isPaused() : bool{ return $this->paused; }

	public function getSpeed() : float{ return $this->speed; }

	/** Current playback time in ticks. */
	public function getTick() : int{
		return max(0, (int) floor($this->position) - 1);
	}

	/** Current playback time in seconds. */
	public function getTime() : float{
		return $this->getTick() / Replay::TICKS_PER_SECOND;
	}

	public function getDuration() : float{
		return $this->replay->getDuration();
	}

	public function getProgress() : float{
		$duration = $this->replay->getDurationTicks();
		return $duration <= 0 ? 1.0 : min(1.0, $this->getTick() / $duration);
	}

	/**
	 * The ghost entity of an actor (by id or name), if it is currently visible.
	 */
	public function getEntity(int|string $actor) : (Living&ReplayEntity)|null{
		$resolved = $this->replay->findActor($actor);
		if($resolved === null){
			return null;
		}
		$entity = $this->entities[$resolved->id] ?? null;
		return $entity !== null && !$entity->isClosed() ? $entity : null;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Options

	/** Playback speed multiplier (0.1 - 10). */
	public function speed(float $multiplier) : self{
		$this->speed = max(self::MIN_SPEED, min(self::MAX_SPEED, $multiplier));
		return $this;
	}

	/** Restart from the beginning when the end is reached. */
	public function loop(bool $loop = true) : self{
		$this->loop = $loop;
		return $this;
	}

	/**
	 * Put viewers in spectator mode while watching (default true). Applies to current viewers immediately; turning it
	 * off gives them back the game mode they had before watching.
	 */
	public function spectatorMode(bool $spectator = true) : self{
		$this->spectatorMode = $spectator;
		if($this->running){
			foreach($this->viewers as $id => $viewer){
				$state = $this->viewerStates[$id] ?? null;
				if($state === null || !$viewer->isConnected()){
					continue;
				}
				$gamemode = $spectator ? GameMode::SPECTATOR : $state[0];
				if($viewer->getGamemode() !== $gamemode){
					$viewer->setGamemode($gamemode);
				}
			}
		}
		return $this;
	}

	/** Show recorded chat messages to viewers (default true). */
	public function showChat(bool $show = true) : self{
		$this->showChat = $show;
		return $this;
	}

	/** Show the time / speed bar above the hotbar (default true). */
	public function showHud(bool $show = true) : self{
		$this->showHud = $show;
		return $this;
	}

	/** Teleport viewers back to where they were when the replay ends (default true). */
	public function restorePosition(bool $restore = true) : self{
		$this->restorePosition = $restore;
		return $this;
	}

	/**
	 * @phpstan-param \Closure(ReplayPlayer, StopReason) : void $listener
	 */
	public function onEnd(\Closure $listener) : self{
		$this->endListeners[] = $listener;
		return $this;
	}

	/**
	 * Called when playback passes a marker added with {@see ReplayRecorder::mark()}.
	 *
	 * @phpstan-param \Closure(ReplayPlayer, string, array<mixed>) : void $listener
	 */
	public function onMarker(\Closure $listener) : self{
		$this->markerListeners[] = $listener;
		return $this;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Camera

	/** Viewers fly around freely (spectator). */
	public function freeCamera() : self{
		$this->cameraMode = ["free", null, 0.0, 0.0];
		foreach($this->viewers as $viewer){
			$this->cameras->get($viewer)->stop();
		}
		return $this;
	}

	/** Chase camera behind an actor. */
	public function follow(int|string $actor, float $distance = 4.0, float $height = 2.0) : self{
		return $this->setCameraMode("follow", $actor, $distance, $height);
	}

	/** See through the eyes of an actor. */
	public function pov(int|string $actor) : self{
		return $this->setCameraMode("pov", $actor, 0.0, 0.0);
	}

	/** Circle around an actor. */
	public function orbit(int|string $actor, float $radius = 6.0, float $speed = 20.0) : self{
		return $this->setCameraMode("orbit", $actor, $radius, $speed);
	}

	/** Fly the viewers' camera along a path while the replay plays. */
	public function playPath(CameraPath $path) : self{
		$this->cameraMode = ["path", null, 0.0, 0.0];
		foreach($this->viewers as $viewer){
			$this->cameras->get($viewer)->play((new PathPlayback($path))->clearOnFinish(true));
		}
		return $this;
	}

	public function getCameraMode() : string{
		return $this->cameraMode[0];
	}

	private function setCameraMode(string $mode, int|string $actor, float $a, float $b) : self{
		$resolved = $this->replay->findActor($actor) ?? throw new \InvalidArgumentException("No actor \"$actor\" in replay \"{$this->replay->getName()}\"");
		$this->cameraMode = [$mode, $resolved->id, $a, $b];
		$this->applyCamera();
		return $this;
	}

	private function applyCamera(?Player $only = null) : void{
		[$mode, $actorId, $a, $b] = $this->cameraMode;
		if($actorId === null || !$this->running){
			return;
		}
		$entity = $this->entities[$actorId] ?? null;
		if($entity === null || $entity->isClosed()){
			return; //applied again when the actor appears
		}
		foreach($only !== null ? [$only] : $this->viewers as $viewer){
			$camera = $this->cameras->get($viewer);
			match($mode){
				"follow" => $camera->play(FollowModel::behind($entity)->distance($a)->height($b)),
				"pov" => $camera->play(PovModel::of($entity)),
				"orbit" => $camera->play(OrbitModel::around($entity)->radius($a)->speed($b)),
				default => null
			};
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Viewers

	public function addViewer(Player $player) : void{
		$id = spl_object_id($player);
		if(isset($this->viewers[$id]) && isset($this->viewerStates[$id])){
			return;
		}
		$this->viewers[$id] = $player;
		if($this->running){
			$this->prepareViewer($player);
			foreach($this->entities as $entity){
				$entity->allowViewer($player);
			}
			$this->blockResyncCountdown = 20;
			$this->applyCamera($player);
		}
	}

	public function removeViewer(Player $player) : void{
		$id = spl_object_id($player);
		if(!isset($this->viewers[$id])){
			return;
		}
		unset($this->viewers[$id]);
		foreach($this->entities as $entity){
			$entity->disallowViewer($player);
		}
		$this->restoreViewer($player);
		if($this->running && count($this->viewers) === 0){
			$this->stop(StopReason::STOPPED);
		}
	}

	private function prepareViewer(Player $player) : void{
		$this->viewerStates[spl_object_id($player)] = [$player->getGamemode(), $player->getLocation()];
		if($player->getWorld() !== $this->world || $player->getPosition()->distanceSquared($this->replay->getOrigin()) > 128 ** 2){
			$player->teleport(Location::fromObject($this->replay->getOrigin()->add(0, 2, 0), $this->world, $player->getLocation()->yaw, $player->getLocation()->pitch));
		}
		if($this->spectatorMode){
			$player->setGamemode(GameMode::SPECTATOR);
		}
	}

	private function restoreViewer(Player $player) : void{
		$id = spl_object_id($player);
		$state = $this->viewerStates[$id] ?? null;
		unset($this->viewerStates[$id]);
		if($state === null || !$player->isConnected()){
			return;
		}
		$this->cameras->get($player)->reset();
		$this->sendRealBlocks($player);
		[$gamemode, $location] = $state;
		if($player->getGamemode() !== $gamemode){
			$player->setGamemode($gamemode);
		}
		if($this->restorePosition && $location->isValid()){
			$player->teleport($location);
		}
		if($this->showHud){
			$player->sendActionBarMessage("");
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Control

	/**
	 * @internal use ReplayManager::play()
	 * @return bool false if a plugin cancelled the ReplayPlaybackStartEvent
	 */
	public function start() : bool{
		if($this->running){
			return true;
		}
		$event = new ReplayPlaybackStartEvent($this);
		$event->call();
		if($event->isCancelled()){
			return false;
		}
		$this->running = true;
		foreach($this->viewers as $viewer){
			$this->prepareViewer($viewer);
		}
		$this->rebuild(0);
		return true;
	}

	public function pause() : self{
		$this->paused = true;
		$this->updateHud(true);
		return $this;
	}

	public function resume() : self{
		$this->paused = false;
		return $this;
	}

	public function togglePause() : self{
		return $this->paused ? $this->resume() : $this->pause();
	}

	/** Jumps to a time in seconds. */
	public function seek(float $seconds) : self{
		return $this->seekTick((int) round($seconds * Replay::TICKS_PER_SECOND));
	}

	/** Jumps forwards (positive) or backwards (negative) by some seconds. */
	public function skip(float $seconds) : self{
		return $this->seek($this->getTime() + $seconds);
	}

	public function seekTick(int $tick) : self{
		if($this->running){
			$this->rebuild(max(0, min($tick, $this->replay->getDurationTicks())));
			$this->updateHud(true);
		}
		return $this;
	}

	/** Restarts from the beginning. */
	public function restart() : self{
		return $this->seekTick(0);
	}

	/**
	 * Ends playback, removes the ghosts, restores the blocks and the viewers.
	 */
	public function stop(StopReason $reason = StopReason::STOPPED) : void{
		if(!$this->running){
			return;
		}
		$this->running = false;
		foreach($this->entities as $entity){
			if(!$entity->isClosed()){
				$entity->close();
			}
		}
		$this->entities = [];
		foreach($this->viewers as $viewer){
			$this->restoreViewer($viewer);
		}
		$this->blockStates = [];
		foreach($this->endListeners as $listener){
			$listener($this, $reason);
		}
		(new ReplayPlaybackEndEvent($this, $reason))->call();
	}

	// ------------------------------------------------------------------------------------------------------------
	// Playback

	/**
	 * @internal called once per server tick by the ReplayManager
	 * @return bool false once finished
	 */
	public function tick() : bool{
		if(!$this->running){
			return false;
		}
		if(!$this->world->isLoaded()){
			$this->stop(StopReason::INVALID);
			return false;
		}
		foreach($this->viewers as $id => $viewer){
			if(!$viewer->isConnected()){
				unset($this->viewers[$id], $this->viewerStates[$id]);
			}
		}
		if(count($this->viewers) === 0){
			$this->stop(StopReason::DISCONNECTED);
			return false;
		}

		$this->tickCounter++;
		if($this->blockResyncCountdown > 0 && --$this->blockResyncCountdown === 0){
			$this->resyncBlocks();
		}
		if($this->tickCounter % 20 === 0){
			$this->respawnMissingEntities();
		}

		if(!$this->paused){
			$this->advance($this->position + $this->speed);
			if($this->position > $this->replay->getDurationTicks()){
				if($this->loop){
					$this->rebuild(0);
				}else{
					$this->stop(StopReason::FINISHED);
					return false;
				}
			}
		}
		if($this->tickCounter % 10 === 0){
			$this->updateHud();
		}
		return $this->running;
	}

	/**
	 * Applies every frame up to (not including) $target, live: animations, chat and markers are played.
	 */
	private function advance(float $target) : void{
		/** @phpstan-var array<int, bool> $moved actor id => teleport */
		$moved = [];
		$blockChanges = [];
		$count = count($this->frames);
		while($this->frameIndex < $count && $this->frames[$this->frameIndex]->tick < $target){
			$frame = $this->frames[$this->frameIndex++];
			$this->applyFrame($frame, $moved, $blockChanges, true);
		}
		$this->position = $target;

		foreach($moved as $actorId => $teleport){
			$move = $this->actorMoves[$actorId] ?? null;
			$entity = $this->entities[$actorId] ?? null;
			if($move === null){
				continue;
			}
			if($entity === null || $entity->isClosed()){
				$this->spawnActor($actorId);
				continue;
			}
			$entity->replayMove(new Vector3($move[0], $move[1], $move[2]), $move[3], $move[4], $teleport);
		}
		if(count($blockChanges) > 0){
			$this->sendBlocks($blockChanges);
		}
	}

	/**
	 * @phpstan-param array<int, bool> $moved
	 * @phpstan-param array<string, array{int, int, int, int}> $blockChanges
	 */
	private function applyFrame(ReplayFrame $frame, array &$moved, array &$blockChanges, bool $live) : void{
		foreach($frame->getDespawns() as $actorId){
			unset($this->actorMoves[$actorId], $this->actorStates[$actorId], $moved[$actorId]);
			if($live){
				$this->removeActor($actorId);
			}
		}
		$spawns = $frame->getSpawns();
		foreach($spawns as $actorId){
			$this->actorStates[$actorId] = [];
			if($live){
				$this->removeActor($actorId);
			}
		}
		foreach($frame->getMoves() as $actorId => $move){
			$previous = $this->actorMoves[$actorId] ?? null;
			$this->actorMoves[$actorId] = $move;
			if($previous !== null){
				$dx = $move[0] - $previous[0];
				$dy = $move[1] - $previous[1];
				$dz = $move[2] - $previous[2];
				$teleport = $dx * $dx + $dy * $dy + $dz * $dz > self::TELEPORT_DISTANCE_SQUARED;
				$moved[$actorId] = ($moved[$actorId] ?? false) || $teleport;
			}else{
				$moved[$actorId] = $moved[$actorId] ?? false;
			}
		}
		foreach($frame->getStates() as $actorId => $changes){
			foreach($changes as $key => $value){
				$this->actorStates[$actorId][$key] = $value;
			}
			if($live){
				$entity = $this->entities[$actorId] ?? null;
				if($entity !== null && !$entity->isClosed()){
					$entity->applyReplayState($changes, $this->replay);
				}
			}
		}
		if($live){
			foreach($spawns as $actorId){
				$this->spawnActor($actorId);
				unset($moved[$actorId]);
			}
		}
		foreach($frame->getBlocks() as [$x, $y, $z, $index]){
			$key = "$x:$y:$z";
			$this->blockStates[$key] = [$x, $y, $z, $index];
			$blockChanges[$key] = [$x, $y, $z, $index];
		}
		if($live){
			foreach($frame->getEvents() as $event){
				$this->playEvent($event);
			}
		}
	}

	/**
	 * @param mixed[] $event
	 * @phpstan-param array<string, mixed> $event
	 */
	private function playEvent(array $event) : void{
		$type = $event["type"] ?? null;
		$actorId = is_int($event["actor"] ?? null) ? $event["actor"] : null;
		switch($type){
			case ReplayFrame::EVENT_SWING:
			case ReplayFrame::EVENT_HURT:
			case ReplayFrame::EVENT_DEATH:
				if($actorId !== null){
					$entity = $this->entities[$actorId] ?? null;
					if($entity !== null && !$entity->isClosed()){
						$entity->playReplayEvent($type);
					}
				}
				break;
			case ReplayFrame::EVENT_RESPAWN:
				if($actorId !== null && isset($this->actorMoves[$actorId])){
					$this->removeActor($actorId);
					$this->spawnActor($actorId);
				}
				break;
			case ReplayFrame::EVENT_CHAT:
				if($this->showChat && $actorId !== null && is_string($event["message"] ?? null)){
					$name = $this->replay->getActor($actorId)->name ?? "?";
					foreach($this->viewers as $viewer){
						$viewer->sendMessage(TextFormat::DARK_GRAY . "[Replay] " . TextFormat::GRAY . "<$name> " . TextFormat::RESET . $event["message"]);
					}
				}
				break;
			case ReplayFrame::EVENT_MARKER:
				$label = is_string($event["label"] ?? null) ? $event["label"] : "";
				$data = $event["data"] ?? [];
				foreach($this->viewers as $viewer){
					$viewer->sendTip(TextFormat::YELLOW . "◆ " . $label);
				}
				foreach($this->markerListeners as $listener){
					$listener($this, $label, is_array($data) ? $data : []);
				}
				break;
		}
	}

	/**
	 * Rebuilds the whole scene at a tick (used for start, seek and loop).
	 */
	private function rebuild(int $tick) : void{
		$this->actorMoves = [];
		$this->actorStates = [];
		$blocks = [];
		foreach($this->replay->getInitialBlocks() as $key => $block){
			$blocks[$key] = $block;
		}
		$this->blockStates = $blocks;
		$moved = [];
		$blockChanges = [];
		$this->frameIndex = 0;
		$count = count($this->frames);
		while($this->frameIndex < $count && $this->frames[$this->frameIndex]->tick <= $tick){
			$this->applyFrame($this->frames[$this->frameIndex++], $moved, $blockChanges, false);
		}
		$this->position = $tick + 1;

		//recreate every ghost so no stale client state (death animation, metadata) survives the jump
		foreach($this->entities as $actorId => $_){
			$this->removeActor($actorId);
		}
		foreach($this->actorMoves as $actorId => $_){
			$this->spawnActor($actorId);
		}
		$this->sendBlocks($this->blockStates);
		$this->blockResyncCountdown = 20; //resend once the client has (re)loaded the chunks
	}

	private function spawnActor(int $actorId) : void{
		$actor = $this->replay->getActor($actorId);
		$move = $this->actorMoves[$actorId] ?? null;
		if($actor === null || $move === null || !$this->running){
			return;
		}
		$chunkX = ((int) floor($move[0])) >> 4;
		$chunkZ = ((int) floor($move[2])) >> 4;
		if(!$this->world->isChunkLoaded($chunkX, $chunkZ) && $this->world->loadChunk($chunkX, $chunkZ) === null){
			return; //ungenerated terrain; tried again later
		}
		$location = new Location($move[0], $move[1], $move[2], $this->world, $move[3], $move[4]);
		$entity = $actor->isHuman() ? new ReplayHuman($location, $actor) : new ReplayMob($location, $actor);
		$entity->applyReplayState($this->actorStates[$actorId] ?? [], $this->replay);
		$this->entities[$actorId] = $entity;
		foreach($this->viewers as $viewer){
			$entity->allowViewer($viewer);
		}
		if($this->cameraMode[1] === $actorId){
			$this->applyCamera();
		}
	}

	private function removeActor(int $actorId) : void{
		$entity = $this->entities[$actorId] ?? null;
		unset($this->entities[$actorId]);
		if($entity !== null && !$entity->isClosed()){
			$entity->close();
		}
	}

	private function respawnMissingEntities() : void{
		foreach($this->actorMoves as $actorId => $_){
			$entity = $this->entities[$actorId] ?? null;
			if($entity === null || $entity->isClosed()){
				$this->spawnActor($actorId);
			}
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Blocks

	/**
	 * @phpstan-param array<string, array{int, int, int, int}> $blocks
	 */
	private function sendBlocks(array $blocks) : void{
		if(count($blocks) === 0){
			return;
		}
		foreach($this->viewers as $viewer){
			if(!$viewer->isConnected() || $viewer->getWorld() !== $this->world){
				continue;
			}
			$session = $viewer->getNetworkSession();
			$translator = $session->getTypeConverter()->getBlockTranslator();
			foreach($blocks as [$x, $y, $z, $index]){
				$session->sendDataPacket(UpdateBlockPacket::create(
					new BlockPosition($x, $y, $z),
					$translator->internalIdToNetworkId($this->replay->getBlockStateId($index)),
					UpdateBlockPacket::FLAG_NETWORK,
					UpdateBlockPacket::DATA_LAYER_NORMAL
				));
			}
		}
	}

	/**
	 * Sends every replayed block again. Useful after a viewer reloaded chunks (teleport, respawn...).
	 */
	public function resyncBlocks() : void{
		$this->sendBlocks($this->blockStates);
	}

	private function sendRealBlocks(Player $player) : void{
		if(!$player->isConnected() || $player->getWorld() !== $this->world){
			return;
		}
		$positions = [];
		foreach($this->replay->getInitialBlocks() as [$x, $y, $z]){
			if($this->world->isChunkLoaded($x >> 4, $z >> 4)){
				$positions[] = new Vector3($x, $y, $z);
			}
		}
		foreach($this->world->createBlockUpdatePackets($positions) as $packet){
			$player->getNetworkSession()->sendDataPacket($packet);
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// HUD

	private function updateHud(bool $force = false) : void{
		if(!$this->showHud || (!$force && $this->tickCounter % 10 !== 0)){
			return;
		}
		$text = TextFormat::GRAY . "Replay " . TextFormat::WHITE . $this->replay->getName()
			. TextFormat::DARK_GRAY . " | " . TextFormat::WHITE . self::formatTime($this->getTime()) . TextFormat::GRAY . " / " . self::formatTime($this->getDuration())
			. TextFormat::DARK_GRAY . " | " . TextFormat::WHITE . round($this->speed, 2) . "x"
			. ($this->paused ? TextFormat::YELLOW . "  ❚❚ paused" : "");
		foreach($this->viewers as $viewer){
			$viewer->sendActionBarMessage($text);
		}
	}

	public static function formatTime(float $seconds) : string{
		$total = (int) floor($seconds);
		return sprintf("%d:%02d", intdiv($total, 60), $total % 60);
	}

	/**
	 * @return int[] ids of the actors currently visible
	 */
	public function getVisibleActors() : array{
		return array_keys($this->actorMoves);
	}
}
