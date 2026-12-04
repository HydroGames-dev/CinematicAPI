<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\cutscene\CutscenePlayer;
use cinematic\util\Json;
use pocketmine\math\Vector3;
use pocketmine\world\Position;
use function is_string;

/**
 * Teleports the viewer (their body, not the camera). Useful to load the chunks around the next shot,
 * or to place the player somewhere at the end of the cutscene (set restorePosition(false) in that case).
 */
final class TeleportAction implements CutsceneAction{

	public function __construct(
		private Vector3 $position,
		private ?float $yaw = null,
		private ?float $pitch = null,
		private ?string $world = null
	){}

	public function getType() : string{
		return "teleport";
	}

	public function execute(CutscenePlayer $playback) : void{
		$player = $playback->getViewer();
		$target = $this->position;
		if($this->world !== null){
			$worldManager = $player->getServer()->getWorldManager();
			if(!$worldManager->isWorldLoaded($this->world)){
				$worldManager->loadWorld($this->world);
			}
			$world = $worldManager->getWorldByName($this->world);
			if($world === null){
				\GlobalLogger::get()->warning("Cutscene teleport: unknown world \"{$this->world}\"");
				return;
			}
			$target = Position::fromObject($this->position, $world);
		}
		$player->teleport($target, $this->yaw, $this->pitch);
	}

	public function getDuration() : float{
		return 0.0;
	}

	public function toArray() : array{
		$data = ["position" => Json::fromVector3($this->position)];
		if($this->yaw !== null){
			$data["yaw"] = $this->yaw;
		}
		if($this->pitch !== null){
			$data["pitch"] = $this->pitch;
		}
		if($this->world !== null){
			$data["world"] = $this->world;
		}
		return $data;
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		return new self(
			Json::toVector3($data["position"] ?? null, "position"),
			Json::floatOrNull($data["yaw"] ?? null, "yaw"),
			Json::floatOrNull($data["pitch"] ?? null, "pitch"),
			is_string($data["world"] ?? null) ? $data["world"] : null
		);
	}
}
