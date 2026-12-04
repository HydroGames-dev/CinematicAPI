<?php

declare(strict_types=1);

namespace cinematic\replay;

use cinematic\event\ReplayRecordStartEvent;
use cinematic\event\ReplayRecordStopEvent;
use cinematic\replay\entity\ReplayEntity;
use pocketmine\entity\Entity;
use pocketmine\entity\Human;
use pocketmine\entity\Living;
use pocketmine\entity\projectile\Projectile;
use pocketmine\item\Item;
use pocketmine\math\AxisAlignedBB;
use pocketmine\math\Vector3;
use pocketmine\player\GameMode;
use pocketmine\player\Player;
use pocketmine\world\World;
use function count;
use function round;
use function spl_object_id;
use function str_replace;
use function time;
use function ucwords;

/**
 * Records what happens in a world (or part of it) into a {@see Replay}.
 *
 * ```php
 * $recorder = Cinematic::record("bedwars-final", $arenaWorld)
 *     ->around($arenaCenter, 80)        // only this area (default: the whole world)
 *     ->maxDuration(15 * 60)            // stop automatically after 15 minutes
 *     ->start();
 *
 * $recorder->mark("Bed destroyed", ["team" => "red"]);  // shows up on the replay timeline
 *
 * $replay = $recorder->stop();          // saved to plugin_data/CinematicAPI/replays/bedwars-final.replay
 * ```
 *
 * What is recorded: positions and rotations, sneaking/sprinting/swimming/gliding, burning, invisibility, name tags,
 * scale, held items and armour, arm swings, hurt and death animations, chat, and block changes (placing, breaking,
 * explosions, fire, growth, liquids...).
 */
final class ReplayRecorder{

	private ?Replay $replay = null;
	private bool $recording = false;
	private bool $finished = false;
	private bool $paused = false;
	private int $tick = 0;

	private ?AxisAlignedBB $area = null;
	private ?Vector3 $origin = null;

	/**
	 * @var Player[]
	 * @phpstan-var array<int, Player>
	 */
	private array $players = [];

	private bool $recordEntities = true;
	private bool $recordBlocks = true;
	private bool $recordChat = true;
	private bool $recordSpectators = false;
	private ?int $maxTicks = null;
	private string $author = "";
	private string $description = "";

	/** @phpstan-var (\Closure(Entity) : bool)|null */
	private ?\Closure $filter = null;

	/** @phpstan-var array<string, int> entity key => actor id */
	private array $actorIds = [];
	/** @phpstan-var array<int, int> entity runtime id => actor id (for event lookups) */
	private array $entityActors = [];
	private int $nextActorId = 1;
	/** @phpstan-var array<int, true> actors visible in the last tick */
	private array $present = [];
	/** @phpstan-var array<int, array{float, float, float, float, float}> */
	private array $lastMove = [];
	/** @phpstan-var array<int, array<string, mixed>> */
	private array $lastState = [];

	/** @phpstan-var array<string, array{int, int, int}> */
	private array $dirtyBlocks = [];
	/** @phpstan-var array<string, int> "x:y:z" => palette index */
	private array $blockStates = [];
	/** @phpstan-var array<int, int> block state id => palette index */
	private array $blockIndexCache = [];
	/** @phpstan-var array<int, int> item state id => palette index (items without NBT only) */
	private array $itemIndexCache = [];

	/**
	 * @var \Closure[]
	 * @phpstan-var list<\Closure(Replay) : void>
	 */
	private array $stopListeners = [];

	/**
	 * @phpstan-param (\Closure(ReplayRecorder, Replay|null) : void)|null $onClose called when the recording ends (null replay = discarded)
	 */
	public function __construct(
		private string $name,
		private World $world,
		private ?\Closure $onClose = null
	){}

	public function getName() : string{ return $this->name; }

	public function getWorld() : World{ return $this->world; }

	public function isRecording() : bool{ return $this->recording; }

	public function isPaused() : bool{ return $this->paused; }

