<?php

declare(strict_types=1);

namespace cinematic\replay;

use cinematic\util\Json;
use pocketmine\entity\InvalidSkinException;
use pocketmine\entity\Skin;
use function base64_decode;
use function base64_encode;
use function round;
use function str_repeat;

/**
 * Something that appears in a replay: a player, a human NPC or another entity.
 */
final class ReplayActor{

	public const KIND_PLAYER = "player";
	public const KIND_HUMAN = "human";
	public const KIND_ENTITY = "entity";

	/**
	 * @param string      $kind       one of the KIND_* constants
	 * @param string      $entityType network type id, e.g. "minecraft:zombie"
	 * @param mixed[]|null $skin      {"id", "data", "cape", "geometryName", "geometry"}, data/cape base64 encoded
	 */
	public function __construct(
		public readonly int $id,
		public readonly string $kind,
		public readonly string $entityType,
		public readonly string $name,
		public readonly float $width,
		public readonly float $height,
		private ?array $skin = null
	){}

	public function isHuman() : bool{
		return $this->kind === self::KIND_PLAYER || $this->kind === self::KIND_HUMAN;
	}

	/**
	 * @return string[]
	 * @phpstan-return array{id: string, data: string, cape: string, geometryName: string, geometry: string}
	 */
	public static function encodeSkin(Skin $skin) : array{
		return [
			"id" => $skin->getSkinId(),
			"data" => base64_encode($skin->getSkinData()),
			"cape" => base64_encode($skin->getCapeData()),
			"geometryName" => $skin->getGeometryName(),
			"geometry" => $skin->getGeometryData()
		];
	}

	/**
	 * The recorded skin, or a plain one if the skin is missing or no longer valid.
	 */
	public function createSkin() : Skin{
		if($this->skin !== null){
			try{
				$data = base64_decode(Json::string($this->skin["data"] ?? "", "skin.data"), true);
				$cape = base64_decode(Json::string($this->skin["cape"] ?? "", "skin.cape"), true);
				if($data !== false && $cape !== false){
					return new Skin(
						Json::string($this->skin["id"] ?? "replay", "skin.id"),
						$data,
						$cape,
						Json::string($this->skin["geometryName"] ?? "", "skin.geometryName"),
						Json::string($this->skin["geometry"] ?? "", "skin.geometry")
					);
				}
			}catch(InvalidSkinException|\InvalidArgumentException){
				//fall through to the default skin
			}
		}
		return self::defaultSkin();
	}

	public static function defaultSkin() : Skin{
		//a plain grey 64x64 skin
		return new Skin("CinematicAPI_Replay", str_repeat("\x80\x80\x80\xff", 64 * 64), "", "geometry.humanoid.custom");
	}

	/**
	 * @return mixed[]
	 */
	public function toArray(bool $includeSkin = true) : array{
		$data = [
			"id" => $this->id,
			"kind" => $this->kind,
			"type" => $this->entityType,
			"name" => $this->name,
			"width" => round($this->width, 3),
			"height" => round($this->height, 3),
		];
		if($includeSkin && $this->skin !== null){
			$data["skin"] = $this->skin;
		}
		return $data;
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		return new self(
			Json::int($data["id"] ?? null, "actor.id"),
			Json::string($data["kind"] ?? self::KIND_ENTITY, "actor.kind"),
			Json::string($data["type"] ?? "minecraft:armor_stand", "actor.type"),
			Json::string($data["name"] ?? "", "actor.name"),
			Json::float($data["width"] ?? 0.6, "actor.width"),
			Json::float($data["height"] ?? 1.8, "actor.height"),
			isset($data["skin"]) ? Json::array($data["skin"], "actor.skin") : null
		);
	}
}
