<?php

declare(strict_types=1);

namespace cinematic\camera;

use cinematic\camera\preset\PresetRegistry;
use pocketmine\player\Player;
use function spl_object_id;

/**
 * Keeps one {@see Camera} per online player and ticks the active ones.
 */
final class CameraManager{

	/**
	 * @var Camera[]
	 * @phpstan-var array<int, Camera>
	 */
	private array $cameras = [];

	public function __construct(private PresetRegistry $presets){}

	public function get(Player $player) : Camera{
		return $this->cameras[spl_object_id($player)] ??= new Camera($player, $this->presets);
	}

	public function has(Player $player) : bool{
		return isset($this->cameras[spl_object_id($player)]);
	}

	/**
	 * Stops everything running on the player's camera and forgets it (called when they leave).
	 */
	public function remove(Player $player) : void{
		$id = spl_object_id($player);
		if(isset($this->cameras[$id])){
			$this->cameras[$id]->close();
			unset($this->cameras[$id]);
		}
	}

	/**
	 * @return Camera[]
	 * @phpstan-return array<int, Camera>
	 */
	public function all() : array{
		return $this->cameras;
	}

	public function tick(float $deltaSeconds) : void{
		foreach($this->cameras as $id => $camera){
			if(!$camera->isOnline()){
				$camera->close();
				unset($this->cameras[$id]);
				continue;
			}
			$camera->tick($deltaSeconds);
		}
	}
}
