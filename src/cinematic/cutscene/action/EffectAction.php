<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\camera\Ease;
use cinematic\camera\Hud;
use cinematic\camera\ShakeType;
use cinematic\cutscene\CutscenePlayer;
use cinematic\util\Colors;
use cinematic\util\Json;
use pocketmine\color\Color;
use pocketmine\network\mcpe\protocol\types\hud\HudElement;
use function array_map;
use function array_values;
use function count;
use function strtolower;

/**
 * Screen effects: fade, shake, field of view, HUD visibility and camera clear.
 * Create them with the static constructors, e.g. `EffectAction::fade("black", 0.5, 1, 0.5)`.
 */
final class EffectAction implements CutsceneAction{

	/**
	 * @param mixed[] $data
	 */
	private function __construct(private string $effect, private array $data){}

	public static function fade(Color|string|null $color = null, float $fadeIn = 0.5, float $stay = 0.5, float $fadeOut = 0.5) : self{
		$hex = Colors::toHex(Colors::parse($color));
		return new self("fade", ["color" => $hex, "fadeIn" => $fadeIn, "stay" => $stay, "fadeOut" => $fadeOut]);
	}

	public static function shake(float $intensity = 0.5, float $duration = 1.0, ShakeType $type = ShakeType::ROTATIONAL) : self{
		return new self("shake", ["intensity" => $intensity, "duration" => $duration, "shakeType" => $type->getName()]);
	}

	public static function stopShake() : self{
		return new self("stop_shake", []);
	}

	public static function fov(float $fov, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		return new self("fov", ["fov" => $fov, "duration" => $duration, "ease" => $ease->value]);
	}

	public static function resetFov(float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		return new self("fov", ["reset" => true, "duration" => $duration, "ease" => $ease->value]);
	}

	/**
	 * @param HudElement[] $elements empty = all (cinematic set when hiding)
	 */
	public static function hud(bool $visible, array $elements = []) : self{
		return new self("hud", ["visible" => $visible, "elements" => array_values(array_map(fn(HudElement $e) => strtolower($e->name), $elements))]);
	}

	/** Returns the view to the player's own eyes (stops models and paths). */
	public static function clear() : self{
		return new self("clear", []);
	}

	public function getType() : string{
		return $this->effect;
	}

	public function execute(CutscenePlayer $playback) : void{
		$camera = $playback->getCamera();
		$d = $this->data;
		switch($this->effect){
			case "fade":
				$camera->fade(Json::string($d["color"] ?? "#000000", "color"), Json::float($d["fadeIn"] ?? 0.5, "fadeIn"), Json::float($d["stay"] ?? 0.5, "stay"), Json::float($d["fadeOut"] ?? 0.5, "fadeOut"));
				break;
			case "shake":
				$camera->shake(Json::float($d["intensity"] ?? 0.5, "intensity"), Json::float($d["duration"] ?? 1.0, "duration"), ShakeType::fromString(Json::string($d["shakeType"] ?? "rotational", "shakeType")));
				break;
			case "stop_shake":
				$camera->stopShake();
				break;
			case "fov":
				$ease = Ease::fromString(Json::string($d["ease"] ?? "linear", "ease"));
				$duration = Json::float($d["duration"] ?? 0.0, "duration");
				if(isset($d["reset"]) && Json::bool($d["reset"], "reset")){
					$camera->resetFov($duration, $ease);
				}else{
					$camera->fov(Json::float($d["fov"] ?? 70.0, "fov"), $duration, $ease);
				}
				break;
			case "hud":
				$elements = array_map(fn($name) => Hud::fromString(Json::string($name, "elements")), Json::array($d["elements"] ?? [], "elements"));
				if(Json::bool($d["visible"] ?? true, "visible")){
					$camera->showHud(...$elements);
				}else{
					$camera->hideHud(...$elements);
				}
				break;
			case "clear":
				$camera->stop(true);
				break;
		}
	}

	public function getDuration() : float{
		return match($this->effect){
			"fade" => Json::float($this->data["fadeIn"] ?? 0.5) + Json::float($this->data["stay"] ?? 0.5) + Json::float($this->data["fadeOut"] ?? 0.5),
			"shake", "fov" => Json::float($this->data["duration"] ?? 0.0),
			default => 0.0
		};
	}

	public function toArray() : array{
		return $this->data;
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(string $type, array $data) : self{
		$self = new self($type, $data);
		//validate eagerly so broken files are reported when loading, not mid-cutscene
		if($type === "fade"){
			Colors::parse(Json::string($data["color"] ?? "#000000", "color"));
			self::validateNumbers($data, "fadeIn", "stay", "fadeOut");
		}elseif($type === "shake"){
			ShakeType::fromString(Json::string($data["shakeType"] ?? "rotational", "shakeType"));
			self::validateNumbers($data, "intensity", "duration");
		}elseif($type === "fov"){
			Ease::fromString(Json::string($data["ease"] ?? "linear", "ease"));
			self::validateNumbers($data, "fov", "duration");
			if(isset($data["reset"])){
				Json::bool($data["reset"], "reset");
			}
		}elseif($type === "hud" && count(Json::array($data["elements"] ?? [], "elements")) > 0){
			foreach(Json::array($data["elements"], "elements") as $name){
				Hud::fromString(Json::string($name, "elements"));
			}
		}
		return $self;
	}

	/**
	 * @param mixed[] $data
	 * @throws \InvalidArgumentException if a present value is not a number >= 0
	 */
	private static function validateNumbers(array $data, string ...$keys) : void{
		foreach($keys as $key){
			if(isset($data[$key]) && Json::float($data[$key], $key) < 0){
				throw new \InvalidArgumentException("\"$key\" cannot be negative");
			}
		}
	}
}
