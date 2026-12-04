<?php

declare(strict_types=1);

namespace cinematic\camera\preset;

use cinematic\util\Json;
use pocketmine\math\Vector2;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\camera\CameraAimAssistTargetMode;
use pocketmine\network\mcpe\protocol\types\camera\CameraPreset;
use pocketmine\network\mcpe\protocol\types\camera\CameraPresetAimAssist;
use pocketmine\network\mcpe\protocol\types\ControlScheme;
use function strtolower;

/**
 * A camera preset definition, sent to clients through the CameraPresetsPacket.
 *
 * Vanilla presets only need a name; custom presets usually inherit from one of them:
 *
 * ```php
 * Cinematic::presets()->register(
 *     Preset::create("myserver:security_cam")
 *         ->inherit(Preset::FREE)
 *         ->position(new Vector3(0, 80, 0))
 *         ->rotation(yaw: 45, pitch: 30)
 * );
 * ```
 *
 * All setters are fluent and every value is optional ("null" means "inherit / client default").
 */
final class Preset{
	public const FREE = "minecraft:free";
	public const FIRST_PERSON = "minecraft:first_person";
	public const THIRD_PERSON = "minecraft:third_person";
	public const THIRD_PERSON_FRONT = "minecraft:third_person_front";
	public const FOLLOW_ORBIT = "minecraft:follow_orbit";
	public const FIXED_BOOM = "minecraft:fixed_boom";

	private string $parent = "";
	private ?Vector3 $position = null;
	private ?float $pitch = null;
	private ?float $yaw = null;
	private ?float $rotationSpeed = null;
	private ?bool $snapToTarget = null;
	private ?Vector2 $horizontalRotationLimit = null;
	private ?Vector2 $verticalRotationLimit = null;
	private ?bool $continueTargeting = null;
	private ?float $blockListeningRadius = null;
	private ?Vector2 $viewOffset = null;
	private ?Vector3 $entityOffset = null;
	private ?float $radius = null;
	private ?float $yawLimitMin = null;
	private ?float $yawLimitMax = null;
	private ?AudioListener $audioListener = null;
	private ?bool $playerEffects = null;
	private ?CameraPresetAimAssist $aimAssist = null;
	private ?ControlScheme $controlScheme = null;
	private bool $applyInheritedStartingRotation = false;
	private ?Vector2 $startingRotation = null;

	private function __construct(private string $name){
		if($name === ""){
			throw new \InvalidArgumentException("Preset name cannot be empty");
		}
	}

	/**
	 * @param string $name namespaced identifier, e.g. "myserver:drone"
	 */
	public static function create(string $name) : self{
		return new self($name);
	}

	public function getName() : string{ return $this->name; }

	public function getParent() : string{ return $this->parent; }

	/** Inherit every unset value from another preset, e.g. {@see Preset::FREE}. */
	public function inherit(string $parent) : self{
		$this->parent = $parent;
		return $this;
	}

	/** Default camera position for free presets. */
	public function position(?Vector3 $position) : self{
		$this->position = $position;
		return $this;
	}

	public function getPosition() : ?Vector3{ return $this->position; }

	/** Default rotation for free presets. */
	public function rotation(?float $yaw, ?float $pitch) : self{
		$this->yaw = $yaw;
		$this->pitch = $pitch;
		return $this;
	}

	/** How quickly the camera follows the player's look input (orbit/boom presets). */
	public function rotationSpeed(?float $speed) : self{
		$this->rotationSpeed = $speed;
		return $this;
	}

	/** Whether the camera snaps instantly onto the target set with Camera::targetEntity(). */
	public function snapToTarget(?bool $snap) : self{
		$this->snapToTarget = $snap;
		return $this;
	}

	/** Min/max yaw the player may rotate the camera, e.g. new Vector2(-45, 45). */
	public function horizontalRotationLimit(?Vector2 $limit) : self{
		$this->horizontalRotationLimit = $limit;
		return $this;
	}

	/** Min/max pitch the player may rotate the camera. */
	public function verticalRotationLimit(?Vector2 $limit) : self{
		$this->verticalRotationLimit = $limit;
		return $this;
	}

	/** Keep tracking the target even when it leaves the rotation limits. */
	public function continueTargeting(?bool $continue) : self{
		$this->continueTargeting = $continue;
		return $this;
	}

	public function blockListeningRadius(?float $radius) : self{
		$this->blockListeningRadius = $radius;
		return $this;
	}

	/** Screen-space offset of the camera (third person / orbit presets). */
	public function viewOffset(?Vector2 $offset) : self{
		$this->viewOffset = $offset;
		return $this;
	}

	/** Offset from the followed entity's pivot (third person / orbit presets). */
	public function entityOffset(?Vector3 $offset) : self{
		$this->entityOffset = $offset;
		return $this;
	}

	/** Distance from the entity for follow_orbit / fixed_boom based presets. */
	public function radius(?float $radius) : self{
		$this->radius = $radius;
		return $this;
	}

