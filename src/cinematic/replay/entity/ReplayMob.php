<?php

declare(strict_types=1);

namespace cinematic\replay\entity;

use cinematic\replay\ReplayActor;
use pocketmine\entity\Attribute;
use pocketmine\entity\EntitySizeInfo;
use pocketmine\entity\Living;
use pocketmine\entity\Location;
use pocketmine\network\mcpe\protocol\AddActorPacket;
use pocketmine\network\mcpe\protocol\types\entity\Attribute as NetworkAttribute;
use pocketmine\network\mcpe\protocol\types\entity\PropertySyncData;
use pocketmine\player\Player;
use function array_map;
use function array_values;

/**
 * Ghost of any non-human recorded entity (mobs, projectiles...). It is sent to clients with the recorded network type
 * id, so it looks like the original entity (variants such as sheep colours are not recorded).
 */
final class ReplayMob extends Living implements ReplayEntity{
	use ReplayEntityTrait;

	public function __construct(Location $location, ReplayActor $actor){
		$this->replayActor = $actor;
		parent::__construct($location);
		$this->setNameTag($actor->name);
		$this->setNameTagVisible(false);
		$this->setHasGravity(false);
		$this->setNoClientPredictions();
	}

	public static function getNetworkTypeId() : string{
		return "minecraft:armor_stand"; //unused: the recorded type is sent in sendSpawnPacket()
	}

	public function getName() : string{
		return $this->replayActor->name;
	}

	protected function getInitialSizeInfo() : EntitySizeInfo{
		return new EntitySizeInfo($this->replayActor->height, $this->replayActor->width);
	}

	protected function sendSpawnPacket(Player $player) : void{
		$networkSession = $player->getNetworkSession();
		$networkSession->sendDataPacket(AddActorPacket::create(
			$this->getId(),
			$this->getId(),
			$this->replayActor->entityType,
			$this->getOffsetPosition($this->location->asVector3()),
			$this->getMotion(),
			$this->location->pitch,
			$this->location->yaw,
			$this->location->yaw,
			$this->location->yaw,
			array_map(fn(Attribute $attr) : NetworkAttribute => new NetworkAttribute($attr->getId(), $attr->getMinValue(), $attr->getMaxValue(), $attr->getValue()), array_values($this->attributeMap->getAll())),
			$this->getAllNetworkData(),
			new PropertySyncData([], []),
			[],
			null
		));
		$networkSession->getEntityEventBroadcaster()->onMobArmorChange([$networkSession], $this);
	}
}