	/** Ticks recorded so far. */
	public function getTick() : int{ return $this->tick; }

	/** Seconds recorded so far. */
	public function getElapsed() : float{ return $this->tick / Replay::TICKS_PER_SECOND; }

	/** The replay being recorded (null before start). */
	public function getReplay() : ?Replay{ return $this->replay; }

	// ------------------------------------------------------------------------------------------------------------
	// Configuration (before start)

	private function checkNotStarted() : void{
		if($this->recording || $this->finished){
			throw new \LogicException("Recording options must be set before start()");
		}
	}

	/** Only records inside this box. null = the whole world. */
	public function area(?AxisAlignedBB $area) : self{
		$this->checkNotStarted();
		$this->area = $area;
		return $this;
	}

	/** Only records inside a cube around a point. */
	public function around(Vector3 $center, float $radius) : self{
		return $this->area(new AxisAlignedBB(
			$center->x - $radius, $center->y - $radius, $center->z - $radius,
			$center->x + $radius, $center->y + $radius, $center->z + $radius
		))->origin($center);
	}

	/** Where viewers start when watching (default: area centre, first recorded player or world spawn). */
	public function origin(?Vector3 $origin) : self{
		$this->checkNotStarted();
		$this->origin = $origin?->asVector3();
		return $this;
	}

	/** Only records these players (other players are ignored). By default every player in the area is recorded. */
	public function players(Player ...$players) : self{
		$this->checkNotStarted();
		foreach($players as $player){
			$this->players[spl_object_id($player)] = $player;
		}
		return $this;
	}

	/** Whether mobs and projectiles are recorded (default true). */
	public function entities(bool $record = true) : self{
		$this->checkNotStarted();
		$this->recordEntities = $record;
		return $this;
	}

	/** Whether block changes are recorded (default true). */
	public function blocks(bool $record = true) : self{
		$this->checkNotStarted();
		$this->recordBlocks = $record;
		return $this;
	}

	/** Whether chat messages of recorded players are recorded (default true). */
	public function chat(bool $record = true) : self{
		$this->checkNotStarted();
		$this->recordChat = $record;
		return $this;
	}

	/** Whether players in spectator mode are recorded (default false, so a camera operator stays invisible). */
	public function spectators(bool $record = true) : self{
		$this->checkNotStarted();
		$this->recordSpectators = $record;
		return $this;
	}

	/** Stops automatically after this many seconds. null = no limit. */
	public function maxDuration(?float $seconds) : self{
		$this->maxTicks = $seconds === null ? null : (int) round($seconds * Replay::TICKS_PER_SECOND);
		return $this;
	}

	/**
	 * Extra condition an entity must meet to be recorded.
	 *
	 * @phpstan-param (\Closure(Entity) : bool)|null $filter
	 */
	public function filter(?\Closure $filter) : self{
		$this->checkNotStarted();
		$this->filter = $filter;
		return $this;
	}

	public function author(string $author) : self{
		$this->author = $author;
		$this->replay?->setAuthor($author);
		return $this;
	}

	public function description(string $description) : self{
		$this->description = $description;
		$this->replay?->describe($description);
		return $this;
	}