	public function yawLimits(?float $min, ?float $max) : self{
		$this->yawLimitMin = $min;
		$this->yawLimitMax = $max;
		return $this;
	}

	/** Where sounds are heard from: the camera or the player. */
	public function audioListener(?AudioListener $listener) : self{
		$this->audioListener = $listener;
		return $this;
	}

	public function getAudioListener() : ?AudioListener{ return $this->audioListener; }

	/** Whether player effects (e.g. nausea, darkness) are rendered while using this camera. */
	public function playerEffects(?bool $enabled) : self{
		$this->playerEffects = $enabled;
		return $this;
	}

	/**
	 * Enables aim assist for this preset.
	 *
	 * @param string|null $presetId aim assist preset identifier (see CameraAimAssistPresetsPacket)
	 */
	public function aimAssist(?string $presetId, CameraAimAssistTargetMode $targetMode = CameraAimAssistTargetMode::ANGLE, ?Vector2 $viewAngle = null, ?float $distance = null) : self{
		$this->aimAssist = new CameraPresetAimAssist($presetId, $targetMode, $viewAngle, $distance);
		return $this;
	}

	public function disableAimAssist() : self{
		$this->aimAssist = null;
		return $this;
	}

	/** Movement control scheme while this preset is active (camera-relative, player-relative...). */
	public function controlScheme(?ControlScheme $scheme) : self{
		$this->controlScheme = $scheme;
		return $this;
	}

	public function startingRotation(?Vector2 $rotation, bool $applyInherited = false) : self{
		$this->startingRotation = $rotation;
		$this->applyInheritedStartingRotation = $applyInherited;
		return $this;
	}

	/**
	 * Creates a preset from a config/JSON map:
	 *
	 * ```yaml
	 * name: myserver:drone
	 * inherit: minecraft:follow_orbit
	 * radius: 8
	 * view_offset: [1.0, 0.5]
	 * entity_offset: [0, 1, 0]
	 * position: [0, 80, 0]
	 * rotation: {yaw: 45, pitch: 30}
	 * audio_listener: player     # camera | player
	 * player_effects: false
	 * yaw_limits: [-90, 90]
	 * rotation_speed: 2
	 * snap_to_target: true
	 * ```
	 *
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		$preset = self::create(Json::string($data["name"] ?? null, "name"));
		if(isset($data["inherit"])){
			$preset->inherit(Json::string($data["inherit"], "inherit"));
		}
		$preset->position(Json::toVector3OrNull($data["position"] ?? null, "position"));
		if(isset($data["rotation"])){
			$rotation = Json::array($data["rotation"], "rotation");
			$preset->rotation(Json::floatOrNull($rotation["yaw"] ?? null, "rotation.yaw"), Json::floatOrNull($rotation["pitch"] ?? null, "rotation.pitch"));
		}
		$preset->radius(Json::floatOrNull($data["radius"] ?? null, "radius"));
		if(isset($data["view_offset"])){
			$preset->viewOffset(Json::toVector2($data["view_offset"], "view_offset"));
		}
		$preset->entityOffset(Json::toVector3OrNull($data["entity_offset"] ?? null, "entity_offset"));
		$preset->rotationSpeed(Json::floatOrNull($data["rotation_speed"] ?? null, "rotation_speed"));
		if(isset($data["snap_to_target"])){
			$preset->snapToTarget(Json::bool($data["snap_to_target"], "snap_to_target"));
		}
		if(isset($data["yaw_limits"])){
			$limits = Json::array($data["yaw_limits"], "yaw_limits");
			$preset->yawLimits(Json::floatOrNull($limits[0] ?? null, "yaw_limits[0]"), Json::floatOrNull($limits[1] ?? null, "yaw_limits[1]"));
		}
		if(isset($data["audio_listener"])){
			$preset->audioListener(match(strtolower(Json::string($data["audio_listener"], "audio_listener"))){
				"camera" => AudioListener::CAMERA,
				"player" => AudioListener::PLAYER,
				default => throw new \InvalidArgumentException("audio_listener must be \"camera\" or \"player\"")
			});
		}
		if(isset($data["player_effects"])){
			$preset->playerEffects(Json::bool($data["player_effects"], "player_effects"));
		}
		return $preset;
	}

	public function toProtocol() : CameraPreset{
		return new CameraPreset(
			$this->name,
			$this->parent,
			$this->position?->x,
			$this->position?->y,
			$this->position?->z,
			$this->pitch,
			$this->yaw,
			$this->rotationSpeed,
			$this->snapToTarget,
			$this->horizontalRotationLimit,
			$this->verticalRotationLimit,
			$this->continueTargeting,
			$this->blockListeningRadius,
			$this->viewOffset,
			$this->entityOffset,
			$this->radius,
			$this->yawLimitMin,
			$this->yawLimitMax,
			$this->audioListener?->value,
			$this->playerEffects,
			$this->aimAssist,
			$this->controlScheme,
			$this->applyInheritedStartingRotation,
			$this->startingRotation
		);
	}
}
