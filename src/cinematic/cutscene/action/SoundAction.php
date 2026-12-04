<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\cutscene\CutscenePlayer;
use cinematic\util\Json;
use pocketmine\network\mcpe\protocol\PlaySoundPacket;
use pocketmine\network\mcpe\protocol\StopSoundPacket;

/**
 * Plays a sound (or music) to the viewer, by its resource pack name, e.g. "random.levelup" or "music.game.creative".
 * The sound is played at the camera so it is always heard at full volume.
 */
final class SoundAction implements CutsceneAction{

	public function __construct(
		private string $sound,
		private float $volume = 1.0,
		private float $pitch = 1.0,
		private bool $stop = false
	){}

	public static function play(string $sound, float $volume = 1.0, float $pitch = 1.0) : self{
		return new self($sound, $volume, $pitch);
	}

	/** Stops a sound, or every sound when $sound is empty. */
	public static function stop(string $sound = "") : self{
		return new self($sound, stop: true);
	}

	public function getType() : string{
		return "sound";
	}

	public function execute(CutscenePlayer $playback) : void{
		$player = $playback->getViewer();
		if($this->stop){
			$player->getNetworkSession()->sendDataPacket(StopSoundPacket::create($this->sound, $this->sound === "", false));
			return;
		}
		$position = $playback->getCamera()->getPosition();
		$player->getNetworkSession()->sendDataPacket(PlaySoundPacket::create(
			$this->sound,
			$position->x,
			$position->y,
			$position->z,
			$this->volume,
			$this->pitch,
			0,
			true,
			null,
			null
		));
	}

	public function getDuration() : float{
		return 0.0;
	}

	public function toArray() : array{
		return $this->stop ? ["sound" => $this->sound, "stop" => true] : ["sound" => $this->sound, "volume" => $this->volume, "pitch" => $this->pitch];
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		return new self(
			Json::string($data["sound"] ?? "", "sound"),
			Json::float($data["volume"] ?? 1.0, "volume"),
			Json::float($data["pitch"] ?? 1.0, "pitch"),
			isset($data["stop"]) && Json::bool($data["stop"], "stop")
		);
	}
}
