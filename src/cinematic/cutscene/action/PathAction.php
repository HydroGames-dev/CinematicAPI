<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\Cinematic;
use cinematic\cutscene\CutscenePlayer;
use cinematic\path\CameraPath;
use cinematic\path\PathPlayback;
use cinematic\path\PlaybackMode;
use cinematic\util\Json;
use function is_array;
use function max;
use function is_string;

/** Plays a camera path, referenced by name or embedded in the cutscene. */
final class PathAction implements CutsceneAction{

	/** Same lower bound as {@see PathPlayback::speed()}. */
	private const MIN_SPEED = 0.01;

	/**
	 * @throws \InvalidArgumentException if the speed is not positive
	 */
	public function __construct(
		private CameraPath|string $path,
		private PlaybackMode $mode = PlaybackMode::SMOOTH,
		private float $speed = 1.0
	){
		if($speed <= 0){
			throw new \InvalidArgumentException("Path speed must be greater than 0, got $speed");
		}
		$this->speed = max(self::MIN_SPEED, $speed);
	}

	public function getType() : string{
		return "path";
	}

	private function resolve() : ?CameraPath{
		return $this->path instanceof CameraPath ? $this->path : Cinematic::paths()->get($this->path);
	}

	public function execute(CutscenePlayer $playback) : void{
		$path = $this->resolve();
		if($path === null){
			\GlobalLogger::get()->warning("Cutscene \"{$playback->getCutscene()->getName()}\" references unknown path \"" . (is_string($this->path) ? $this->path : "") . "\"");
			return;
		}
		$playback->getCamera()->play(
			(new PathPlayback($path, $this->mode))->speed($this->speed)->clearOnFinish(false)
		);
	}

	public function getDuration() : float{
		$path = $this->resolve();
		return $path === null ? 0.0 : $path->getDuration() / $this->speed;
	}

	public function toArray() : array{
		return [
			"path" => $this->path instanceof CameraPath ? $this->path->toArray() : $this->path,
			"mode" => $this->mode->value,
			"speed" => $this->speed,
		];
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		$raw = $data["path"] ?? null;
		$path = is_array($raw) ? CameraPath::fromArray($raw) : Json::string($raw, "path");
		return new self(
			$path,
			isset($data["mode"]) ? PlaybackMode::fromString(Json::string($data["mode"], "mode")) : PlaybackMode::SMOOTH,
			Json::float($data["speed"] ?? 1.0, "speed")
		);
	}
}
