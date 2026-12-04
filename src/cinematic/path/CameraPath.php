<?php

declare(strict_types=1);

namespace cinematic\path;

use cinematic\camera\Ease;
use cinematic\camera\preset\Preset;
use cinematic\math\CameraMath;
use cinematic\math\Rotation;
use cinematic\util\Json;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\camera\CameraProgressOption;
use pocketmine\network\mcpe\protocol\types\camera\CameraRotationOption;
use pocketmine\network\mcpe\protocol\types\camera\CameraSplineDefinition;
use pocketmine\network\mcpe\protocol\types\camera\CameraSplineInstruction;
use pocketmine\network\mcpe\protocol\types\camera\CameraSplineProgressKeyFrame;
use pocketmine\network\mcpe\protocol\types\camera\CameraSplineRotationKeyFrame;
use function array_is_list;
use function array_map;
use function array_reverse;
use function array_splice;
use function array_values;
use function count;
use function fmod;
use function is_array;
use function is_string;
use function json_decode;
use function json_encode;
use function max;
use function min;
use const JSON_PRETTY_PRINT;
use const JSON_THROW_ON_ERROR;
use const JSON_UNESCAPED_SLASHES;

/**
 * A camera path: an ordered list of {@see Keyframe}s plus how to move between them.
 *
 * ```php
 * $path = CameraPath::create("castle_intro")
 *     ->interpolation(Interpolation::CATMULL_ROM)
 *     ->lookingAt(new Vector3(0, 90, -40), $castle)                    // start
 *     ->lookingAt(new Vector3(30, 80, -10), $castle, duration: 4)      // 4 seconds to get here
 *     ->lookingAt(new Vector3(30, 70, 30), $castle, duration: 4, ease: Ease::OUT_SINE, hold: 1);
 *
 * Cinematic::camera($player)->playPath($path);
 * Cinematic::paths()->save($path); // plugin_data/CinematicAPI/paths/castle_intro.json
 * ```
 *
 * The JSON format is shared with the web path editor (see the wiki page "Paths & Keyframes").
 */
final class CameraPath{
	public const FORMAT = "cinematic:path";
	public const VERSION = 2;
	public const DEFAULT_FOV = 70.0;

	/**
	 * @var Keyframe[]
	 * @phpstan-var list<Keyframe>
	 */
	private array $keyframes = [];
	private Interpolation $interpolation = Interpolation::CATMULL_ROM;
	private bool $loop = false;
	private ?string $world = null;
	private string $preset = Preset::FREE;
	private string $author = "";
	private string $description = "";

	public function __construct(private string $name = "path"){}

	public static function create(string $name = "path") : self{
		return new self($name);
	}

	// ------------------------------------------------------------------------------------------------------------
	// Properties

	public function getName() : string{ return $this->name; }

	public function rename(string $name) : self{
		$this->name = $name;
		return $this;
	}

	public function getInterpolation() : Interpolation{ return $this->interpolation; }

	public function interpolation(Interpolation|string $interpolation) : self{
		$this->interpolation = $interpolation instanceof Interpolation ? $interpolation : Interpolation::fromString($interpolation);
		return $this;
	}

	public function isLooping() : bool{ return $this->loop; }

	/** A looping path travels from the last keyframe back to the first (using the first keyframe's duration). */
	public function loop(bool $loop = true) : self{
		$this->loop = $loop;
		return $this;
	}

	public function getWorld() : ?string{ return $this->world; }

	/** World folder name the path was made for (informational, used by the editor and commands). */
	public function world(?string $world) : self{
		$this->world = $world;
		return $this;
	}

	public function getPreset() : string{ return $this->preset; }

	/** Camera preset used while playing (default minecraft:free). */
	public function preset(string $preset) : self{
		$this->preset = $preset;
		return $this;
	}

	public function getAuthor() : string{ return $this->author; }

	public function author(string $author) : self{
		$this->author = $author;
		return $this;
	}

	public function getDescription() : string{ return $this->description; }

