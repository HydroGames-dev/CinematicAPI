<?php

declare(strict_types=1);

namespace cinematic\replay;

use cinematic\camera\Ease;
use cinematic\path\CameraPath;
use cinematic\path\Interpolation;
use cinematic\util\Json;
use pocketmine\item\Item;
use pocketmine\math\Vector3;
use function array_keys;
use function array_values;
use function count;
use function gzdecode;
use function gzencode;
use function is_int;
use function is_numeric;
use function json_decode;
use function json_encode;
use function ksort;
use function max;
use function round;
use function strtolower;
use const JSON_THROW_ON_ERROR;
use const JSON_UNESCAPED_SLASHES;

/**
 * A recorded replay: who was there, where they moved, what they did and which blocks changed.
 *
 * Create one with {@see ReplayRecorder}, play it with {@see ReplayPlayer}. Saved replays are gzip-compressed JSON
 * (`plugin_data/CinematicAPI/replays/<name>.replay`) and can be opened in the website's Replay Viewer.
 */
final class Replay{

	public const FORMAT_VERSION = 1;
	public const TICKS_PER_SECOND = 20;

	/**
	 * @var ReplayActor[]
	 * @phpstan-var array<int, ReplayActor>
	 */
	private array $actors = [];

	/**
	 * @var ReplayFrame[]
	 * @phpstan-var array<int, ReplayFrame>
	 */
	private array $frames = [];

	private bool $framesSorted = true;

	/**
	 * @var string[][]
	 * @phpstan-var list<array{name: string, nbt: string}>
	 */
	private array $blockPalette = [];

	/** @phpstan-var array<string, int> */
	private array $blockPaletteLookup = [];

	/** @phpstan-var array<int, int> palette index => internal state id */
	private array $blockStateCache = [];

	/** @phpstan-var list<string> */
	private array $itemPalette = [];

	/** @phpstan-var array<string, int> */
	private array $itemPaletteLookup = [];

	/** @phpstan-var array<int, Item> */
	private array $itemCache = [];

	/** @phpstan-var array<string, array{int, int, int, int}> */
	private array $initialBlocks = [];

	private int $durationTicks = 0;

	public function __construct(
		private string $name,
		private string $world,
		private Vector3 $origin,
		private int $recordedAt = 0,
		private string $author = "",
		private string $description = ""
	){}

	// ------------------------------------------------------------------------------------------------------------
	// Metadata

	public function getName() : string{ return $this->name; }

	public function rename(string $name) : self{
		$this->name = $name;
		return $this;
	}

	/** Folder name of the world the replay was recorded in. */
	public function getWorld() : string{ return $this->world; }

	/** Where viewers are placed when the replay starts (recording area centre or first actor). */
	public function getOrigin() : Vector3{ return $this->origin; }

	/** Unix timestamp of the recording start. */
	public function getRecordedAt() : int{ return $this->recordedAt; }

	public function getAuthor() : string{ return $this->author; }

	public function setAuthor(string $author) : self{
		$this->author = $author;
		return $this;
	}

	public function getDescription() : string{ return $this->description; }

	public function describe(string $description) : self{
		$this->description = $description;
		return $this;
	}

	public function getDurationTicks() : int{ return $this->durationTicks; }

	/** Length in seconds. */
	public function getDuration() : float{
		return $this->durationTicks / self::TICKS_PER_SECOND;
	}

	/** @internal */
	public function setDurationTicks(int $ticks) : void{
		$this->durationTicks = max(0, $ticks);
	}

	// ------------------------------------------------------------------------------------------------------------
	// Actors

	/** @internal */
	public function addActor(ReplayActor $actor) : void{
		$this->actors[$actor->id] = $actor;
	}

	public function getActor(int $id) : ?ReplayActor{
		return $this->actors[$id] ?? null;
	}

	/**
	 * @return ReplayActor[]
	 * @phpstan-return array<int, ReplayActor>
	 */
	public function getActors() : array{
		return $this->actors;
	}

