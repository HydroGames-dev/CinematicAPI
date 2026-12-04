<?php

declare(strict_types=1);

namespace cinematic\path;

use cinematic\camera\Ease;
use cinematic\math\CameraMath;
use cinematic\math\Rotation;
use cinematic\util\Json;
use pocketmine\math\Vector3;
use function is_int;
use function is_string;
use function max;
use function round;

/**
 * One point of a {@see CameraPath}.
 *
 * Timing model: `duration` is how long the camera takes to travel **from the previous keyframe to this one**
 * (ignored for the first keyframe of a non-looping path), `hold` is how long it then stays here, and `ease`
 * shapes the movement arriving here.
 *
 * The camera looks at `lookAt` when set, otherwise it uses `yaw` / `pitch`.
 */
final class Keyframe{

	private Vector3 $position;

	public function __construct(
		Vector3 $position,
		private float $yaw = 0.0,
		private float $pitch = 0.0,
		private ?Vector3 $lookAt = null,
		private float $duration = 2.0,
		private float $hold = 0.0,
		private Ease $ease = Ease::LINEAR,
		private ?float $fov = null,
		private string $label = ""
	){
		$this->position = $position->asVector3();
		$this->pitch = CameraMath::clampPitch($pitch);
		$this->duration = max(0.0, $duration);
		$this->hold = max(0.0, $hold);
	}

	public static function at(Vector3 $position) : self{
		return new self($position);
	}

	public function getPosition() : Vector3{ return $this->position; }

	public function setPosition(Vector3 $position) : self{
		$this->position = $position->asVector3();
		return $this;
	}

	public function getYaw() : float{ return $this->yaw; }

	public function getPitch() : float{ return $this->pitch; }

	public function rotation(float $yaw, float $pitch) : self{
		$this->yaw = $yaw;
		$this->pitch = CameraMath::clampPitch($pitch);
		return $this;
	}

	public function getLookAt() : ?Vector3{ return $this->lookAt; }

	public function lookAt(?Vector3 $target) : self{
		$this->lookAt = $target?->asVector3();
		return $this;
	}

	/** Effective rotation: towards lookAt if set, otherwise yaw/pitch. */
	public function getRotation() : Rotation{
		if($this->lookAt !== null){
			return CameraMath::lookAt($this->position, $this->lookAt);
		}
		return new Rotation($this->yaw, $this->pitch);
	}

	public function getDuration() : float{ return $this->duration; }

	/** Seconds to travel from the previous keyframe to this one. */
	public function duration(float $seconds) : self{
		$this->duration = max(0.0, $seconds);
		return $this;
	}

	public function getHold() : float{ return $this->hold; }

	/** Seconds to stay on this keyframe before moving on. */
	public function hold(float $seconds) : self{
		$this->hold = max(0.0, $seconds);
		return $this;
	}

	public function getEase() : Ease{ return $this->ease; }

	/** Easing of the movement arriving at this keyframe. */
	public function ease(Ease|string $ease) : self{
		$this->ease = $ease instanceof Ease ? $ease : Ease::fromString($ease);
		return $this;
	}

	public function getFov() : ?float{ return $this->fov; }

	/** Field of view at this keyframe (null = unchanged). */
	public function fov(?float $fov) : self{
		$this->fov = $fov;
		return $this;
	}

	public function getLabel() : string{ return $this->label; }

	public function label(string $label) : self{
		$this->label = $label;
		return $this;
	}

	public function translate(Vector3 $offset) : self{
		$this->position = $this->position->addVector($offset);
		if($this->lookAt !== null){
			$this->lookAt = $this->lookAt->addVector($offset);
		}
		return $this;
	}

	public function copy() : self{
		return clone $this;
	}

	/**
	 * @return mixed[]
	 */
	public function toArray() : array{
		$data = [
			"position" => Json::fromVector3($this->position),
			"yaw" => round($this->yaw, 3),
			"pitch" => round($this->pitch, 3),
			"duration" => round($this->duration, 3),
			"hold" => round($this->hold, 3),
			"ease" => $this->ease->value,
		];
		if($this->lookAt !== null){
			$data["lookAt"] = Json::fromVector3($this->lookAt);
		}
		if($this->fov !== null){
			$data["fov"] = $this->fov;
		}
		if($this->label !== ""){
			$data["label"] = $this->label;
		}
		return $data;
	}

	/**
	 * Reads both the current format and CinematicAPI 1.x waypoints ({"easeTime", "easeType": int}).
	 *
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		$ease = Ease::LINEAR;
		$rawEase = $data["ease"] ?? $data["easeType"] ?? null;
		if(is_string($rawEase)){
			$ease = Ease::fromString($rawEase);
		}elseif(is_int($rawEase)){
			$ease = Ease::fromOrdinal($rawEase);
		}
		$label = $data["label"] ?? $data["name"] ?? "";
		return new self(
			Json::toVector3($data["position"] ?? null, "position"),
			Json::float($data["yaw"] ?? 0.0, "yaw"),
			Json::float($data["pitch"] ?? 0.0, "pitch"),
			Json::toVector3OrNull($data["lookAt"] ?? null, "lookAt"),
			Json::float($data["duration"] ?? $data["easeTime"] ?? 2.0, "duration"),
			Json::float($data["hold"] ?? 0.0, "hold"),
			$ease,
			Json::floatOrNull($data["fov"] ?? null, "fov"),
			is_string($label) ? $label : ""
		);
	}
}
