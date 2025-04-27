<?php

namespace cinematic;

use cinematic\Loader;
use pocketmine\player\Player;
use pocketmine\Server;
use pocketmine\math\{
	Vector2,
	Vector3
};
use pocketmine\{
	scheduler\ClosureTask,
	scheduler\TaskHandler
};
use pocketmine\{
	block\utils\DyeColor,
	color\Color,
	world\Position,
	utils\SingletonTrait
};
use pocketmine\network\mcpe\{
	protocol\CameraInstructionPacket,
	protocol\CameraPresetsPacket,
	protocol\CameraShakePacket,
};
use pocketmine\network\mcpe\protocol\types\{
	camera\CameraFadeInstruction,
	camera\CameraFadeInstructionColor,
	camera\CameraFadeInstructionTime,
	camera\CameraSetInstruction,
	camera\CameraSetInstructionEase,
	camera\CameraSetInstructionEaseType,
	camera\CameraSetInstructionRotation,
	camera\CameraTargetInstruction
};
use pocketmine\network\mcpe\protocol\types\camera\CameraPreset;
use pocketmine\network\mcpe\protocol\types\hud\{HudElement, HudVisibility};
use pocketmine\network\mcpe\protocol\SetHudPacket;
use pocketmine\player\GameMode;

class CameraAPI{
	use SingletonTrait;

	public TaskHandler|null $timingTask = null;
	public Vector3|null $cameraPosition = null;
	public Player $player;
	public int|float $seconds = 0;
	public array $editorMode = [];

	public function __construct(Player $player){
		$this->player = $player;
		$this->sendAllPresets();
		$this->cameraPosition = Vector3::zero();
	}

	public function sendAllPresets(): void{
		$array = [
			new CameraPreset("minecraft:free", "", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, 0, CameraPreset::AUDIO_LISTENER_TYPE_CAMERA, null, null, null),
			new CameraPreset("minecraft:first_person", "", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, 0, CameraPreset::AUDIO_LISTENER_TYPE_PLAYER, null, null, null),
			new CameraPreset("minecraft:third_person", "", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, 0,CameraPreset::AUDIO_LISTENER_TYPE_PLAYER, null, null, null),
			new CameraPreset("minecraft:third_person_front", "", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, 0, CameraPreset::AUDIO_LISTENER_TYPE_PLAYER, null, null, null),
			new CameraPreset("minecraft:follow_orbit", "", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, 0, CameraPreset::AUDIO_LISTENER_TYPE_PLAYER, null, null, null),
			new CameraPreset("minecraft:fixed_boom", "", null, null, null, null, null, null, null, null, null, null, null, null, null, null, 0, 0, CameraPreset::AUDIO_LISTENER_TYPE_CAMERA, null, null, null),
		];
		if($this->getPlayer()->isConnected()){
			$this->getPlayer()->getNetworkSession()->sendDataPacket(CameraPresetsPacket::create($array));
			Server::getInstance()->getLogger()->info("Sent Camera Presets for: ".$this->getPlayer()->getName());
		}
	}

	/**
	 * Returns the Preset Type via Name
	 * - `free`
	 * - `first_person`
	 * - `third_person`
	 * - `third_person_front`
	 * - `follow_orbit`
	 * - `fixed_boom`
	 */
	public function getPreset(string $name): int{
		$preset = match($name){
			"free", "minecraft:free" => 0,
			"first_person", "minecraft:first_person" => 1,
			"third_person", "minecraft:third_person" => 2,
			"third_person_front", "minecraft:third_person_front" => 3,
			"follow_orbit", "minecraft:follow_orbit" => 4,
			"fixed_boom", "minecraft:fixed_boom" => 5,
			default => 0
		};
		return $preset;
	}

	/**
	 * @return Player
	 */
	public function getPlayer(): Player{
		return $this->player;
	}

	public function getCameraPosition(): ?Vector3{
		return $this->cameraPosition;
	}

	public function convertVector3(Position|Vector3|null $data = null): Vector3|null{
		if($data instanceof Vector3 && !is_null($data)){
			return $data;
		}elseif($data instanceof Position && !is_null($data)){
			return $data->asVector3();
		}else{
			return null;
		}
	}
	
	public function resetCamera(): void {
		if($this->getPlayer()->isConnected()){
			$this->getPlayer()->getNetworkSession()->sendDataPacket(CameraInstructionPacket::create(null, true, null, null, true));
			$this->cameraPosition = Vector3::zero();
			Server::getInstance()->getLogger()->info("Cleared Camera Instruction for: ".$this->getPlayer()->getName());
		}
	}

	
	public function createSetIntruction(
		$preset,
		?CameraSetInstructionEase $ease = null,
		?Vector3 $cameraPosition = null,
		?CameraSetInstructionRotation $rotation = null,
		?Vector3 $facingPosition = null,
		?Vector2 $viewOffset = null,
		?Vector3 $entityOffset = null,
		?bool $default = null
	): CameraSetInstruction {
		return new CameraSetInstruction(
			$preset,
			$ease,
			$cameraPosition,
			$rotation,
			$facingPosition,
			$viewOffset,
			$entityOffset,
			$default
		);
	}