	/**
	 * @phpstan-param \Closure(Replay) : void $listener
	 */
	public function onStop(\Closure $listener) : self{
		$this->stopListeners[] = $listener;
		return $this;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Control

	/**
	 * Starts recording. Returns $this so it can be chained.
	 *
	 * @throws \LogicException if already started, or a plugin cancelled the ReplayRecordStartEvent
	 */
	public function start() : self{
		if($this->recording || $this->finished){
			throw new \LogicException("Recording \"$this->name\" was already started");
		}
		if(!$this->world->isLoaded()){
			throw new \LogicException("Cannot record an unloaded world");
		}
		$event = new ReplayRecordStartEvent($this);
		$event->call();
		if($event->isCancelled()){
			$this->finished = true;
			if($this->onClose !== null){
				($this->onClose)($this, null);
			}
			throw new \LogicException("Recording \"$this->name\" was cancelled by a plugin");
		}
		$this->replay = new Replay($this->name, $this->world->getFolderName(), $this->resolveOrigin(), time(), $this->author, $this->description);
		$this->recording = true;
		return $this;
	}

	private function resolveOrigin() : Vector3{
		if($this->origin !== null){
			return $this->origin;
		}
		if($this->area !== null){
			return new Vector3(
				($this->area->minX + $this->area->maxX) / 2,
				($this->area->minY + $this->area->maxY) / 2,
				($this->area->minZ + $this->area->maxZ) / 2
			);
		}
		foreach($this->players as $player){
			if($player->isOnline() && $player->getWorld() === $this->world){
				return $player->getPosition()->asVector3();
			}
		}
		foreach($this->world->getPlayers() as $player){
			return $player->getPosition()->asVector3();
		}
		return $this->world->getSpawnLocation()->asVector3();
	}

	public function pause() : self{
		$this->paused = true;
		return $this;
	}

	public function resume() : self{
		$this->paused = false;
		return $this;
	}

	/**
	 * Adds a named marker at the current moment, shown on the replay timeline (in game and on the website).
	 *
	 * @param mixed[] $data any JSON-serializable data
	 */
	public function mark(string $label, array $data = []) : self{
		if($this->recording && $this->replay !== null){
			$event = ["type" => ReplayFrame::EVENT_MARKER, "label" => $label];
			if($data !== []){
				$event["data"] = $data;
			}
			$this->replay->frame($this->tick)->addEvent($event);
		}
		return $this;
	}

	/**
	 * Ends the recording and returns the replay. The replay manager saves it (unless auto-save is disabled).
	 */
	public function stop() : Replay{
		$replay = $this->replay ?? throw new \LogicException("Recording \"$this->name\" was never started");
		if(!$this->recording){
			return $replay;
		}
		$this->recording = false;
		$this->finished = true;
		//everything still visible disappears at the end
		$frame = $replay->frame($this->tick);
		foreach($this->present as $actorId => $_){
			$frame->addDespawn($actorId);
		}
		$this->present = [];
		$replay->setDurationTicks($this->tick);
		$replay->compact();

		(new ReplayRecordStopEvent($replay))->call();
		foreach($this->stopListeners as $listener){
			$listener($replay);
		}
		if($this->onClose !== null){
			($this->onClose)($this, $replay);
		}
		return $replay;
	}

	/**
	 * Ends the recording without keeping anything.
	 */
	public function discard() : void{
		$wasActive = $this->recording || !$this->finished;
		$this->recording = false;
		$this->finished = true;
		if($wasActive && $this->onClose !== null){
			($this->onClose)($this, null);
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Selection

	public function covers(Vector3 $position) : bool{
		return $this->area === null || $this->area->isVectorInside($position);
	}

	/**
	 * Whether this entity is recorded (right world, inside the area, matches the filters).
	 */
	public function isRecorded(Entity $entity) : bool{
		if($entity->isClosed() || $entity instanceof ReplayEntity || $entity->getWorld() !== $this->world){
			return false;
		}
		if($entity instanceof Player){
			if(!$entity->isOnline() || (!$this->recordSpectators && $entity->getGamemode() === GameMode::SPECTATOR)){
				return false;
			}
			if(count($this->players) > 0 && !isset($this->players[spl_object_id($entity)])){
				return false;
			}
		}elseif(!$this->recordEntities || !($entity instanceof Living || $entity instanceof Projectile)){
			return false;
		}
		if(!$this->covers($entity->getPosition())){
			return false;
		}
		return $this->filter === null || ($this->filter)($entity);
	}

	/**
	 * @return Entity[]
	 */
	private function collectEntities() : array{
		if(!$this->recordEntities && count($this->players) > 0){
			$candidates = $this->players;
		}elseif(!$this->recordEntities){
			$candidates = $this->world->getPlayers();
		}else{
			$candidates = $this->world->getEntities();
		}
		$entities = [];
		foreach($candidates as $entity){
			if($this->isRecorded($entity)){
				$entities[] = $entity;
			}
		}
		return $entities;
	}

	private function actorFor(Entity $entity) : int{
		$key = $entity instanceof Player ? "p:" . $entity->getUniqueId()->toString() : "e:" . $entity->getId();
		$id = $this->actorIds[$key] ?? null;
		if($id === null){
			$id = $this->nextActorId++;
			$this->actorIds[$key] = $id;
			$this->replay?->addActor($this->createActor($id, $entity));
		}
		$this->entityActors[$entity->getId()] = $id;
		return $id;
	}

	private function createActor(int $id, Entity $entity) : ReplayActor{
		$size = $entity->getSize();
		if($entity instanceof Player){
			return new ReplayActor($id, ReplayActor::KIND_PLAYER, "minecraft:player", $entity->getName(), $size->getWidth(), $size->getHeight(), ReplayActor::encodeSkin($entity->getSkin()));
		}
		if($entity instanceof Human){
			$name = $entity->getNameTag() !== "" ? $entity->getNameTag() : "NPC";
			return new ReplayActor($id, ReplayActor::KIND_HUMAN, "minecraft:player", $name, $size->getWidth(), $size->getHeight(), ReplayActor::encodeSkin($entity->getSkin()));
		}
		$type = $entity::getNetworkTypeId();
		$name = $entity->getNameTag() !== "" ? $entity->getNameTag() : ucwords(str_replace(["minecraft:", "_"], ["", " "], $type));
		return new ReplayActor($id, ReplayActor::KIND_ENTITY, $type, $name, $size->getWidth(), $size->getHeight());
	}

	/**
	 * @return mixed[]
	 * @phpstan-return array<string, mixed>
	 */
	private function captureState(Entity $entity, Replay $replay) : array{
		$state = [
			"name_tag" => $entity->getNameTag(),
			"invisible" => $entity->isInvisible(),
			"on_fire" => $entity->isOnFire(),
			"scale" => round($entity->getScale(), 3),
		];
		if($entity instanceof Living){
			$state["sneaking"] = $entity->isSneaking();
			$state["sprinting"] = $entity->isSprinting();
			$state["swimming"] = $entity->isSwimming();
			$state["gliding"] = $entity->isGliding();
			$armor = $entity->getArmorInventory();
			$state["armor"] = [
				$this->itemIndex($armor->getHelmet(), $replay),
				$this->itemIndex($armor->getChestplate(), $replay),
				$this->itemIndex($armor->getLeggings(), $replay),
				$this->itemIndex($armor->getBoots(), $replay),
			];
		}
		if($entity instanceof Human){
			$state["hand"] = $this->itemIndex($entity->getInventory()->getItemInHand(), $replay);
			$state["offhand"] = $this->itemIndex($entity->getOffHandInventory()->getItem(0), $replay);
		}
		return $state;
	}

	private function itemIndex(Item $item, Replay $replay) : int{
		if($item->isNull()){
			return -1;
		}
		if(!$item->hasNamedTag()){
			return $this->itemIndexCache[$item->getStateId()] ??= $replay->itemIndex(ReplaySerializer::encodeItem($item));
		}
		return $replay->itemIndex(ReplaySerializer::encodeItem($item));
	}

	private function blockIndex(int $x, int $y, int $z, Replay $replay) : int{
		$block = $this->world->getBlockAt($x, $y, $z);
		$stateId = $block->getStateId();
		if(!isset($this->blockIndexCache[$stateId])){
			$encoded = ReplaySerializer::encodeBlock($block);
			$this->blockIndexCache[$stateId] = $replay->blockIndex($encoded["name"], $encoded["nbt"]);
		}
		return $this->blockIndexCache[$stateId];
	}

	// ------------------------------------------------------------------------------------------------------------
	// Hooks (called by the plugin's listener)

	/**
	 * @internal Call before a block changes, so its original state is known.
	 */
	public function notifyBlockChange(Vector3 $position) : void{
		$replay = $this->replay;
		if(!$this->recording || $this->paused || !$this->recordBlocks || $replay === null || !$this->covers($position)){
			return;
		}
		$x = $position->getFloorX();
		$y = $position->getFloorY();
		$z = $position->getFloorZ();
		$key = "$x:$y:$z";
		if(!isset($this->blockStates[$key]) && $this->world->isInLoadedTerrain($position)){
			$index = $this->blockIndex($x, $y, $z, $replay);
			$replay->setInitialBlock($x, $y, $z, $index);
			$this->blockStates[$key] = $index;
		}
		$this->dirtyBlocks[$key] = [$x, $y, $z];
	}

	/**
	 * @internal Records an animation/event of a recorded entity.
	 *
	 * @param mixed[] $extra
	 * @phpstan-param array<string, mixed> $extra
	 */
	public function notifyEntityEvent(Entity $entity, string $type, array $extra = []) : void{
		if(!$this->recording || $this->paused || $this->replay === null){
			return;
		}
		$actorId = $this->entityActors[$entity->getId()] ?? null;
		if($actorId === null || !isset($this->present[$actorId])){
			return;
		}
		$this->replay->frame($this->tick)->addEvent(["type" => $type, "actor" => $actorId] + $extra);
	}

	/** @internal */
	public function notifyChat(Player $player, string $message) : void{
		if($this->recordChat){
			$this->notifyEntityEvent($player, ReplayFrame::EVENT_CHAT, ["message" => $message]);
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Ticking

	/**
	 * @internal called once per server tick
	 * @return bool false once the recording has ended
	 */
	public function tick() : bool{
		$replay = $this->replay;
		if(!$this->recording || $replay === null){
			return false;
		}
		if(!$this->world->isLoaded()){
			$this->stop();
			return false;
		}
		if($this->paused){
			return true;
		}

		$frame = $replay->frame($this->tick);
		$seen = [];
		foreach($this->collectEntities() as $entity){
			$actorId = $this->actorFor($entity);
			$seen[$actorId] = true;
			$location = $entity->getLocation();
			$move = [round($location->x, 3), round($location->y, 3), round($location->z, 3), round($location->yaw, 1), round($location->pitch, 1)];
			$state = $this->captureState($entity, $replay);

			if(!isset($this->present[$actorId])){
				$this->present[$actorId] = true;
				$frame->addSpawn($actorId);
				$frame->setMove($actorId, ...$move);
				$frame->mergeState($actorId, $state);
				$this->lastMove[$actorId] = $move;
				$this->lastState[$actorId] = $state;
				continue;
			}

			if($move !== $this->lastMove[$actorId]){
				$frame->setMove($actorId, ...$move);
				$this->lastMove[$actorId] = $move;
			}
			$changes = [];
			$last = $this->lastState[$actorId] ?? [];
			foreach($state as $key => $value){
				if(($last[$key] ?? null) !== $value){
					$changes[$key] = $value;
				}
			}
			if(count($changes) > 0){
				$frame->mergeState($actorId, $changes);
				$this->lastState[$actorId] = $state;
			}
		}
		foreach($this->present as $actorId => $_){
			if(!isset($seen[$actorId])){
				$frame->addDespawn($actorId);
				unset($this->present[$actorId], $this->lastMove[$actorId], $this->lastState[$actorId]);
			}
		}

		foreach($this->dirtyBlocks as $key => [$x, $y, $z]){
			if(!$this->world->isChunkLoaded($x >> 4, $z >> 4)){
				continue;
			}
			$index = $this->blockIndex($x, $y, $z, $replay);
			if(($this->blockStates[$key] ?? null) !== $index){
				$frame->setBlock($x, $y, $z, $index);
				$this->blockStates[$key] = $index;
			}
		}
		$this->dirtyBlocks = [];

		$this->tick++;
		$replay->setDurationTicks($this->tick);
		if($this->maxTicks !== null && $this->tick >= $this->maxTicks){
			$this->stop();
			return false;
		}
		return true;
	}
}
