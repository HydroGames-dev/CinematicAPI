<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Ease;
use cinematic\path\PathManager;
use cinematic\path\PathPlayback;
use cinematic\path\PlaybackMode;
use pocketmine\player\Player;
use function array_keys;
use function implode;
use function ksort;
use function strtolower;

/**
 * Creates camera models from a type name and a parameter map. This is what cutscene JSON files, the `/cinematic model`
 * command and the website's code generator use.
 *
 * ```php
 * $model = Cinematic::models()->create("orbit", ["center" => [0, 80, 0], "radius" => 12, "speed" => 15, "duration" => 8], $player);
 * Cinematic::camera($player)->play($model);
 *
 * //register your own type
 * Cinematic::models()->register("lobby_flyby", fn(ModelParams $p) => OrbitModel::around($lobbyCenter)->radius($p->float("radius", 30)), "Orbit around the lobby");
 * ```
 *
 * Parameters shared by every type: `duration` (seconds), `interval` (ticks between updates), `preset`, `clear_on_finish`.
 */
final class ModelFactory{

	/**
	 * @var \Closure[]
	 * @phpstan-var array<string, \Closure(ModelParams) : CameraModel>
	 */
	private array $factories = [];

	/**
	 * @var string[]
	 * @phpstan-var array<string, string>
	 */
	private array $descriptions = [];

	/**
	 * @var string[]
	 * @phpstan-var array<string, string>
	 */
	private array $aliases = [];

	public function __construct(private ?PathManager $paths = null){
		$this->registerDefaults();
	}

	/**
	 * @phpstan-param \Closure(ModelParams) : CameraModel $factory
	 */
	public function register(string $type, \Closure $factory, string $description = "", string ...$aliases) : void{
		$type = strtolower($type);
		$this->factories[$type] = $factory;
		$this->descriptions[$type] = $description;
		foreach($aliases as $alias){
			$this->aliases[strtolower($alias)] = $type;
		}
	}

	public function unregister(string $type) : void{
		$type = $this->resolve($type) ?? strtolower($type);
		unset($this->factories[$type], $this->descriptions[$type]);
		foreach($this->aliases as $alias => $target){
			if($target === $type){
				unset($this->aliases[$alias]);
			}
		}
	}

	public function has(string $type) : bool{
		return $this->resolve($type) !== null;
	}

	/**
	 * @return string[] type => description
	 * @phpstan-return array<string, string>
	 */
	public function getTypes() : array{
		$types = $this->descriptions;
		ksort($types);
		return $types;
	}

	/**
	 * @return string[] alias => type
	 * @phpstan-return array<string, string>
	 */
	public function getAliases() : array{
		return $this->aliases;
	}

	private function resolve(string $type) : ?string{
		$type = strtolower($type);
		if(isset($this->factories[$type])){
			return $type;
		}
		return $this->aliases[$type] ?? null;
	}

	/**
	 * @param mixed[] $params
	 * @param Player|null $viewer the player who will watch; used for "@self" references and default positions
	 *
	 * @throws \InvalidArgumentException if the type is unknown or a parameter is invalid
	 */
	public function create(string $type, array $params = [], ?Player $viewer = null) : CameraModel{
		$resolved = $this->resolve($type);
		if($resolved === null){
			throw new \InvalidArgumentException("Unknown camera model \"$type\". Valid types: " . implode(", ", array_keys($this->getTypes())));
		}
		$p = new ModelParams($params, $viewer);
		$model = ($this->factories[$resolved])($p);
		self::applyCommon($model, $p);
		return $model;
	}

	private static function applyCommon(CameraModel $model, ModelParams $p) : void{
		if($model instanceof BaseModel){
			if($p->has("duration")){
				$model->duration($p->float("duration", 0.0));
			}
			if($p->has("interval")){
				$model->interval($p->int("interval", 1));
			}
			if($p->has("preset")){
				$model->withPreset($p->string("preset", "minecraft:free"));
			}
			if($p->has("clear_on_finish")){
				$model->clearOnFinish($p->bool("clear_on_finish", true));
			}
		}elseif($model instanceof PathPlayback){
			if($p->has("interval")){
				$model->interval($p->int("interval", 1));
			}
			if($p->has("clear_on_finish")){
				$model->clearOnFinish($p->bool("clear_on_finish", true));
			}
		}
	}