	public function description(string $description) : self{
		$this->description = $description;
		return $this;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Keyframes

	public function add(Keyframe ...$keyframes) : self{
		foreach($keyframes as $keyframe){
			$this->keyframes[] = $keyframe;
		}
		return $this;
	}

	/**
	 * Adds a keyframe with an explicit rotation.
	 *
	 * @param float $duration seconds to travel here from the previous keyframe
	 * @param float $hold     seconds to stay here
	 */
	public function point(Vector3 $position, float $yaw = 0.0, float $pitch = 0.0, float $duration = 2.0, Ease|string $ease = Ease::LINEAR, float $hold = 0.0) : self{
		return $this->add((new Keyframe($position, $yaw, $pitch, null, $duration, $hold))->ease($ease));
	}

	/**
	 * Adds a keyframe that looks at a point.
	 */
	public function lookingAt(Vector3 $position, Vector3 $lookAt, float $duration = 2.0, Ease|string $ease = Ease::LINEAR, float $hold = 0.0) : self{
		return $this->add((new Keyframe($position, 0.0, 0.0, $lookAt, $duration, $hold))->ease($ease));
	}

	public function insert(int $index, Keyframe $keyframe) : self{
		$index = max(0, min($index, count($this->keyframes)));
		array_splice($this->keyframes, $index, 0, [$keyframe]);
		return $this;
	}

	public function remove(int $index) : ?Keyframe{
		$removed = $this->keyframes[$index] ?? null;
		if($removed !== null){
			array_splice($this->keyframes, $index, 1);
		}
		return $removed;
	}

	public function move(int $from, int $to) : self{
		$keyframe = $this->remove($from);
		if($keyframe !== null){
			$this->insert($to, $keyframe);
		}
		return $this;
	}

	public function clear() : self{
		$this->keyframes = [];
		return $this;
	}

	public function getKeyframe(int $index) : ?Keyframe{
		return $this->keyframes[$index] ?? null;
	}

	public function getLastKeyframe() : ?Keyframe{
		return $this->keyframes[count($this->keyframes) - 1] ?? null;
	}

	/**
	 * @return Keyframe[]
	 * @phpstan-return list<Keyframe>
	 */
	public function getKeyframes() : array{
		return $this->keyframes;
	}

	public function count() : int{
		return count($this->keyframes);
	}

	public function isEmpty() : bool{
		return count($this->keyframes) === 0;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Timing

	/** Whether keyframe $index has an outgoing segment. */
	private function hasSegment(int $index) : bool{
		return $index < count($this->keyframes) - 1 || ($this->loop && count($this->keyframes) > 1);
	}

	/** Duration of the segment leaving keyframe $index. */
	public function getSegmentDuration(int $index) : float{
		if(!$this->hasSegment($index)){
			return 0.0;
		}
		$next = ($index + 1) % count($this->keyframes);
		return $this->keyframes[$next]->getDuration();
	}

	/** Total playback time in seconds, including holds. */
	public function getDuration() : float{
		$total = 0.0;
		foreach($this->keyframes as $index => $keyframe){
			$total += $keyframe->getHold() + $this->getSegmentDuration($index);
		}
		return $total;
	}

	/**
	 * Time (in seconds from the start) at which the camera reaches each keyframe.
	 *
	 * @return float[]
	 * @phpstan-return list<float>
	 */
	public function getKeyframeTimes() : array{
		$times = [];
		$t = 0.0;
		foreach($this->keyframes as $index => $keyframe){
			$times[] = $t;
			$t += $keyframe->getHold() + $this->getSegmentDuration($index);
		}
		return $times;
	}

	/**
	 * Recomputes every duration so the camera travels at a constant speed.
	 */
	public function setSpeed(float $blocksPerSecond) : self{
		if($blocksPerSecond <= 0){
			throw new \InvalidArgumentException("Speed must be positive");
		}
		$count = count($this->keyframes);
		for($i = 0; $i < $count; ++$i){
			if($this->hasSegment($i)){
				$this->keyframes[($i + 1) % $count]->duration($this->getSegmentLength($i) / $blocksPerSecond);
			}
		}
		return $this;
	}

	/**
	 * Scales the travel durations (not holds) so the whole path lasts $seconds.
	 */
	public function setTotalDuration(float $seconds) : self{
		$holds = 0.0;
		$travel = 0.0;
		$count = count($this->keyframes);
		for($i = 0; $i < $count; ++$i){
			$holds += $this->keyframes[$i]->getHold();
			$travel += $this->getSegmentDuration($i);
		}
		if($travel <= 0){
			return $this;
		}
		$factor = max(0.0, $seconds - $holds) / $travel;
		for($i = 0; $i < $count; ++$i){
			if($this->hasSegment($i)){
				$next = $this->keyframes[($i + 1) % $count];
				$next->duration($next->getDuration() * $factor);
			}
		}
		return $this;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Sampling

	/**
	 * Where the camera is, and where it looks, at a point in time.
	 */
	public function sample(float $time) : PathSample{
		$count = count($this->keyframes);
		if($count === 0){
			throw new \LogicException("Cannot sample an empty path");
		}
		if($count === 1){
			return $this->keyframeSample(0, 0.0);
		}
		$total = $this->getDuration();
		if($this->loop && $total > 0){
			$time = fmod($time, $total);
			if($time < 0){
				$time += $total;
			}
		}else{
			$time = max(0.0, min($total, $time));
		}

		$t = 0.0;
		for($i = 0; $i < $count; ++$i){
			$hold = $this->keyframes[$i]->getHold();
			if($time <= $t + $hold){
				return $this->keyframeSample($i, 0.0);
			}
			$t += $hold;
			if(!$this->hasSegment($i)){
				return $this->keyframeSample($i, 0.0);
			}
			$duration = $this->getSegmentDuration($i);
			if($duration > 0 && $time <= $t + $duration){
				return $this->segmentSample($i, ($i + 1) % $count, ($time - $t) / $duration);
			}
			$t += $duration;
		}
		return $this->keyframeSample($this->loop ? 0 : $count - 1, 0.0);
	}

	/**
	 * @param float $progress 0..1 of the total duration
	 */
	public function sampleProgress(float $progress) : PathSample{
		return $this->sample($progress * $this->getDuration());
	}

	private function keyframeSample(int $index, float $progress) : PathSample{
		$keyframe = $this->keyframes[$index];
		return new PathSample($keyframe->getPosition(), $keyframe->getRotation(), $keyframe->getFov(), $index, $progress);
	}

	private function neighbor(int $index, int $direction) : int{
		$count = count($this->keyframes);
		$result = $index + $direction;
		if($this->loop){
			return (($result % $count) + $count) % $count;
		}
		return max(0, min($count - 1, $result));
	}

	private function segmentSample(int $from, int $to, float $local) : PathSample{
		if($this->interpolation === Interpolation::STEP){
			//cut to the next keyframe once its arrival time is reached
			return $local >= 1.0 ? $this->keyframeSample($to, 0.0) : $this->keyframeSample($from, $local);
		}
		$a = $this->keyframes[$from];
		$b = $this->keyframes[$to];
		$u = $b->getEase()->apply($local);
		$position = $this->interpolatePosition($from, $to, $u);

		$lookA = $a->getLookAt();
		$lookB = $b->getLookAt();
		if($lookA !== null && $lookB !== null){
			$rotation = CameraMath::lookAt($position, CameraMath::lerpVector($lookA, $lookB, $u));
		}elseif($this->interpolation === Interpolation::CATMULL_ROM){
			$r0 = $this->keyframes[$this->neighbor($from, -1)]->getRotation();
			$r1 = $a->getRotation();
			$r2 = $b->getRotation();
			$r3 = $this->keyframes[$this->neighbor($to, 1)]->getRotation();
			//make the four yaws continuous around r1 so the spline never spins the long way
			$y1 = $r1->yaw;
			$y0 = $y1 + CameraMath::angleDelta($y1, $r0->yaw);
			$y2 = $y1 + CameraMath::angleDelta($y1, $r2->yaw);
			$y3 = $y2 + CameraMath::angleDelta($r2->yaw, $r3->yaw);
			$rotation = new Rotation(
				CameraMath::catmullRom($y0, $y1, $y2, $y3, $u),
				CameraMath::clampPitch(CameraMath::catmullRom($r0->pitch, $r1->pitch, $r2->pitch, $r3->pitch, $u))
			);
		}else{
			$rotation = $a->getRotation()->lerp($b->getRotation(), $u);
		}

		$fovA = $a->getFov();
		$fovB = $b->getFov();
		$fov = $fovA === null && $fovB === null ? null : CameraMath::lerp($fovA ?? self::DEFAULT_FOV, $fovB ?? self::DEFAULT_FOV, $u);

		return new PathSample($position, $rotation, $fov, $from, $u);
	}

	private function interpolatePosition(int $from, int $to, float $u) : Vector3{
		$p1 = $this->keyframes[$from]->getPosition();
		$p2 = $this->keyframes[$to]->getPosition();
		if($this->interpolation === Interpolation::CATMULL_ROM){
			$p0 = $this->keyframes[$this->neighbor($from, -1)]->getPosition();
			$p3 = $this->keyframes[$this->neighbor($to, 1)]->getPosition();
			return CameraMath::catmullRomVector($p0, $p1, $p2, $p3, $u);
		}
		return CameraMath::lerpVector($p1, $p2, $u);
	}

	/**
	 * Approximate length (in blocks) of the segment leaving keyframe $index. For step paths (which cut instead of
	 * moving) this is the straight distance between the two keyframes.
	 */
	public function getSegmentLength(int $index, int $resolution = 16) : float{
		if(!$this->hasSegment($index)){
			return 0.0;
		}
		$to = ($index + 1) % count($this->keyframes);
		$length = 0.0;
		$previous = $this->interpolatePosition($index, $to, 0.0);
		for($i = 1; $i <= $resolution; ++$i){
			$point = $this->interpolatePosition($index, $to, $i / $resolution);
			$length += $point->distance($previous);
			$previous = $point;
		}
		return $length;
	}

	/** Approximate total length in blocks. */
	public function getLength(int $resolution = 16) : float{
		$length = 0.0;
		foreach($this->keyframes as $index => $_){
			$length += $this->getSegmentLength($index, $resolution);
		}
		return $length;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Transformations

	/** Moves the whole path (positions and look-at points). */
	public function translate(Vector3 $offset) : self{
		foreach($this->keyframes as $keyframe){
			$keyframe->translate($offset);
		}
		return $this;
	}

	/** Returns a copy travelling in the opposite direction. */
	public function reversed() : self{
		$copy = $this->copy();
		$old = $this->keyframes;
		$count = count($old);
		$reversed = array_map(fn(Keyframe $k) => $k->copy(), array_reverse($old));
		for($k = 1; $k < $count; ++$k){
			$source = $old[$count - $k];
			$reversed[$k]->duration($source->getDuration())->ease($source->getEase());
		}
		if($count > 0){
			//the closing segment of a loop (last -> first) is the original closing segment, travelled backwards
			$reversed[0]->duration($old[0]->getDuration())->ease($old[0]->getEase());
		}
		$copy->keyframes = array_values($reversed);
		return $copy;
	}

	/** Deep copy (keyframes are cloned too). */
	public function copy(?string $name = null) : self{
		$copy = clone $this;
		$copy->keyframes = array_map(fn(Keyframe $k) => $k->copy(), $this->keyframes);
		if($name !== null){
			$copy->name = $name;
		}
		return $copy;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Native spline export (experimental client feature)

	/**
	 * The path as a native client spline. With $speed the client plays it that much faster (2.0 = in half the time),
	 * like PathPlayback::speed(): the client cannot change the speed of a spline it is already playing.
	 */
	public function toSplineInstruction(Ease $ease = Ease::LINEAR, float $speed = 1.0) : CameraSplineInstruction{
		$speed = max(0.01, $speed);
		[$curve, $progress, $rotations] = $this->buildSplineData(1.0 / $speed);
		return new CameraSplineInstruction(
			$this->getDuration() / $speed,
			$ease->toProtocol(),
			$curve,
			array_map(fn(array $p) => new CameraProgressOption($p[0], $p[1], $p[2]->toProtocol()), $progress),
			array_map(fn(array $r) => new CameraRotationOption($r[0], $r[1], $r[2]->toProtocol()), $rotations),
			"",
			false
		);
	}

	public function toSplineDefinition() : CameraSplineDefinition{
		[$curve, $progress, $rotations] = $this->buildSplineData();
		return new CameraSplineDefinition(
			$this->name,
			$this->getDuration(),
			$this->interpolation === Interpolation::LINEAR ? "linear" : "catmull_rom",
			$curve,
			array_map(fn(array $p) => new CameraSplineProgressKeyFrame($p[0], $p[1], $p[2]->toProtocol()), $progress),
			array_map(fn(array $r) => new CameraSplineRotationKeyFrame($r[0], $r[1], $r[2]->toProtocol()), $rotations)
		);
	}

	/**
	 * Curve points, progress keys [value, time, ease] and rotation keys [(pitch, yaw, 0), time, ease].
	 * Yaws are unwrapped (350 -> 370 instead of 350 -> 10) because the client blends the raw values: without it a
	 * turn across yaw 180 / -180 would spin the long way round. $timeScale multiplies every key time.
	 *
	 * @return array{list<Vector3>, list<array{float, float, Ease}>, list<array{Vector3, float, Ease}>}
	 */
	private function buildSplineData(float $timeScale = 1.0) : array{
		$count = count($this->keyframes);
		$curve = array_map(fn(Keyframe $k) => $k->getPosition(), $this->keyframes);
		$closes = $this->loop && $count > 1;
		if($closes){
			$curve[] = $this->keyframes[0]->getPosition();
		}
		$yaws = array_map(fn(Keyframe $k) => $k->getRotation()->yaw, $this->keyframes);
		if($closes){
			$yaws[] = $yaws[0];
		}
		$yaws = CameraMath::unwrapAngles($yaws);
		$segments = max(1, count($curve) - 1);
		$progress = [];
		$rotations = [];
		$t = 0.0;
		foreach($this->keyframes as $index => $keyframe){
			$value = $index / $segments;
			$rotationVector = new Vector3($keyframe->getRotation()->pitch, $yaws[$index], 0.0);
			$progress[] = [$value, $t * $timeScale, $keyframe->getEase()];
			$rotations[] = [$rotationVector, $t * $timeScale, $keyframe->getEase()];
			if($keyframe->getHold() > 0){
				$t += $keyframe->getHold();
				$progress[] = [$value, $t * $timeScale, Ease::LINEAR];
				$rotations[] = [$rotationVector, $t * $timeScale, Ease::LINEAR];
			}
			$t += $this->getSegmentDuration($index);
		}
		if($closes){
			$first = $this->keyframes[0];
			$progress[] = [1.0, $t * $timeScale, $first->getEase()];
			$rotations[] = [new Vector3($first->getRotation()->pitch, $yaws[$count], 0.0), $t * $timeScale, $first->getEase()];
		}
		return [array_values($curve), $progress, $rotations];
	}

	// ------------------------------------------------------------------------------------------------------------
	// Serialization

	/**
	 * @return mixed[]
	 */
	public function toArray() : array{
		$data = [
			"format" => self::FORMAT,
			"version" => self::VERSION,
			"name" => $this->name,
			"interpolation" => $this->interpolation->value,
			"loop" => $this->loop,
			"preset" => $this->preset,
		];
		if($this->world !== null){
			$data["world"] = $this->world;
		}
		if($this->author !== "" || $this->description !== ""){
			$data["meta"] = ["author" => $this->author, "description" => $this->description];
		}
		$data["keyframes"] = array_map(fn(Keyframe $k) => $k->toArray(), $this->keyframes);
		return $data;
	}

	/**
	 * Reads the current format as well as CinematicAPI 1.x waypoint lists.
	 *
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data, string $fallbackName = "path") : self{
		//1.x: a plain list of waypoints, played with straight lines
		if($data !== [] && array_is_list($data)){
			$path = new self($fallbackName);
			$path->interpolation = Interpolation::LINEAR;
			foreach($data as $index => $waypoint){
				$path->add(Keyframe::fromArray(Json::array($waypoint, "waypoint #$index")));
			}
			return $path;
		}
		$name = $data["name"] ?? $fallbackName;
		$path = new self(is_string($name) && $name !== "" ? $name : $fallbackName);
		if(isset($data["interpolation"])){
			$path->interpolation(Json::string($data["interpolation"], "interpolation"));
		}
		$path->loop = isset($data["loop"]) && Json::bool($data["loop"], "loop");
		if(isset($data["world"]) && is_string($data["world"])){
			$path->world = $data["world"];
		}
		if(isset($data["preset"]) && is_string($data["preset"])){
			$path->preset = $data["preset"];
		}
		if(isset($data["meta"]) && is_array($data["meta"])){
			$path->author = is_string($data["meta"]["author"] ?? null) ? $data["meta"]["author"] : "";
			$path->description = is_string($data["meta"]["description"] ?? null) ? $data["meta"]["description"] : "";
		}
		foreach(Json::array($data["keyframes"] ?? [], "keyframes") as $index => $keyframe){
			try{
				$path->add(Keyframe::fromArray(Json::array($keyframe, "keyframe")));
			}catch(\InvalidArgumentException $e){
				throw new \InvalidArgumentException("Keyframe #" . ($index + 1) . ": " . $e->getMessage(), 0, $e);
			}
		}
		return $path;
	}

	public function toJson(bool $pretty = true) : string{
		return json_encode($this->toArray(), ($pretty ? JSON_PRETTY_PRINT : 0) | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
	}

	/**
	 * @throws \InvalidArgumentException on malformed JSON or data
	 */
	public static function fromJson(string $json, string $fallbackName = "path") : self{
		try{
			$data = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
		}catch(\JsonException $e){
			throw new \InvalidArgumentException("Invalid JSON: " . $e->getMessage(), 0, $e);
		}
		return self::fromArray(Json::array($data, "path"), $fallbackName);
	}
}
