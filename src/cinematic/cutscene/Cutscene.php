<?php

declare(strict_types=1);

namespace cinematic\cutscene;

use cinematic\camera\Ease;
use cinematic\camera\ShakeType;
use cinematic\camera\Shot;
use cinematic\Cinematic;
use cinematic\cutscene\action\ActionFactory;
use cinematic\cutscene\action\CallbackAction;
use cinematic\cutscene\action\CameraAction;
use cinematic\cutscene\action\CommandAction;
use cinematic\cutscene\action\CutsceneAction;
use cinematic\cutscene\action\EffectAction;
use cinematic\cutscene\action\ModelAction;
use cinematic\cutscene\action\PathAction;
use cinematic\cutscene\action\SoundAction;
use cinematic\cutscene\action\TeleportAction;
use cinematic\cutscene\action\TextAction;
use cinematic\model\BaseModel;
use cinematic\model\CameraModel;
use cinematic\path\CameraPath;
use cinematic\path\PlaybackMode;
use cinematic\util\Json;
use pocketmine\color\Color;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\hud\HudElement;
use pocketmine\player\Player;
use function array_key_exists;
use function array_map;
use function array_values;
use function is_array;
use function is_string;
use function json_decode;
use function json_encode;
use function max;
use function usort;
use const JSON_PRETTY_PRINT;
use const JSON_THROW_ON_ERROR;
use const JSON_UNESCAPED_SLASHES;
use const JSON_UNESCAPED_UNICODE;

/**
 * A cutscene is a timeline of actions: camera shots, models, paths, titles, sounds, commands...
 *
 * ```php
 * $intro = Cutscene::create("intro")
 *     ->fade(0.0, "black", 0.5, 1.0, 0.5)
 *     ->path(1.0, "spawn_flyover")
 *     ->title(2.0, "§6Welcome", "§7to {world}")
 *     ->sound(2.0, "random.levelup")
 *     ->model(9.0, fn(Player $p) => OrbitModel::around($statue)->radius(8)->duration(5))
 *     ->call(14.0, fn(CutscenePlayer $c) => $c->getViewer()->sendMessage("Have fun!"))
 *     ->end(14.5);
 *
 * $intro->play($player);
 * ```
 *
 * By default the viewer is frozen, their HUD hidden, they can skip by sneaking and are put back where they were
 * when the cutscene ends. All of that is configurable.
 */
final class Cutscene{
	public const FORMAT = "cinematic:cutscene";
	public const VERSION = 1;

	/**
	 * @var CutsceneEvent[]
	 * @phpstan-var list<CutsceneEvent>
	 */
	private array $events = [];
	private bool $sorted = true;
	private ?float $duration = null;
	private bool $skippable = true;
	private bool $hideHud = true;
	private bool $freeze = true;
	private bool $invisible = false;
	private bool $restorePosition = true;
	private ?string $skipHint = "§7Sneak to skip";
	private string $description = "";

	public function __construct(private string $name){}

	public static function create(string $name) : self{
		return new self($name);
	}

	public function getName() : string{ return $this->name; }

	public function rename(string $name) : self{
		$this->name = $name;
		return $this;
	}

	public function getDescription() : string{ return $this->description; }

