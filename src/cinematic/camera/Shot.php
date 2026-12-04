<?php

declare(strict_types=1);

namespace cinematic\camera;

use cinematic\camera\preset\Preset;
use cinematic\camera\preset\PresetRegistry;
use cinematic\math\CameraMath;
use cinematic\math\Rotation;
use cinematic\util\Json;
use pocketmine\math\Vector2;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstruction;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstructionEase;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstructionRotation;
use function is_array;
use function is_string;

/**
 * One camera "set" instruction: which preset to use, where the camera is, where it looks and how it gets there.
 *
 * Shots are immutable — every method returns a modified copy, so a shot can safely be reused in many cutscenes.
 *
 * ```php
 * $camera->set(
 *     Shot::at(new Vector3(10, 80, 10))
 *         ->lookAt(new Vector3(0, 64, 0))
 *         ->ease(Ease::IN_OUT_SINE, 3.0)
 * );
 * ```
 */
final class Shot{

	private ?Vector3 $position = null;
	private ?Rotation $rotation = null;
	private ?Vector3 $facing = null;
	private ?Ease $ease = null;
	private float $easeTime = 0.0;
	private ?Vector2 $viewOffset = null;
	private ?Vector3 $entityOffset = null;
	private ?bool $default = null;
	private bool $ignoreStartingValues = false;

	private function __construct(private string $preset){}

	/** A shot using any registered preset, e.g. "minecraft:third_person" or "myserver:drone". */
	public static function preset(string $preset) : self{
		return new self($preset);
	}

	/** A shot using the free camera preset (the one used for cinematics). */
	public static function free() : self{
		return new self(Preset::FREE);
	}

	/** Shorthand for Shot::free()->position($position). */
	public static function at(Vector3 $position) : self{
		return self::free()->position($position);
	}

	public static function firstPerson() : self{
		return new self(Preset::FIRST_PERSON);
	}

	public static function thirdPerson() : self{
		return new self(Preset::THIRD_PERSON);
	}

	public static function thirdPersonFront() : self{
		return new self(Preset::THIRD_PERSON_FRONT);
	}

	public function getPreset() : string{ return $this->preset; }

	public function getPosition() : ?Vector3{ return $this->position; }

	public function getRotation() : ?Rotation{ return $this->rotation; }

	public function getFacing() : ?Vector3{ return $this->facing; }

	public function getEase() : ?Ease{ return $this->ease; }

	public function getEaseTime() : float{ return $this->easeTime; }

	public function getViewOffset() : ?Vector2{ return $this->viewOffset; }

	public function getEntityOffset() : ?Vector3{ return $this->entityOffset; }

	public function withPreset(string $preset) : self{
		$clone = clone $this;
		$clone->preset = $preset;
		return $clone;
	}

	/** Camera position in world coordinates. */
	public function position(?Vector3 $position) : self{
		$clone = clone $this;
		$clone->position = $position === null ? null : $position->asVector3();
		return $clone;
	}

	/** Explicit rotation. Ignored by the client when {@see Shot::lookAt()} is also set. */
	public function rotation(float $yaw, float $pitch) : self{
		$clone = clone $this;
		$clone->rotation = new Rotation($yaw, $pitch);
		return $clone;
	}

	public function withRotation(?Rotation $rotation) : self{
		$clone = clone $this;
		$clone->rotation = $rotation;
		return $clone;
	}

	/** Makes the client keep the camera pointed at a world position. */
	public function lookAt(?Vector3 $target) : self{
		$clone = clone $this;
		$clone->facing = $target === null ? null : $target->asVector3();
		return $clone;
	}

	/**
	 * Computes the rotation on the server so the camera looks at $target from the shot's position.
	 * Unlike {@see Shot::lookAt()}, the result can be interpolated smoothly between shots.
	 */
	public function aimAt(Vector3 $target) : self{
		if($this->position === null){
			throw new \LogicException("aimAt() needs a position, call position() first");
		}
		return $this->withRotation(CameraMath::lookAt($this->position, $target));
	}

