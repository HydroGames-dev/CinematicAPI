<?php

declare(strict_types=1);

namespace cinematic\camera\preset;

use pocketmine\network\mcpe\protocol\types\camera\CameraPreset;

/** Where the client "hears" sounds from while a preset is active. */
enum AudioListener : int{
	case CAMERA = CameraPreset::AUDIO_LISTENER_TYPE_CAMERA;
	case PLAYER = CameraPreset::AUDIO_LISTENER_TYPE_PLAYER;
}
