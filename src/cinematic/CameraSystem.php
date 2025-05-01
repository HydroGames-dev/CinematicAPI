<?php

namespace cinematic;

use cinematic\Loader;
use pocketmine\entity\Location;
use pocketmine\player\GameMode;
use pocketmine\player\Player;
use cinematic\Waypoint;
use cinematic\CameraAPI;
use cinematic\CameraEntity;
use pocketmine\math\{
	Vector2,
	Vector3
};
use pocketmine\utils\SingletonTrait;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstructionEaseType;

class CameraSystem{
	use SingletonTrait;

	public CameraAPI $api = null;
	public Player $player;

	/** @var ?CameraEntity */
	public ?CameraEntity $cameraEntity = null;

	/** @var Waypoint[] */
	public array $waypoints = [];
	public array $cinematics = [];
	public array $cinematicWaypoints = [];
	public array $editorMode = [];


	public function __construct(Player $player, ?CameraAPI $api = null){
		$this->player = $player;
		$this->api = $api;
	}

	public function getPlayer(): Player{
		return $this->player;
	}

	public function resetEditorState(): void {
        $this->getPlayer()->getInventory()->clearAll();
        $this->getPlayer()->getArmorInventory()->clearAll();
        $this->getPlayer()->getCursorInventory()->clearAll();
        $this->getPlayer()->getOffHandInventory()->clearAll();
        $this->getPlayer()->setFlying(false);
        $this->getPlayer()->setAllowFlight(false);
        $this->getPlayer()->setHasBlockCollision(true);
        $this->getPlayer()->setGamemode(GameMode::SURVIVAL());
    }

    public function setInEditor(bool $inEditor): void{
        $uuid = $this->getPlayer()->getUniqueId()->toString();
        $this->editorMode[$uuid] = $inEditor;
        if (!$inEditor) {
            $this->resetEditorState($this->getPlayer());
            return;
        }
        $status = $this->editorMode[$uuid] ? "§aenabled ✅" : "§cdisabled ❌";
        $this->getPlayer()->sendMessage("§8[§bCinematic§8] 🎥 §7Editor Mode has been {$status}!");
        $this->getPlayer()->setFlying(true);
        $this->getPlayer()->setAllowFlight(true);
        $this->getPlayer()->setHasBlockCollision(false);
        $this->getPlayer()->setGamemode(GameMode::CREATIVE());
    }

	public function spawnCameraEntity(
		int|float $duration = 0.2,
		int|float $easing = CameraSetInstructionEaseType::LINEAR
	): void {
		$uuid = $this->getPlayer()->getUniqueId()->toString();
		if(!isset($this->cinematics[$uuid])){
			return;
		}
		$position = $this->getPlayer()->getPosition()->asVector3();
		$facingAt = $this->getPlayer()->getDirectionVector();
		$yaw = $this->getPlayer()->getLocation()->getYaw();
		$pitch = $this->getPlayer()->getLocation()->getPitch();
		$waypointId = $this->addWaypoint(
			$position,
			$yaw,
			$pitch,
			$duration,
			$easing
		);
		$this->cameraEntity = new CameraEntity(
			Location::fromObject($position, $this->getPlayer()->getWorld(), $yaw, $pitch), $waypointId
		);
		$this->cameraEntity->spawnTo($this->getPlayer());
		$this->cameraEntity->sendMovementTo($this->getPlayer());
		$this->cinematics[$uuid]["waypoints"][$waypointId->getId()] = [
			"pos" => $position,
			"easing" => $easing,
			"duration" => $duration,
			"facingAt" => $facingAt,
			"yaw" => $yaw,
			"pitch" => $pitch,
		];
		$this->cinematicWaypoints[$uuid] = $this->waypoints;
		$this->getPlayer()->sendMessage(
			"§8[§bCinematic§8] §bWaypoint ID: §e{$waypointId->getId()}§r §badded§r'!\n".
			"➝ §3Location: §r§a" . $position->__toString() . "\n".
			"➝ §Facing: §r§b" . $facingAt->__toString()
		);
	}