	public function createEase(int|float $type = CameraSetInstructionEaseType::LINEAR, int|float $duration = 0.1): CameraSetInstructionEase {
		return new CameraSetInstructionEase($type, $duration);
	}

	public function createRotation(int|float $pitch = 0, int|float $yaw = 0): CameraSetInstructionRotation {
		return new CameraSetInstructionRotation($pitch, $yaw);
	}

	public function addFacing(
		$preset,
		?Vector3 $comPos = null,
		int|float $easeType = CameraSetInstructionEaseType::LINEAR,
		int|float $durationEase = 0.1,
		Position|Vector3|null $posCameraFixing = null
	): void {
		if($this->getPlayer()->isConnected()){
			$set = $this->createSetIntruction(
				$preset,
				$this->createEase($easeType, $durationEase),
				$this->convertVector3($comPos), // Camera Position
				null,
				$this->convertVector3($posCameraFixing), // Facing Position
				null,
				null,
				null
			);
			$this->getPlayer()->getNetworkSession()->sendDataPacket(CameraInstructionPacket::create($set, null, null, null, null));
			$this->cameraPosition =  $this->convertVector3($comPos);
		}
	}

	public function addRotation(
		$preset,
		?Vector3 $comPos = null,
		int|float $easeType = CameraSetInstructionEaseType::LINEAR,
		int|float $durationEase = 0.1,
		int|float $pitch = 0,
		int|float $yaw = 0
	): void {
		if($this->getPlayer()->isConnected()){
			$set = $this->createSetIntruction(
				$preset,
				$this->createEase($easeType, $durationEase),
				$this->convertVector3($comPos), // Camera Position
				$this->createRotation($pitch, $yaw),
				null,
				null,
				null,
				null
			);
			$this->getPlayer()->getNetworkSession()->sendDataPacket(CameraInstructionPacket::create($set, null, null, null, null));
			$this->cameraPosition = $this->convertVector3($comPos);
		}
	}

	public function setCamera(
		$preset,
		?Vector3 $camPos = null,
		int|float $easeType = CameraSetInstructionEaseType::LINEAR,
		int|float $durationEase = 0.1,
		Position|Vector3|null $posCameraFixing = null,
		int|float $pitch = 0,
		int|float $yaw = 0
	): void {
		if($this->getPlayer()->isConnected()){
			$set = $this->createSetIntruction(
				$preset,
				new CameraSetInstructionEase($easeType, $durationEase),
				$this->convertVector3($camPos), // Camera Position
				new CameraSetInstructionRotation($pitch, $yaw),
				$this->convertVector3($posCameraFixing), // Facing Position
				null,
				null,
				null
			);
			$this->getPlayer()->getNetworkSession()->sendDataPacket(CameraInstructionPacket::create($set, null, null, null, null));
			$this->cameraPosition = $this->convertVector3($camPos);
		}
	}

	public function setTestCamera(
		$preset,
		?Vector3 $camPos = null,
		int|float $easeType = CameraSetInstructionEaseType::LINEAR,
		int|float $durationEase = 0.1,
		Position|Vector3|null $posCameraFixing = null,
		int|float $pitch = 0,
		int|float $yaw = 0,
		?Vector2 $viewOffset,
		?Vector3 $entityOffset,
		?bool $default
	){
		if($this->getPlayer()->isConnected()){
			$set = $this->createSetIntruction(
				$preset,
				new CameraSetInstructionEase($easeType, $durationEase),
				$this->convertVector3($camPos), // Camera Position
				new CameraSetInstructionRotation($pitch, $yaw),
				$this->convertVector3($posCameraFixing), // Facing Position
				$viewOffset,
				$entityOffset,
				$default
			);
			$this->getPlayer()->getNetworkSession()->sendDataPacket(CameraInstructionPacket::create($set, null, null, null, null));
			$this->cameraPosition = $this->convertVector3($camPos);
		}
	}

	public function setCameraTarget(
		?Vector3 $targetCenterOffset = null
	): void {
		if($this->getPlayer()->isConnected()){
			$position = Vector3::zero();
			if(!is_null($targetCenterOffset)){
				$position = $this->convertVector3($targetCenterOffset);
			}
			$target = new CameraTargetInstruction($position, $this->getPlayer()->getId());
			$this->getPlayer()->getNetworkSession()->sendDataPacket(CameraInstructionPacket::create(null, null, null, $target, null));
			$this->cameraPosition =  $position;
		}
	}