	public function description(string $description) : self{
		$this->description = $description;
		return $this;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Settings

	/** Whether the viewer can skip by sneaking (or /cinematic skip). Default true. */
	public function skippable(bool $skippable = true) : self{
		$this->skippable = $skippable;
		return $this;
	}

	public function isSkippable() : bool{ return $this->skippable; }

	/** Message shown on the action bar while a skippable cutscene plays; null to disable. */
	public function skipHint(?string $hint) : self{
		$this->skipHint = $hint;
		return $this;
	}

	public function getSkipHint() : ?string{ return $this->skipHint; }

	/** Hide the HUD during the cutscene. Default true. */
	public function hideHud(bool $hide = true) : self{
		$this->hideHud = $hide;
		return $this;
	}

	public function isHidingHud() : bool{ return $this->hideHud; }

	/** Prevent the viewer from moving. Default true. */
	public function freeze(bool $freeze = true) : self{
		$this->freeze = $freeze;
		return $this;
	}

	public function isFreezing() : bool{ return $this->freeze; }

	/** Make the viewer invisible to others during the cutscene. Default false. */
	public function invisible(bool $invisible = true) : self{
		$this->invisible = $invisible;
		return $this;
	}

	public function isInvisible() : bool{ return $this->invisible; }

	/** Teleport the viewer back to where they started when the cutscene ends. Default true. */
	public function restorePosition(bool $restore = true) : self{
		$this->restorePosition = $restore;
		return $this;
	}

	public function isRestoringPosition() : bool{ return $this->restorePosition; }

	/** Sets an explicit length. Without it the cutscene ends when its last action is over. */
	public function end(?float $seconds) : self{
		$this->duration = $seconds;
		return $this;
	}

	public function getDuration() : float{
		if($this->duration !== null){
			return $this->duration;
		}
		$end = 0.0;
		foreach($this->events as $event){
			$end = max($end, $event->time + $event->action->getDuration());
		}
		return max($end, 0.05);
	}

	// ------------------------------------------------------------------------------------------------------------
	// Timeline

	public function at(float $time, CutsceneAction $action) : self{
		$this->events[] = new CutsceneEvent(max(0.0, $time), $action);
		$this->sorted = false;
		return $this;
	}

	/**
	 * @return CutsceneEvent[]
	 * @phpstan-return list<CutsceneEvent>
	 */
	public function getEvents() : array{
		if(!$this->sorted){
			//stable sort: events at the same time keep their insertion order
			$indexed = [];
			foreach($this->events as $i => $event){
				$indexed[] = [$i, $event];
			}
			usort($indexed, fn(array $a, array $b) => $a[1]->time <=> $b[1]->time ?: $a[0] <=> $b[0]);
			$this->events = array_values(array_map(fn(array $pair) => $pair[1], $indexed));
			$this->sorted = true;
		}
		return $this->events;
	}

	/** Moves the camera to a shot. */
	public function shot(float $time, Shot $shot) : self{
		return $this->at($time, new CameraAction($shot));
	}

	/**
	 * Starts a camera model.
	 *
	 * @param CameraModel|\Closure $model a model (cloned for every viewer) or `fn(Player $viewer) : CameraModel`
	 * @phpstan-param CameraModel|\Closure(Player) : CameraModel $model
	 * @param float $duration expected running time, used to compute the cutscene length (models with a duration report it themselves)
	 */
	public function model(float $time, CameraModel|\Closure $model, float $duration = 0.0) : self{
		if($model instanceof CameraModel){
			if($duration <= 0.0 && $model instanceof BaseModel){
				$duration = $model->getDuration() ?? 0.0;
			}
			$template = $model;
			$model = static fn(Player $viewer) : CameraModel => clone $template;
		}
		return $this->at($time, ModelAction::fromFactory($model, $duration));
	}

	/**
	 * Starts a model by type name with parameters, exactly like in JSON files.
	 *
	 * @param mixed[] $params
	 */
	public function modelType(float $time, string $type, array $params = []) : self{
		return $this->at($time, ModelAction::fromType($type, $params));
	}

	/** Plays a camera path (object or saved path name). */
	public function path(float $time, CameraPath|string $path, PlaybackMode $mode = PlaybackMode::SMOOTH, float $speed = 1.0) : self{
		return $this->at($time, new PathAction($path, $mode, $speed));
	}

	public function fade(float $time, Color|string|null $color = null, float $fadeIn = 0.5, float $stay = 0.5, float $fadeOut = 0.5) : self{
		return $this->at($time, EffectAction::fade($color, $fadeIn, $stay, $fadeOut));
	}

	public function shake(float $time, float $intensity = 0.5, float $duration = 1.0, ShakeType $type = ShakeType::ROTATIONAL) : self{
		return $this->at($time, EffectAction::shake($intensity, $duration, $type));
	}

	public function fov(float $time, float $fov, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		return $this->at($time, EffectAction::fov($fov, $duration, $ease));
	}

	public function resetFov(float $time, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		return $this->at($time, EffectAction::resetFov($duration, $ease));
	}

	/**
	 * @param HudElement[] $elements
	 */
	public function hud(float $time, bool $visible, array $elements = []) : self{
		return $this->at($time, EffectAction::hud($visible, $elements));
	}

	/** Returns the view to the viewer's eyes (the cutscene keeps running). */
	public function clearCamera(float $time) : self{
		return $this->at($time, EffectAction::clear());
	}

	public function title(float $time, string $title, string $subtitle = "", float $fadeIn = 0.5, float $stay = 2.0, float $fadeOut = 0.5) : self{
		return $this->at($time, TextAction::title($title, $subtitle, $fadeIn, $stay, $fadeOut));
	}

	public function message(float $time, string $text) : self{
		return $this->at($time, TextAction::message($text));
	}

	public function actionbar(float $time, string $text) : self{
		return $this->at($time, TextAction::actionbar($text));
	}

	public function tip(float $time, string $text) : self{
		return $this->at($time, TextAction::tip($text));
	}

	public function popup(float $time, string $text) : self{
		return $this->at($time, TextAction::popup($text));
	}

	public function sound(float $time, string $sound, float $volume = 1.0, float $pitch = 1.0) : self{
		return $this->at($time, SoundAction::play($sound, $volume, $pitch));
	}

	public function stopSound(float $time, string $sound = "") : self{
		return $this->at($time, SoundAction::stop($sound));
	}

	public function command(float $time, string $command, bool $asConsole = true) : self{
		return $this->at($time, new CommandAction($command, $asConsole));
	}

	public function teleport(float $time, Vector3 $position, ?float $yaw = null, ?float $pitch = null, ?string $world = null) : self{
		return $this->at($time, new TeleportAction($position, $yaw, $pitch, $world));
	}

	/**
	 * Runs PHP code.
	 *
	 * @phpstan-param \Closure(CutscenePlayer) : void $callback
	 */
	public function call(float $time, \Closure $callback) : self{
		return $this->at($time, new CallbackAction($callback));
	}

	// ------------------------------------------------------------------------------------------------------------
	// Playback

	/**
	 * Plays the cutscene for one or more players (each gets an independent playback).
	 *
	 * @return CutscenePlayer[]
	 * @phpstan-return list<CutscenePlayer>
	 */
	public function play(Player ...$players) : array{
		return Cinematic::cutscenes()->play($this, ...$players);
	}

	// ------------------------------------------------------------------------------------------------------------
	// Serialization

	/**
	 * @return mixed[]
	 * @throws \LogicException if the cutscene contains PHP callbacks
	 */
	public function toArray() : array{
		$events = [];
		foreach($this->getEvents() as $event){
			$events[] = ["time" => $event->time, "type" => $event->action->getType()] + $event->action->toArray();
		}
		return [
			"format" => self::FORMAT,
			"version" => self::VERSION,
			"name" => $this->name,
			"description" => $this->description,
			"settings" => [
				"skippable" => $this->skippable,
				"skipHint" => $this->skipHint,
				"hideHud" => $this->hideHud,
				"freeze" => $this->freeze,
				"invisible" => $this->invisible,
				"restorePosition" => $this->restorePosition,
			],
			"duration" => $this->duration,
			"events" => $events,
		];
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data, string $fallbackName = "cutscene") : self{
		$name = $data["name"] ?? $fallbackName;
		$cutscene = new self(is_string($name) && $name !== "" ? $name : $fallbackName);
		if(is_string($data["description"] ?? null)){
			$cutscene->description = $data["description"];
		}
		$settings = is_array($data["settings"] ?? null) ? $data["settings"] : [];
		$cutscene->skippable = Json::bool($settings["skippable"] ?? true, "settings.skippable");
		$cutscene->hideHud = Json::bool($settings["hideHud"] ?? true, "settings.hideHud");
		$cutscene->freeze = Json::bool($settings["freeze"] ?? true, "settings.freeze");
		$cutscene->invisible = Json::bool($settings["invisible"] ?? false, "settings.invisible");
		$cutscene->restorePosition = Json::bool($settings["restorePosition"] ?? true, "settings.restorePosition");
		if(array_key_exists("skipHint", $settings)){
			$cutscene->skipHint = $settings["skipHint"] === null ? null : Json::string($settings["skipHint"], "settings.skipHint");
		}
		$cutscene->duration = Json::floatOrNull($data["duration"] ?? null, "duration");
		foreach(Json::array($data["events"] ?? [], "events") as $index => $event){
			try{
				$event = Json::array($event, "event");
				$cutscene->at(Json::float($event["time"] ?? 0.0, "time"), ActionFactory::fromArray($event));
			}catch(\InvalidArgumentException $e){
				throw new \InvalidArgumentException("Event #" . ($index + 1) . ": " . $e->getMessage(), 0, $e);
			}
		}
		return $cutscene;
	}

	public function toJson() : string{
		return json_encode($this->toArray(), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
	}

	public static function fromJson(string $json, string $fallbackName = "cutscene") : self{
		try{
			$data = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
		}catch(\JsonException $e){
			throw new \InvalidArgumentException("Invalid JSON: " . $e->getMessage(), 0, $e);
		}
		return self::fromArray(Json::array($data, "cutscene"), $fallbackName);
	}
}