	public function addWaypoint(
		Vector3 $position,
		float $yaw = 0.0,
		float $pitch = 0.0,
		float $easeTime = 1.0,
		int $easeType = 0
	): Waypoint {
        $waypoint = new Waypoint(
            id: uniqid(),
            name: "Waypoint #" . count($this->waypoints) + 1,
            position: $position,
            yaw: $yaw,
            pitch: $pitch,
            duration: $easeTime,
            easeType: $easeType
        );
        $this->waypoints[] = $waypoint;
        return $waypoint;
	}

	public function removeWaypoint(string $id): bool {
        foreach($this->waypoints as $key => $waypoint){
            if($waypoint->id === $id){
                unset($this->waypoints[$key]);
                $this->waypoints = array_values($this->waypoints);
                return true;
				$this->getPlayer()->sendMessage("❌ waypoint {$id} removed.");
            }
        }
        return false;
    }

	public function reorderWaypoints(array $newOrder): void {
        $newWaypoints = [];
        foreach($newOrder as $index){
            if(isset($this->waypoints[$index])){
                $newWaypoints[] = $this->waypoints[$index];
            }
        }
        $this->waypoints = $newWaypoints;
    }

	public function moveWaypoint(string $id, int $newIndex): void {
		foreach($this->waypoints as $index => $waypoint){
			if($waypoint->id === $id){
				array_splice($this->waypoints, $index, 1);
				array_splice($this->waypoints, $newIndex, 0, [$waypoint]);
				return;
			}
		}
	}

	public function renameWaypoint(string $id, string $newName): bool {
        foreach($this->waypoints as $waypoint){
            if($waypoint->id === $id){
                $waypoint->name = $newName;
                return true;
            }
        }
        return false;
    }

	public function getWaypoint(string $id): ?Waypoint {
		foreach($this->waypoints as $waypoint){
			if($waypoint->id === $id){
				return $waypoint;
			}
		}
		return null;
	}

	public function clearWaypoints(): void {
		$this->waypoints = [];
	}

	public function saveWaypoints(string $fileName): void {
		$data = array_map(fn(Waypoint $wp) => $wp->toArray(), $this->waypoints);
		@file_put_contents(Loader::getInstance()->getDataFolder() . "cameras/{$fileName}.json", json_encode($data, JSON_PRETTY_PRINT));
	}

	public function loadWaypoints(string $fileName): void {
		$path = Loader::getInstance()->getDataFolder() . "cameras/{$fileName}.json";
		if(!file_exists($path)){
			$this->getPlayer()->sendMessage("§cCinematic file not found!");
			return;
		}
		$data = json_decode(file_get_contents($path), true);
		$this->waypoints = array_map(fn(array $w) => Waypoint::fromArray($w), $data);
	}

	public function playCinematic(bool $loop = false): void {
		$player = $this->getPlayer();
		/** @var CameraAPI */
		$api = $this->api;
		if(empty($this->waypoints)){
			$player->sendMessage("§cNo waypoints available to play!");
			$this->api->resetCamera($player);
			return;
		}
		if(count($this->waypoints) < 2){
			$player->sendMessage("§cYou need at least 2 waypoints to start cinematic!");
            return;
        }
		$index = 0;
		$api->startTiming(function(CameraAPI $api, int $seconds, Player $player) use (&$index, $loop){
			if(!isset($api->waypoints[$index])){
				if($loop){
					$index = 0;
				}else{
					$api->stopRunning();
					return;
				}
			}
			$current = $api->waypoints[$index] ?? null;
			if($current instanceof Waypoint){
				$api->setCamera(
					$api->getPreset("free"),
					$current->position,
					$current->easeType,
					$current->duration,
					null,
					$current->pitch,
					$current->yaw
				);
				$index++;
			}else{
				$api->stopRunning();
				$api->resetCamera();
			}
		}, 20 * 5);
	}
}