	private static function configureOrbit(OrbitModel $model, ModelParams $p) : void{
		$p->withFloat("radius", fn(float $v) => $model->radius($v));
		$p->withFloat("height", fn(float $v) => $model->height($v));
		$p->withFloat("speed", fn(float $v) => $model->speed($v));
		$p->withBool("clockwise", fn(bool $v) => $model->clockwise($v));
		$p->withFloat("look_offset", fn(float $v) => $model->lookOffset($v));
		$p->withFloat("revolutions", fn(float $v) => $model->revolutions($v));
		$model->startAngle($p->floatOrNull("start_angle"));
	}

	private function registerDefaults() : void{
		$this->register("fixed", function(ModelParams $p) : CameraModel{
			$model = FixedModel::at($p->vector("position", true));
			$lookAt = $p->vectorOrNull("look_at");
			if($lookAt !== null){
				$model->lookAt($lookAt);
			}elseif($p->has("yaw") || $p->has("pitch")){
				$viewer = $p->getViewer()?->getLocation();
				$model->rotation($p->float("yaw", $viewer->yaw ?? 0.0), $p->float("pitch", $viewer->pitch ?? 0.0));
			}
			return $model;
		}, "Static camera at a position, optionally looking at a point", "static");

		$this->register("target", function(ModelParams $p) : CameraModel{
			$model = TargetModel::from($p->vector("position", true))->target($p->anchor("target"));
			$p->withFloat("smoothing", fn(float $v) => $model->smoothing($v));
			return $model;
		}, "Stationary camera that keeps aiming at a moving target", "track", "lookat");

		$this->register("orbit", function(ModelParams $p) : CameraModel{
			$model = OrbitModel::around($p->anchor("center"));
			self::configureOrbit($model, $p);
			return $model;
		}, "Circles around a point or entity", "circle", "turntable");

		$this->register("spiral", function(ModelParams $p) : CameraModel{
			$model = SpiralModel::around($p->anchor("center"));
			self::configureOrbit($model, $p);
			if($p->has("radius_from") || $p->has("radius_to")){
				$model->radiusRange($p->float("radius_from", $model->getRadius()), $p->float("radius_to", $model->getEndRadius()));
			}
			if($p->has("height_from") || $p->has("height_to")){
				$model->heightRange($p->float("height_from", $model->getHeight()), $p->float("height_to", $model->getEndHeight()));
			}
			if($p->has("ease")){
				$model->ease($p->ease("ease", Ease::IN_OUT_SINE));
			}
			return $model;
		}, "Orbit whose radius and height change over time (reveal shots)", "helix");

		$this->register("follow", function(ModelParams $p) : CameraModel{
			$model = FollowModel::behind($p->entity("entity"));
			$p->withFloat("distance", fn(float $v) => $model->distance($v));
			$p->withFloat("height", fn(float $v) => $model->height($v));
			$p->withFloat("side", fn(float $v) => $model->side($v));
			$p->withFloat("look_height", fn(float $v) => $model->lookHeight($v));
			$p->withFloat("smoothing", fn(float $v) => $model->smoothing($v));
			$model->fixedYaw($p->floatOrNull("fixed_yaw"));
			return $model;
		}, "Chase camera behind an entity", "chase", "third_person");

		$this->register("shoulder", function(ModelParams $p) : CameraModel{
			$model = ShoulderModel::of($p->entity("entity"));
			$p->withFloat("distance", fn(float $v) => $model->distance($v));
			$p->withFloat("side", fn(float $v) => $model->side($v));
			$p->withFloat("height", fn(float $v) => $model->height($v));
			$p->withFloat("smoothing", fn(float $v) => $model->smoothing($v));
			return $model;
		}, "Over-the-shoulder camera", "over_shoulder");

		/** @phpstan-param class-string<FixedAngleModel> $class */
		$fixedAngle = fn(string $class) : \Closure => function(ModelParams $p) use ($class) : CameraModel{
			$model = $class::following($p->anchor("target"));
			if($p->has("yaw") || $p->has("pitch")){
				//a missing half keeps the model's own default (e.g. top-down's straight-down pitch)
				$model->angle($p->float("yaw", $model->getYaw()), $p->float("pitch", $model->getPitch()));
			}
			$p->withFloat("distance", fn(float $v) => $model->distance($v));
			$p->withFloat("smoothing", fn(float $v) => $model->smoothing($v));
			$model->lockY($p->floatOrNull("lock_y"));
			return $model;
		};
		$this->register("fixed_angle", $fixedAngle(FixedAngleModel::class), "Follows a target from a constant angle and distance");
		$this->register("topdown", $fixedAngle(TopDownModel::class), "Bird's-eye view straight down", "top_down", "birdseye");
		$this->register("isometric", $fixedAngle(IsometricModel::class), "Classic isometric (35.26°) view", "iso");
		$this->register("sidescroller", $fixedAngle(SideScrollerModel::class), "2D platformer-style side view", "side_scroller", "2d");

		$this->register("pov", function(ModelParams $p) : CameraModel{
			$model = PovModel::of($p->entity("entity"));
			$p->withFloat("behind", fn(float $v) => $model->behind($v));
			$offset = $p->vectorOrNull("offset");
			if($offset !== null){
				$model->offset($offset);
			}
			return $model;
		}, "See through another entity's eyes", "spectate", "first_person");

		$this->register("dolly", function(ModelParams $p) : CameraModel{
			$model = DollyModel::between($p->vectorOrNull("from"), $p->vector("to"))->lookAt($p->anchorOrNull("look_at"));
			if($p->has("ease")){
				$model->ease($p->ease("ease", Ease::IN_OUT_SINE));
			}
			$to = $p->rotationOrNull("to_rotation");
			if($to !== null){
				$model->rotations($p->rotationOrNull("from_rotation"), $to);
			}
			return $model;
		}, "Straight move between two points (track shot)", "track_shot", "slide");

		$this->register("crane", function(ModelParams $p) : CameraModel{
			$model = CraneModel::rise($p->vector("base", true), $p->float("from_height", 0.0), $p->float("to_height", 10.0))->lookAt($p->anchorOrNull("look_at"));
			if($p->has("ease")){
				$model->ease($p->ease("ease", Ease::IN_OUT_SINE));
			}
			return $model;
		}, "Vertical rise or descent", "jib", "pedestal");

		$this->register("attach", function(ModelParams $p) : CameraModel{
			$model = EntityAttachModel::to($p->entity("entity"));
			if($p->has("attach_preset")){
				$model->preset($p->string("attach_preset", "minecraft:third_person"));
			}
			$p->withBool("lock_on", fn(bool $v) => $model->lockOn($v));
			$offset = $p->vectorOrNull("entity_offset");
			if($offset !== null){
				$model->entityOffset($offset);
			}
			return $model;
		}, "Client-side camera attachment to an entity (smoothest, no server updates)", "entity_attach", "mount");

		$this->register("path", function(ModelParams $p) : CameraModel{
			if($this->paths === null){
				throw new \InvalidArgumentException("Paths are not available in this context");
			}
			$name = $p->string("path", $p->string("name", ""));
			$path = $this->paths->get($name);
			if($path === null){
				throw new \InvalidArgumentException("Unknown camera path \"$name\"");
			}
			$playback = (new PathPlayback($path, PlaybackMode::fromString($p->string("mode", "smooth"))))
				->speed($p->float("speed", 1.0));
			if($p->has("loop")){
				$playback->loop($p->bool("loop", false));
			}
			return $playback;
		}, "Plays a saved camera path", "spline");
	}
}