	/**
	 * Finds an actor by id or (case-insensitive) name. Players are preferred over other entities with the same name.
	 */
	public function findActor(int|string $idOrName) : ?ReplayActor{
		if(is_int($idOrName)){
			return $this->actors[$idOrName] ?? null;
		}
		$name = strtolower($idOrName);
		$found = null;
		foreach($this->actors as $actor){
			if(strtolower($actor->name) === $name){
				if($actor->kind === ReplayActor::KIND_PLAYER){
					return $actor;
				}
				$found ??= $actor;
			}
		}
		if($found === null && is_numeric($idOrName)){
			return $this->actors[(int) $idOrName] ?? null;
		}
		return $found;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Frames

	/**
	 * @internal returns the frame of a tick, creating it if needed
	 */
	public function frame(int $tick) : ReplayFrame{
		if(!isset($this->frames[$tick])){
			$this->frames[$tick] = new ReplayFrame($tick);
			$this->framesSorted = false;
		}
		return $this->frames[$tick];
	}

	public function getFrame(int $tick) : ?ReplayFrame{
		return $this->frames[$tick] ?? null;
	}

	/**
	 * @return ReplayFrame[] tick => frame, in order
	 * @phpstan-return array<int, ReplayFrame>
	 */
	public function getFrames() : array{
		if(!$this->framesSorted){
			ksort($this->frames);
			$this->framesSorted = true;
		}
		return $this->frames;
	}

	/** @internal drops frames that ended up empty */
	public function compact() : void{
		foreach($this->frames as $tick => $frame){
			if($frame->isEmpty()){
				unset($this->frames[$tick]);
			}
		}
	}

	/**
	 * Markers added with {@see ReplayRecorder::mark()}.
	 *
	 * @return mixed[][] list of ["tick" => int, "label" => string, "data" => array]
	 * @phpstan-return list<array{tick: int, label: string, data: array<mixed>}>
	 */
	public function getMarkers() : array{
		$markers = [];
		foreach($this->getFrames() as $tick => $frame){
			foreach($frame->getEvents() as $event){
				if(($event["type"] ?? null) === ReplayFrame::EVENT_MARKER){
					$markers[] = [
						"tick" => $tick,
						"label" => Json::string($event["label"] ?? "", "label"),
						"data" => Json::array($event["data"] ?? [], "data")
					];
				}
			}
		}
		return $markers;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Palettes

	/** @internal */
	public function blockIndex(string $name, string $nbt) : int{
		$index = $this->blockPaletteLookup[$nbt] ?? null;
		if($index === null){
			$index = count($this->blockPalette);
			$this->blockPalette[] = ["name" => $name, "nbt" => $nbt];
			$this->blockPaletteLookup[$nbt] = $index;
		}
		return $index;
	}

	/** Internal block state id of a palette entry (decoded and upgraded once, then cached). */
	public function getBlockStateId(int $paletteIndex) : int{
		if(!isset($this->blockStateCache[$paletteIndex])){
			$entry = $this->blockPalette[$paletteIndex] ?? null;
			$this->blockStateCache[$paletteIndex] = ReplaySerializer::decodeBlock($entry["nbt"] ?? "");
		}
		return $this->blockStateCache[$paletteIndex];
	}

	public function getBlockName(int $paletteIndex) : string{
		return $this->blockPalette[$paletteIndex]["name"] ?? "minecraft:air";
	}

	/** @internal */
	public function itemIndex(string $nbt) : int{
		if($nbt === ""){
			return -1;
		}
		$index = $this->itemPaletteLookup[$nbt] ?? null;
		if($index === null){
			$index = count($this->itemPalette);
			$this->itemPalette[] = $nbt;
			$this->itemPaletteLookup[$nbt] = $index;
		}
		return $index;
	}

	/** Item of a palette entry; -1 is air. */
	public function getItem(int $paletteIndex) : Item{
		if(!isset($this->itemCache[$paletteIndex])){
			$this->itemCache[$paletteIndex] = ReplaySerializer::decodeItem($this->itemPalette[$paletteIndex] ?? "");
		}
		return clone $this->itemCache[$paletteIndex];
	}

	/** @internal remembers the state of a block before its first recorded change */
	public function setInitialBlock(int $x, int $y, int $z, int $paletteIndex) : void{
		$this->initialBlocks["$x:$y:$z"] ??= [$x, $y, $z, $paletteIndex];
	}

	public function hasInitialBlock(int $x, int $y, int $z) : bool{
		return isset($this->initialBlocks["$x:$y:$z"]);
	}

	/**
	 * Every block position that changes during the replay, with its state at the start.
	 *
	 * @return int[][] "x:y:z" => [x, y, z, palette index]
	 * @phpstan-return array<string, array{int, int, int, int}>
	 */
	public function getInitialBlocks() : array{
		return $this->initialBlocks;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Tools

	/**
	 * Turns an actor's movement into a camera path, e.g. to fly the camera along a parkour run or race line.
	 *
	 * @param float $everySeconds keyframe spacing; smaller = more accurate, larger = smoother
	 * @param float $eyeHeight    height of the camera above the actor's feet (null = actor eye level)
	 */
	public function toCameraPath(int|string $actor, ?string $pathName = null, float $everySeconds = 0.5, ?float $eyeHeight = null) : CameraPath{
		$resolved = $this->findActor($actor) ?? throw new \InvalidArgumentException("No actor \"$actor\" in replay \"$this->name\"");
		$eyeHeight ??= $resolved->isHuman() ? 1.62 : $resolved->height * 0.85;
		$step = max(1, (int) round($everySeconds * self::TICKS_PER_SECOND));

		$path = CameraPath::create($pathName ?? $this->name . "_" . $resolved->name)
			->interpolation(Interpolation::CATMULL_ROM)
			->world($this->world)
			->description("Generated from replay \"$this->name\" (actor {$resolved->name})");

		$lastTick = null;
		$last = null;
		foreach($this->getFrames() as $tick => $frame){
			$move = $frame->getMoves()[$resolved->id] ?? null;
			if($move === null){
				continue;
			}
			$last = [$tick, $move];
			if($lastTick !== null && $tick - $lastTick < $step){
				continue;
			}
			$duration = $lastTick === null ? 0.0 : ($tick - $lastTick) / self::TICKS_PER_SECOND;
			$path->point(new Vector3($move[0], $move[1] + $eyeHeight, $move[2]), $move[3], $move[4], $duration, Ease::LINEAR);
			$lastTick = $tick;
		}
		if($last !== null && $lastTick !== null && $last[0] !== $lastTick){
			[$tick, $move] = $last;
			$path->point(new Vector3($move[0], $move[1] + $eyeHeight, $move[2]), $move[3], $move[4], ($tick - $lastTick) / self::TICKS_PER_SECOND, Ease::LINEAR);
		}
		return $path;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Serialization

	/**
	 * @return mixed[]
	 */
	public function toArray() : array{
		$actors = [];
		foreach($this->actors as $actor){
			$actors[] = $actor->toArray();
		}
		$frames = [];
		foreach($this->getFrames() as $frame){
			if(!$frame->isEmpty()){
				$frames[] = $frame->toArray();
			}
		}
		return [
			"format" => self::FORMAT_VERSION,
			"generator" => "CinematicAPI",
			"name" => $this->name,
			"world" => $this->world,
			"origin" => Json::fromVector3($this->origin, 2),
			"recordedAt" => $this->recordedAt,
			"author" => $this->author,
			"description" => $this->description,
			"tickRate" => self::TICKS_PER_SECOND,
			"duration" => $this->durationTicks,
			"actors" => $actors,
			"blockPalette" => $this->blockPalette,
			"itemPalette" => $this->itemPalette,
			"initialBlocks" => array_values($this->initialBlocks),
			"frames" => $frames
		];
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data, string $fallbackName = "replay") : self{
		$format = Json::int($data["format"] ?? self::FORMAT_VERSION, "format");
		if($format > self::FORMAT_VERSION){
			throw new \InvalidArgumentException("Replay format $format is newer than supported (" . self::FORMAT_VERSION . "); update CinematicAPI");
		}
		$replay = new self(
			Json::string($data["name"] ?? $fallbackName, "name"),
			Json::string($data["world"] ?? "world", "world"),
			Json::toVector3($data["origin"] ?? [0, 64, 0], "origin"),
			Json::int($data["recordedAt"] ?? 0, "recordedAt"),
			Json::string($data["author"] ?? "", "author"),
			Json::string($data["description"] ?? "", "description")
		);
		$replay->durationTicks = max(0, Json::int($data["duration"] ?? 0, "duration"));
		foreach(Json::array($data["actors"] ?? [], "actors") as $actor){
			$replay->addActor(ReplayActor::fromArray(Json::array($actor, "actors[]")));
		}
		foreach(Json::array($data["blockPalette"] ?? [], "blockPalette") as $entry){
			$entry = Json::array($entry, "blockPalette[]");
			$replay->blockIndex(Json::string($entry["name"] ?? "minecraft:air", "name"), Json::string($entry["nbt"] ?? "", "nbt"));
		}
		foreach(Json::array($data["itemPalette"] ?? [], "itemPalette") as $entry){
			$nbt = Json::string($entry, "itemPalette[]");
			$replay->itemPalette[] = $nbt;
			$replay->itemPaletteLookup[$nbt] = count($replay->itemPalette) - 1;
		}
		foreach(Json::array($data["initialBlocks"] ?? [], "initialBlocks") as $block){
			$block = Json::array($block, "initialBlocks[]");
			$replay->setInitialBlock(Json::int($block[0] ?? null, "x"), Json::int($block[1] ?? null, "y"), Json::int($block[2] ?? null, "z"), Json::int($block[3] ?? null, "palette index"));
		}
		foreach(Json::array($data["frames"] ?? [], "frames") as $frame){
			$frame = ReplayFrame::fromArray(Json::array($frame, "frames[]"));
			$replay->frames[$frame->tick] = $frame;
			$replay->durationTicks = max($replay->durationTicks, $frame->tick);
		}
		$replay->framesSorted = false;
		return $replay;
	}

	public function toJson() : string{
		return json_encode($this->toArray(), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
	}

	/**
	 * @throws \InvalidArgumentException on malformed JSON or data
	 */
	public static function fromJson(string $json, string $fallbackName = "replay") : self{
		try{
			$data = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
		}catch(\JsonException $e){
			throw new \InvalidArgumentException("Invalid replay data: " . $e->getMessage(), 0, $e);
		}
		return self::fromArray(Json::array($data, "replay"), $fallbackName);
	}

	/** Gzip-compressed JSON, the `.replay` file format. */
	public function encode() : string{
		$encoded = gzencode($this->toJson(), 6);
		if($encoded === false){
			throw new \RuntimeException("Failed to compress replay");
		}
		return $encoded;
	}

	/**
	 * Reads a `.replay` file (gzip JSON). Plain JSON is accepted too.
	 */
	public static function decode(string $data, string $fallbackName = "replay") : self{
		if(isset($data[1]) && $data[0] === "\x1f" && $data[1] === "\x8b"){
			$json = gzdecode($data);
			if($json === false){
				throw new \InvalidArgumentException("Corrupted replay file");
			}
			return self::fromJson($json, $fallbackName);
		}
		return self::fromJson($data, $fallbackName);
	}

	/**
	 * @return int[] ticks that have frames
	 */
	public function getFrameTicks() : array{
		return array_keys($this->getFrames());
	}
}
