<?php

namespace cinematic;

use pocketmine\entity\Attribute;
use pocketmine\entity\AttributeMap;
use pocketmine\entity\Entity;
use pocketmine\entity\Location;
use pocketmine\network\mcpe\protocol\AddActorPacket;
use pocketmine\network\mcpe\protocol\MoveActorAbsolutePacket;
use pocketmine\network\mcpe\protocol\RemoveActorPacket;
use pocketmine\network\mcpe\protocol\SetActorDataPacket;
use pocketmine\network\mcpe\protocol\types\entity\Attribute as NetworkAttribute;
use pocketmine\network\mcpe\protocol\types\entity\EntityIds;
use pocketmine\network\mcpe\protocol\types\entity\EntityMetadataCollection;
use pocketmine\network\mcpe\protocol\types\entity\EntityMetadataFlags;
use pocketmine\network\mcpe\protocol\types\entity\EntityMetadataProperties;
use pocketmine\network\mcpe\protocol\types\entity\PropertySyncData;
use pocketmine\player\Player;
use cinematic\Waypoint;

class CameraEntity{

    protected int $entityId;
    protected EntityMetadataCollection $networkProperties;
    protected AttributeMap $attributeMap;
    protected string $nameTag = "";
	protected ?Waypoint $waypoint;
    public Location $location;

    public function __construct(Location $location, ?Waypoint $waypoint) {
        $this->location = $location;
        $this->entityId = Entity::nextRuntimeId();
        $this->networkProperties = new EntityMetadataCollection();
        $this->attributeMap = new AttributeMap();
		$this->waypoint = $waypoint;
    }

	public function getWaypointId(): ?int { return $this->waypoint->getId(); }
    public function getWaypoint(): ?Waypoint { return $this->waypoint; }
    public function getId(): int { return $this->entityId; }
    public function getNameTag(): string { return $this->nameTag; }
    public function setNameTag(string $nameTag): void { $this->nameTag = $nameTag; }
    public function getLocation(): Location { return $this->location; }

	public function spawnTo(Player $player): void{
        if(!$player->isConnected()) return;
        $pk = new AddActorPacket();
        $pk->actorRuntimeId = $this->getId();
        $pk->actorUniqueId = $this->getId();
        $pk->type = EntityIds::VEX;
        $pk->position =  $this->location->asVector3();
        $pk->pitch = $this->location->pitch;
        $pk->yaw = $this->location->yaw;
        $pk->headYaw = $this->location->yaw;
        $pk->bodyYaw = $this->location->yaw;
        $pk->attributes = array_map(function(Attribute $attr) : NetworkAttribute{
            return new NetworkAttribute($attr->getId(), $attr->getMinValue(), $attr->getMaxValue(), $attr->getValue(), $attr->getDefaultValue(), []);
        }, $this->attributeMap->getAll());
        $pk->metadata = $this->networkProperties->getAll();
        $pk->syncedProperties = new PropertySyncData([], []);
        $pk->links = [];
        $player->getNetworkSession()->sendDataPacket($pk);
        $this->syncData();
    }

    /**
     * @param float $yaw
     * @param float $pitch
     * @return void
     */
    public function updateRotation(float $yaw, float $pitch): void{
        $this->location = Location::fromObject($this->location->asVector3(), $this->location->getWorld(), $yaw, $pitch);
    }

    public function sendMovementTo(Player $player): void{
        if(!$player->isConnected()) return;
        $player->getNetworkSession()->sendDataPacket(MoveActorAbsolutePacket::create(
            $this->getId(),
            $this->location->asVector3(),
            $this->location->pitch,
            $this->location->yaw,
            $this->location->yaw,
            MoveActorAbsolutePacket::FLAG_FORCE_MOVE_LOCAL_ENTITY
        ));
        $this->location = Location::fromObject(
            $this->location->asVector3(), $this->location->getWorld(), $this->location->yaw, $this->location->pitch
        );
    }

    /**
     * @param Player $player
     * @return void
     */
    public function sendData(Player $player): void{
        if(!$player->isConnected()) return;
        $properties = $this->networkProperties->getAll();
        ksort($properties, SORT_NUMERIC);
        $player->getNetworkSession()->sendDataPacket(SetActorDataPacket::create(
            $this->getId(), $properties, new PropertySyncData([], []), 0
        ));
    }

    /**
     * @param Player $player
     * @return void
     */
    public function removeFrom(Player $player): void{
        if(!$player->isConnected()) return;
        $player->getNetworkSession()->sendDataPacket(RemoveActorPacket::create($this->getId()));
    }

    public function setMetaNameTag(string $name): void {
        $this->networkProperties->setString(EntityMetadataProperties::NAMETAG, $name);
    }

    /**
     * @param EntityMetadataCollection $properties
     * @return void
     */
    protected function syncNetworkData(EntityMetadataCollection $properties) : void{
        $properties->setByte(EntityMetadataProperties::ALWAYS_SHOW_NAMETAG, true);
        $properties->setFloat(EntityMetadataProperties::BOUNDING_BOX_HEIGHT, 0.3);
        $properties->setFloat(EntityMetadataProperties::BOUNDING_BOX_WIDTH, 0.3);
        $properties->setFloat(EntityMetadataProperties::SCALE, 1);
        $properties->setLong(EntityMetadataProperties::LEAD_HOLDER_EID, -1);
        $properties->setLong(EntityMetadataProperties::OWNER_EID, $this->ownerId ?? -1);
        $properties->setLong(EntityMetadataProperties::TARGET_EID, $this->targetId ?? 0);
        $properties->setString(EntityMetadataProperties::NAMETAG, $this->nameTag);
        $properties->setGenericFlag(EntityMetadataFlags::AFFECTED_BY_GRAVITY, false);
        $properties->setGenericFlag(EntityMetadataFlags::CAN_CLIMB, false);
        $properties->setGenericFlag(EntityMetadataFlags::CAN_SHOW_NAMETAG, true);
        $properties->setGenericFlag(EntityMetadataFlags::HAS_COLLISION, false);
        $properties->setGenericFlag(EntityMetadataFlags::NO_AI, true);
        $properties->setGenericFlag(EntityMetadataFlags::INVISIBLE, false);
        $properties->setGenericFlag(EntityMetadataFlags::SILENT, true);
        $properties->setGenericFlag(EntityMetadataFlags::ONFIRE, false);
        $properties->setGenericFlag(EntityMetadataFlags::WALLCLIMBING, false);
    }

    public function syncData(): void{
        $this->syncNetworkData($this->networkProperties);
    }
}