	/**
	 * How the client transitions from the current camera to this shot.
	 *
	 * @param float $seconds transition duration. 0 = instant cut
	 */
	public function ease(Ease|string $ease, float $seconds) : self{
		$clone = clone $this;
		$clone->ease = $ease instanceof Ease ? $ease : Ease::fromString($ease);
		$clone->easeTime = $seconds;
		return $clone;
	}

	/** Instant cut (no transition). */
	public function cut() : self{
		$clone = clone $this;
		$clone->ease = null;
		$clone->easeTime = 0.0;
		return $clone;
	}

	/** Screen-space offset, used by third person / orbit presets. */
	public function viewOffset(float $x, float $y) : self{
		$clone = clone $this;
		$clone->viewOffset = new Vector2($x, $y);
		return $clone;
	}

	/** Pivot offset relative to the followed entity, used by third person / orbit presets. */
	public function entityOffset(Vector3 $offset) : self{
		$clone = clone $this;
		$clone->entityOffset = $offset;
		return $clone;
	}

	/** Marks the preset as the player's default camera (restored by the client after a clear). */
	public function asDefault(bool $default = true) : self{
		$clone = clone $this;
		$clone->default = $default;
		return $clone;
	}

	/** Ignore the "starting values" component of the preset (for data-driven presets). */
	public function ignoreStartingValues(bool $ignore = true) : self{
		$clone = clone $this;
		$clone->ignoreStartingValues = $ignore;
		return $clone;
	}

	public function toInstruction(PresetRegistry $presets) : CameraSetInstruction{
		return new CameraSetInstruction(
			$presets->getIndex($this->preset),
			$this->ease !== null && $this->easeTime > 0 ? new CameraSetInstructionEase($this->ease->toProtocol(), $this->easeTime) : null,
			$this->position,
			$this->rotation !== null ? new CameraSetInstructionRotation($this->rotation->pitch, $this->rotation->yaw) : null,
			$this->facing,
			$this->viewOffset,
			$this->entityOffset,
			$this->default,
			$this->ignoreStartingValues
		);
	}

	/**
	 * @return mixed[]
	 */
	public function toArray() : array{
		$data = ["preset" => $this->preset];
		if($this->position !== null){
			$data["position"] = Json::fromVector3($this->position);
		}
		if($this->rotation !== null){
			$data["rotation"] = ["yaw" => $this->rotation->yaw, "pitch" => $this->rotation->pitch];
		}
		if($this->facing !== null){
			$data["lookAt"] = Json::fromVector3($this->facing);
		}
		if($this->ease !== null){
			$data["ease"] = $this->ease->value;
			$data["easeTime"] = $this->easeTime;
		}
		if($this->viewOffset !== null){
			$data["viewOffset"] = Json::fromVector2($this->viewOffset);
		}
		if($this->entityOffset !== null){
			$data["entityOffset"] = Json::fromVector3($this->entityOffset);
		}
		if($this->default !== null){
			$data["default"] = $this->default;
		}
		return $data;
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		$preset = $data["preset"] ?? Preset::FREE;
		$shot = new self(is_string($preset) ? $preset : Preset::FREE);
		if(isset($data["position"])){
			$shot->position = Json::toVector3($data["position"], "position");
		}
		if(isset($data["rotation"]) && is_array($data["rotation"])){
			$shot->rotation = new Rotation(Json::float($data["rotation"]["yaw"] ?? 0, "rotation.yaw"), Json::float($data["rotation"]["pitch"] ?? 0, "rotation.pitch"));
		}
		if(isset($data["lookAt"])){
			$shot->facing = Json::toVector3($data["lookAt"], "lookAt");
		}
		if(isset($data["ease"])){
			$shot->ease = Ease::fromString(Json::string($data["ease"], "ease"));
			$shot->easeTime = Json::float($data["easeTime"] ?? 1.0, "easeTime");
		}
		if(isset($data["viewOffset"])){
			$shot->viewOffset = Json::toVector2($data["viewOffset"], "viewOffset");
		}
		if(isset($data["entityOffset"])){
			$shot->entityOffset = Json::toVector3($data["entityOffset"], "entityOffset");
		}
		if(isset($data["default"])){
			$shot->default = Json::bool($data["default"], "default");
		}
		return $shot;
	}
}