	public function addFade(Color|DyeColor|null $color, int|float $fadeInTime = 0.5, int|float $stayTime = 0.5, int|float $fadeOutTime = 0.5): void{
		$colorBlock = false;
		if($color instanceof DyeColor){
			if($color->getDisplayName() === DyeColor::BLACK()->getDisplayName()){
				$red = 0.0;
				$green = 0.0;
				$blue = 0.0;
				$colorBlock = true;
			}
			$color = $color->getRgbValue();
		}
		if(!$colorBlock){
			$red = $color->getR() / 255 * 0.9 + 0.1;
			$green = $color->getG() / 255 * 0.9 + 0.1;
			$blue = $color->getB() / 255 * 0.9 + 0.1;
		}
		$fade = new CameraFadeInstruction(
			new CameraFadeInstructionTime($fadeInTime, $stayTime, $fadeOutTime),
			new CameraFadeInstructionColor($red, $green, $blue)
		);
		$pk = CameraInstructionPacket::create(null, null, $fade, null, null);
		if($this->getPlayer()->isConnected()){
			$this->getPlayer()->getNetworkSession()->sendDataPacket($pk);
		}
	}

	public function addShake(int|float $intensity, int|float $duration, int|float $shakeType = CameraShakePacket::TYPE_ROTATIONAL): void{
		$pk = CameraShakePacket::create($intensity, $duration, $shakeType, CameraShakePacket::ACTION_ADD);
		if($this->getPlayer()->isConnected()){
			$this->getPlayer()->getNetworkSession()->sendDataPacket($pk);
		}
	}

	public function stopShake(): void{
		$pk = CameraShakePacket::create(0, 0, CameraShakePacket::TYPE_ROTATIONAL, CameraShakePacket::ACTION_STOP);
		if($this->getPlayer()->isConnected()){
			$this->getPlayer()->getNetworkSession()->sendDataPacket($pk);
		}
	}

// CutScene Stuff
	public function getTaskHandler(): TaskHandler|null {
		return $this->timingTask;
	}

	public function setTaskHandler(TaskHandler|null $task = null): void{
		$this->timingTask = $task;
	}

	public function isRunning(): bool {
		return !is_null($this->getTaskHandler());
	}
	
	public function startTiming(callable $task, int|float $duration = 20): void {
		$taskHandler = Loader::getInstance()->getScheduler()->scheduleRepeatingTask(new ClosureTask(function () use ($task): void{
			if($this->getPlayer()->isConnected()){
				$task($this, $this->seconds, $this->getPlayer());
				$this->seconds++;
			}else{
				$this->stopRunning();
			}
		}), $duration);
		$this->setTaskHandler($taskHandler);
	}

	public function stopRunning(): bool {
		if(!is_null($this->getTaskHandler())){
			if(!$this->getTaskHandler()->isCancelled()){
				$this->resetCamera();
				$this->getTaskHandler()->cancel();
				$this->setTaskHandler();
				$this->seconds = 0;
				$this->cameraPosition = Vector3::zero();
				Server::getInstance()->getLogger()->info("Stopped Running Task for Camera");
			}
		}
		return !$this->isRunning();
	}

    public function vectorToArray(Vector3 $vector): array {
        return ["x" => $vector->x, "y" => $vector->y, "z" => $vector->z];
    }

    public function arrayToVector(array $array): Vector3 {
        return new Vector3($array["x"], $array["y"], $array["z"]);
    }

    public function hideHud(){
		$pk = SetHudPacket::create([HudElement::PAPER_DOLL, HudElement::ARMOR, HudElement::TOOLTIPS, HudElement::TOUCH_CONTROLS, HudElement::CROSSHAIR, HudElement::HOTBAR, HudElement::HEALTH, HudElement::XP, HudElement::FOOD, HudElement::AIR_BUBBLES, HudElement::HORSE_HEALTH, HudElement::STATUS_EFFECTS, HudElement::ITEM_TEXT], HudVisibility::HIDE);
		$this->getPlayer()->getNetworkSession()->sendDataPacket($pk);
	}

	public function showHud(){
		$packet = SetHudPacket::create([HudElement::PAPER_DOLL, HudElement::ARMOR, HudElement::TOOLTIPS, HudElement::TOUCH_CONTROLS, HudElement::CROSSHAIR, HudElement::HOTBAR, HudElement::HEALTH, HudElement::XP, HudElement::FOOD, HudElement::AIR_BUBBLES, HudElement::HORSE_HEALTH, HudElement::STATUS_EFFECTS, HudElement::ITEM_TEXT], HudVisibility::RESET);
		$this->getPlayer()->getNetworkSession()->sendDataPacket($packet);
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
}