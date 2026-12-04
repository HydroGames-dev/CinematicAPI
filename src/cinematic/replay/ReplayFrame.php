<?php

declare(strict_types=1);

namespace cinematic\replay;

use cinematic\util\Json;
use function array_values;
use function count;
use function is_array;

/**
 * Everything that changed during one tick of a replay. Only changes are stored, so most frames are small.
 *
 * JSON form (keys are omitted when empty):
 * ```json
 * {"t": 42, "move": {"1": [10.5, 64, -3.2, 90, 0]}, "state": {"1": {"sneaking": true}},
 *  "spawn": [2], "despawn": [3], "blocks": [[10, 64, -4, 5]], "events": [{"type": "swing", "actor": 1}]}
 * ```
 */
final class ReplayFrame{

	public const EVENT_SWING = "swing";
	public const EVENT_HURT = "hurt";
	public const EVENT_DEATH = "death";
	public const EVENT_RESPAWN = "respawn";
	public const EVENT_CHAT = "chat";
	public const EVENT_MARKER = "marker";

	/**
	 * @var float[][]
	 * @phpstan-var array<int, array{float, float, float, float, float}>
	 */
	private array $moves = [];

	/**
	 * @var mixed[][]
	 * @phpstan-var array<int, array<string, mixed>>
	 */
	private array $states = [];

	/** @phpstan-var array<int, true> */
	private array $spawns = [];

	/** @phpstan-var array<int, true> */
	private array $despawns = [];

	/**
	 * @var int[][]
	 * @phpstan-var array<string, array{int, int, int, int}>
	 */
	private array $blocks = [];

	/**
	 * @var mixed[][]
	 * @phpstan-var list<array<string, mixed>>
	 */
	private array $events = [];

	public function __construct(public readonly int $tick){}

	public function isEmpty() : bool{
		return count($this->moves) === 0 && count($this->states) === 0 && count($this->spawns) === 0
			&& count($this->despawns) === 0 && count($this->blocks) === 0 && count($this->events) === 0;
	}

	public function setMove(int $actor, float $x, float $y, float $z, float $yaw, float $pitch) : void{
		$this->moves[$actor] = [$x, $y, $z, $yaw, $pitch];
	}

	/**
	 * @return float[][] actor id => [x, y, z, yaw, pitch]
	 * @phpstan-return array<int, array{float, float, float, float, float}>
	 */
	public function getMoves() : array{ return $this->moves; }

	/**
	 * @param mixed[] $changes
	 * @phpstan-param array<string, mixed> $changes
	 */
	public function mergeState(int $actor, array $changes) : void{
		foreach($changes as $key => $value){
			$this->states[$actor][$key] = $value;
		}
	}

	/**
	 * @return mixed[][] actor id => changed state properties
	 * @phpstan-return array<int, array<string, mixed>>
	 */
	public function getStates() : array{ return $this->states; }

	public function addSpawn(int $actor) : void{
		unset($this->despawns[$actor]);
		$this->spawns[$actor] = true;
	}

	/** @return int[] */
	public function getSpawns() : array{
		$list = [];
		foreach($this->spawns as $actor => $_){
			$list[] = $actor;
		}
		return $list;
	}

	public function addDespawn(int $actor) : void{
		$this->despawns[$actor] = true;
	}

	/** @return int[] */
	public function getDespawns() : array{
		$list = [];
		foreach($this->despawns as $actor => $_){
			$list[] = $actor;
		}
		return $list;
	}

	public function setBlock(int $x, int $y, int $z, int $paletteIndex) : void{
		$this->blocks["$x:$y:$z"] = [$x, $y, $z, $paletteIndex];
	}

	/**
	 * @return int[][] list of [x, y, z, block palette index]
	 * @phpstan-return list<array{int, int, int, int}>
	 */
	public function getBlocks() : array{ return array_values($this->blocks); }

	/**
	 * @param mixed[] $event must contain "type"
	 * @phpstan-param array<string, mixed> $event
	 */
	public function addEvent(array $event) : void{
		$this->events[] = $event;
	}

	/**
	 * @return mixed[][]
	 * @phpstan-return list<array<string, mixed>>
	 */
	public function getEvents() : array{ return $this->events; }

	/**
	 * @return mixed[]
	 */
	public function toArray() : array{
		$data = ["t" => $this->tick];
		if(count($this->moves) > 0){
			$data["move"] = $this->moves;
		}
		if(count($this->states) > 0){
			$data["state"] = $this->states;
		}
		if(count($this->spawns) > 0){
			$data["spawn"] = $this->getSpawns();
		}
		if(count($this->despawns) > 0){
			$data["despawn"] = $this->getDespawns();
		}
		if(count($this->blocks) > 0){
			$data["blocks"] = $this->getBlocks();
		}
		if(count($this->events) > 0){
			$data["events"] = $this->events;
		}
		return $data;
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		$frame = new self(Json::int($data["t"] ?? null, "frame.t"));
		foreach(Json::array($data["move"] ?? [], "frame.move") as $actor => $move){
			if(!is_array($move) || count($move) < 5){
				throw new \InvalidArgumentException("frame.move.$actor must be [x, y, z, yaw, pitch]");
			}
			$frame->setMove((int) $actor, Json::float($move[0], "x"), Json::float($move[1], "y"), Json::float($move[2], "z"), Json::float($move[3], "yaw"), Json::float($move[4], "pitch"));
		}
		foreach(Json::array($data["state"] ?? [], "frame.state") as $actor => $state){
			$changes = [];
			foreach(Json::array($state, "frame.state.$actor") as $key => $value){
				$changes[(string) $key] = $value;
			}
			$frame->mergeState((int) $actor, $changes);
		}
		foreach(Json::array($data["spawn"] ?? [], "frame.spawn") as $actor){
			$frame->addSpawn(Json::int($actor, "frame.spawn"));
		}
		foreach(Json::array($data["despawn"] ?? [], "frame.despawn") as $actor){
			$frame->addDespawn(Json::int($actor, "frame.despawn"));
		}
		foreach(Json::array($data["blocks"] ?? [], "frame.blocks") as $block){
			$block = Json::array($block, "frame.blocks[]");
			if(count($block) < 4){
				throw new \InvalidArgumentException("frame.blocks entries must be [x, y, z, palette index]");
			}
			$frame->setBlock(Json::int($block[0], "x"), Json::int($block[1], "y"), Json::int($block[2], "z"), Json::int($block[3], "palette index"));
		}
		foreach(Json::array($data["events"] ?? [], "frame.events") as $event){
			$event = Json::array($event, "frame.events[]");
			$clean = [];
			foreach($event as $key => $value){
				$clean[(string) $key] = $value;
			}
			Json::string($clean["type"] ?? null, "frame.events[].type");
			$frame->addEvent($clean);
		}
		return $frame;
	}
}
