<?php

declare(strict_types=1);

namespace cinematic\replay\entity;

use cinematic\replay\Replay;
use cinematic\replay\ReplayActor;
use cinematic\replay\ReplayFrame;
use pocketmine\entity\animation\ArmSwingAnimation;
use pocketmine\entity\animation\DeathAnimation;
use pocketmine\entity\animation\HurtAnimation;
use pocketmine\entity\Entity;
use pocketmine\entity\Human;
use pocketmine\entity\Living;
use pocketmine\event\entity\EntityDamageEvent;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\entity\EntityMetadataCollection;
use pocketmine\network\mcpe\protocol\types\entity\EntityMetadataFlags;
use pocketmine\player\Player;
use function is_array;
use function is_bool;
use function is_float;
use function is_int;
use function is_string;
use function spl_object_id;

/**
 * Shared behaviour of the replay ghost entities.
 *
 * @phpstan-require-extends Living
 */
trait ReplayEntityTrait{

	private ReplayActor $replayActor;

	/**
	 * @var Player[]
	 * @phpstan-var array<int, Player>
	 */
	private array $allowedViewers = [];

	private bool $replayOnFire = false;

	public function getReplayActor() : ReplayActor{
		return $this->replayActor;
	}

	public function allowViewer(Player $player) : void{
		$this->allowedViewers[spl_object_id($player)] = $player;
		$this->spawnTo($player);
	}

	public function disallowViewer(Player $player) : void{
		unset($this->allowedViewers[spl_object_id($player)]);
		$this->despawnFrom($player);
	}

	public function spawnTo(Player $player) : void{
		if(isset($this->allowedViewers[spl_object_id($player)]) && $player->isConnected()){
			parent::spawnTo($player);
		}
	}

	public function canSaveWithChunk() : bool{
		return false;
	}

	public function attack(EntityDamageEvent $source) : void{
		$source->cancel();
	}

	public function isFireProof() : bool{
		return true;
	}

	public function canBeCollidedWith() : bool{
		return false;
	}

	public function canCollideWith(Entity $entity) : bool{
		return false;
	}

	protected function checkBlockIntersections() : void{
		//ghosts don't trigger blocks (pressure plates, fire, portals...)
	}

	public function onUpdate(int $currentTick) : bool{
		if($this->closed){
			return false;
		}
		//only the base tick: syncs metadata changes to viewers. No physics, breathing, hunger or effects.
		Entity::entityBaseTick(1);
		return true;
	}

	protected function syncNetworkData(EntityMetadataCollection $properties) : void{
		parent::syncNetworkData($properties);
		$properties->setGenericFlag(EntityMetadataFlags::ONFIRE, $this->replayOnFire);
	}

	public function replayMove(Vector3 $position, float $yaw, float $pitch, bool $teleport = false) : void{
		if($this->closed){
			return;
		}
		$this->setPositionAndRotation($position, $yaw, $pitch);
		$this->updateMovement($teleport);
	}

	public function applyReplayState(array $state, Replay $replay) : void{
		foreach($state as $key => $value){
			switch($key){
				case "name_tag":
					if(is_string($value)){
						$this->setNameTag($value);
						$this->setNameTagAlwaysVisible($value !== "");
					}
					break;
				case "invisible":
					if(is_bool($value)){
						$this->setInvisible($value);
					}
					break;
				case "on_fire":
					if(is_bool($value)){
						$this->replayOnFire = $value;
						$this->networkPropertiesDirty = true;
					}
					break;
				case "scale":
					if((is_float($value) || is_int($value)) && $value > 0){
						$this->setScale((float) $value);
					}
					break;
				case "sneaking":
					if(is_bool($value)){
						$this->setSneaking($value);
					}
					break;
				case "sprinting":
					if(is_bool($value)){
						$this->setSprinting($value);
					}
					break;
				case "swimming":
					if(is_bool($value)){
						$this->setSwimming($value);
					}
					break;
				case "gliding":
					if(is_bool($value)){
						$this->setGliding($value);
					}
					break;
				case "armor":
					if(is_array($value)){
						$armor = $this->getArmorInventory();
						$armor->setHelmet($replay->getItem(is_int($value[0] ?? null) ? $value[0] : -1));
						$armor->setChestplate($replay->getItem(is_int($value[1] ?? null) ? $value[1] : -1));
						$armor->setLeggings($replay->getItem(is_int($value[2] ?? null) ? $value[2] : -1));
						$armor->setBoots($replay->getItem(is_int($value[3] ?? null) ? $value[3] : -1));
					}
					break;
				case "hand":
					if(is_int($value) && $this instanceof Human){
						$this->getInventory()->setItemInHand($replay->getItem($value));
					}
					break;
				case "offhand":
					if(is_int($value) && $this instanceof Human){
						$this->getOffHandInventory()->setItem(0, $replay->getItem($value));
					}
					break;
			}
		}
		$this->scheduleUpdate();
	}

	public function playReplayEvent(string $type) : void{
		switch($type){
			case ReplayFrame::EVENT_SWING:
				$this->broadcastAnimation(new ArmSwingAnimation($this));
				break;
			case ReplayFrame::EVENT_HURT:
				$this->broadcastAnimation(new HurtAnimation($this));
				break;
			case ReplayFrame::EVENT_DEATH:
				$this->broadcastAnimation(new DeathAnimation($this));
				break;
		}
	}
}
