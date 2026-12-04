<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\camera\Shot;
use cinematic\cutscene\CutscenePlayer;
use cinematic\model\StopReason;

/** Moves the camera to a {@see Shot} (stopping any running model or path). */
final class CameraAction implements CutsceneAction{

	public function __construct(private Shot $shot){}

	public function getType() : string{
		return "camera";
	}

	public function getShot() : Shot{
		return $this->shot;
	}

	public function execute(CutscenePlayer $playback) : void{
		$camera = $playback->getCamera();
		$camera->stop(false, StopReason::REPLACED);
		$camera->set($this->shot);
	}

	public function getDuration() : float{
		return $this->shot->getEaseTime();
	}

	public function toArray() : array{
		return $this->shot->toArray();
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		return new self(Shot::fromArray($data));
	}
}
