<?php

declare(strict_types=1);

namespace cinematic;

use cinematic\camera\Camera;
use cinematic\camera\Ease;
use cinematic\camera\Shot;
use cinematic\camera\ShakeType;
use cinematic\math\Rotation;
use pocketmine\block\utils\DyeColor;
use pocketmine\color\Color;
use pocketmine\math\Vector2;
use pocketmine\math\Vector3;
use pocketmine\player\Player;
use pocketmine\scheduler\ClosureTask;
use pocketmine\scheduler\TaskHandler;
use pocketmine\world\Position;
use function is_int;

/**
 * Compatibility layer for plugins written for CinematicAPI 1.x. Every method forwards to the new {@see Camera}.
 *
 * @deprecated use {@see Cinematic::camera()} instead. See the wiki page "Migrating from 1.x".
 */
final class CameraAPI{

	/** @phpstan-var TaskHandler<ClosureTask>|null */
	private ?TaskHandler $timingTask = null;
	private int $seconds = 0;

	public function __construct(private Player $player){}

	private function camera() : Camera{
		return Cinematic::camera($this->player);
	}

	public function getPlayer() : Player{
		return $this->player;
	}

	public function sendAllPresets() : void{
		$this->camera()->sendPresets();
	}

	public function getPreset(string $name) : int{
		return Cinematic::presets()->getIndex($name);
	}

	public function getCameraPosition() : Vector3{
		return $this->camera()->getPosition();
	}

	public function convertVector3(Position|Vector3|null $data = null) : ?Vector3{
		return $data?->asVector3();
	}

	public function resetCamera() : void{
		$this->camera()->clear();
	}

	private static function presetName(int|string $preset) : string{
		if(is_int($preset)){
			return Cinematic::presets()->getByIndex($preset)?->getName() ?? "minecraft:free";
		}
		return $preset;
	}

	/**
	 * @param int|string $preset preset index or name
	 */
	public function setCamera(int|string $preset, ?Vector3 $camPos = null, int|float $easeType = 0, int|float $durationEase = 0.1, Position|Vector3|null $posCameraFixing = null, int|float $pitch = 0, int|float $yaw = 0) : void{
		$shot = Shot::preset(self::presetName($preset))
			->position($camPos)
			->withRotation(new Rotation((float) $yaw, (float) $pitch))
			->lookAt($posCameraFixing?->asVector3())
			->ease(Ease::fromOrdinal((int) $easeType), (float) $durationEase);
		$this->camera()->set($shot);
	}

	public function addFacing(int|string $preset, ?Vector3 $comPos = null, int|float $easeType = 0, int|float $durationEase = 0.1, Position|Vector3|null $posCameraFixing = null) : void{
		$this->camera()->set(Shot::preset(self::presetName($preset))
			->position($comPos)
			->lookAt($posCameraFixing?->asVector3())
			->ease(Ease::fromOrdinal((int) $easeType), (float) $durationEase));
	}

	public function addRotation(int|string $preset, ?Vector3 $comPos = null, int|float $easeType = 0, int|float $durationEase = 0.1, int|float $pitch = 0, int|float $yaw = 0) : void{
		$this->camera()->set(Shot::preset(self::presetName($preset))
			->position($comPos)
			->rotation((float) $yaw, (float) $pitch)
			->ease(Ease::fromOrdinal((int) $easeType), (float) $durationEase));
	}

	public function setTestCamera(int|string $preset, ?Vector3 $camPos = null, int|float $easeType = 0, int|float $durationEase = 0.1, Position|Vector3|null $posCameraFixing = null, int|float $pitch = 0, int|float $yaw = 0, ?Vector2 $viewOffset = null, ?Vector3 $entityOffset = null, ?bool $default = false) : void{
		$shot = Shot::preset(self::presetName($preset))
			->position($camPos)
			->withRotation(new Rotation((float) $yaw, (float) $pitch))
			->lookAt($posCameraFixing?->asVector3())
			->ease(Ease::fromOrdinal((int) $easeType), (float) $durationEase)
			->asDefault($default ?? false);
		if($viewOffset !== null){
			$shot = $shot->viewOffset($viewOffset->x, $viewOffset->y);
		}
		if($entityOffset !== null){
			$shot = $shot->entityOffset($entityOffset);
		}
		$this->camera()->set($shot);
	}

	public function setCameraTarget(?Vector3 $targetCenterOffset = null) : void{
		$this->camera()->targetEntity($this->player, $targetCenterOffset);
	}

	public function addFade(Color|DyeColor|null $color, int|float $fadeInTime = 0.5, int|float $stayTime = 1.0, int|float $fadeOutTime = 0.5) : void{
		$this->camera()->fade($color, (float) $fadeInTime, (float) $stayTime, (float) $fadeOutTime);
	}

	public function addShake(int|float $intensity = 0.2, int|float $duration = 1.0, int|float $shakeType = 1) : void{
		$this->camera()->shake((float) $intensity, (float) $duration, (int) $shakeType === ShakeType::POSITIONAL->value ? ShakeType::POSITIONAL : ShakeType::ROTATIONAL);
	}

	public function stopShake() : void{
		$this->camera()->stopShake();
	}

	/** @phpstan-return TaskHandler<ClosureTask>|null */
	public function getTaskHandler() : ?TaskHandler{
		return $this->timingTask;
	}

	/** @phpstan-param TaskHandler<ClosureTask>|null $task */
	public function setTaskHandler(?TaskHandler $task = null) : void{
		$this->timingTask = $task;
	}

	public function isRunning() : bool{
		return $this->timingTask !== null;
	}

	/**
	 * Calls $task($this, $secondsElapsed, $player) every $duration ticks until {@see CameraAPI::stopRunning()}.
	 *
	 * @deprecated build a {@see \cinematic\cutscene\Cutscene} instead
	 */
	public function startTiming(callable $task, int|float $duration = 20) : void{
		$this->stopRunning();
		$this->timingTask = Cinematic::plugin()->getScheduler()->scheduleRepeatingTask(new ClosureTask(function() use ($task) : void{
			if($this->player->isConnected()){
				$task($this, $this->seconds, $this->player);
				$this->seconds++;
			}else{
				$this->stopRunning();
			}
		}), (int) $duration);
	}

	public function stopRunning() : bool{
		if($this->timingTask !== null){
			$this->timingTask->cancel();
			$this->timingTask = null;
			$this->seconds = 0;
			if($this->player->isConnected()){
				$this->resetCamera();
			}
		}
		return true;
	}

	public function hideHud() : void{
		$this->camera()->hideHud();
	}

	public function showHud() : void{
		$this->camera()->showHud();
	}
}
