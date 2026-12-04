<?php

declare(strict_types=1);

namespace cinematic\camera;

use pocketmine\network\mcpe\protocol\CameraShakePacket;
use function strtolower;

enum ShakeType : int{
	/** Moves the camera around (earthquake, explosion). */
	case POSITIONAL = CameraShakePacket::TYPE_POSITIONAL;
	/** Rotates the camera (handheld, dizzy). */
	case ROTATIONAL = CameraShakePacket::TYPE_ROTATIONAL;

	public static function fromString(string $name) : self{
		return match(strtolower($name)){
			"positional", "position", "pos" => self::POSITIONAL,
			"rotational", "rotation", "rot" => self::ROTATIONAL,
			default => throw new \InvalidArgumentException("Unknown shake type \"$name\" (use positional or rotational)")
		};
	}

	public function getName() : string{
		return strtolower($this->name);
	}
}
