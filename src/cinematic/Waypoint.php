<?php

namespace cinematic;

use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstructionEaseType;

class Waypoint {
    public function __construct(
        public ?string $id,
        public ?string $name,
        public ?Vector3 $position,
        public ?float $yaw = 0.0,
        public ?float $pitch = 0.0,
        public ?float $duration = 1.0,
        public ?int $easeType = CameraSetInstructionEaseType::LINEAR
    ){}

    public function getId(): ?string{
        return $this->id;
    }
    
    public function getName(): ?string{
        return $this->name;
    }

    public function getPosition(): ?Vector3{
        return $this->position;
    }

    public function getYaw(): ?float{
        return $this->yaw;
    }

    public function getPitch(): ?float{
        return $this->pitch;
    }

    public function getDuration(): ?float{
        return $this->duration;
    }

    public function getEasing(): int{
        return $this->easeType;
    }

	public static function fromArray(array $data): self {
        return new self(
			$data["id"],
            $data["name"],
            new Vector3($data["position"]["x"], $data["position"]["y"], $data["position"]["z"]),
            $data["yaw"] ?? 0,
            $data["pitch"] ?? 0,
			$data["easeTime"] ?? 1.0,
            $data["easeType"] ?? 0
        );
    }

    public function toArray(): array {
        return [
			"id" => $this->id,
            "name" => $this->name,
            "position" => [
                "x" => $this->position->x,
                "y" => $this->position->y,
                "z" => $this->position->z,
            ],
            "yaw" => $this->yaw,
            "pitch" => $this->pitch,
			"easeTime" => $this->duration,
            "easeType" => $this->easeType
        ];
    }
}
