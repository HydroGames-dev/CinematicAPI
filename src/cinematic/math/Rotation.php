<?php

declare(strict_types=1);

namespace cinematic\math;

use pocketmine\math\Vector3;
use function round;

/**
 * A yaw / pitch pair in Minecraft degrees.
 *
 * - yaw:   0 = south (+Z), 90 = west (-X), 180 = north (-Z), 270 = east (+X)
 * - pitch: -90 = straight up, 0 = horizon, 90 = straight down
 */
final class Rotation{

	public function __construct(
		public readonly float $yaw,
		public readonly float $pitch
	){}

	public static function zero() : self{
		return new self(0.0, 0.0);
	}

	/** Rotation needed to look from $from towards $to. */
	public static function lookAt(Vector3 $from, Vector3 $to) : self{
		return CameraMath::lookAt($from, $to);
	}

	public function getYaw() : float{ return $this->yaw; }

	public function getPitch() : float{ return $this->pitch; }

	public function withYaw(float $yaw) : self{
		return new self($yaw, $this->pitch);
	}

	public function withPitch(float $pitch) : self{
		return new self($this->yaw, $pitch);
	}

	public function add(float $yaw, float $pitch) : self{
		return new self($this->yaw + $yaw, $this->pitch + $pitch);
	}

	/** Unit vector the rotation points at. */
	public function toDirection() : Vector3{
		return CameraMath::direction($this->yaw, $this->pitch);
	}

	/** Shortest-path interpolation between two rotations. */
	public function lerp(self $to, float $t) : self{
		return new self(
			CameraMath::lerpAngle($this->yaw, $to->yaw, $t),
			$this->pitch + ($to->pitch - $this->pitch) * $t
		);
	}

	public function normalized() : self{
		return new self(CameraMath::wrapDegrees($this->yaw), CameraMath::clampPitch($this->pitch));
	}

	public function __toString() : string{
		return "Rotation(yaw=" . round($this->yaw, 2) . ", pitch=" . round($this->pitch, 2) . ")";
	}
}
