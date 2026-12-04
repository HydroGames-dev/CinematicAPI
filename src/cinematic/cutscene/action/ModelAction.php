<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\Cinematic;
use cinematic\cutscene\CutscenePlayer;
use cinematic\model\BaseModel;
use cinematic\model\CameraModel;
use cinematic\model\SequenceModel;
use cinematic\path\PathPlayback;
use cinematic\util\Json;
use pocketmine\player\Player;

/**
 * Starts a camera model (orbit, follow, dolly...).
 *
 * In PHP pass a factory so every viewer gets its own model instance:
 * `fn(Player $viewer) => OrbitModel::around($statue)->radius(10)->duration(6)`.
 * In JSON use a model type and parameters: `{"type": "model", "model": "orbit", "params": {"center": [0, 70, 0]}}`.
 */
final class ModelAction implements CutsceneAction{

	/** @phpstan-var (\Closure(Player) : CameraModel)|null */
	private ?\Closure $factory;

	/**
	 * @param mixed[] $params
	 * @phpstan-param (\Closure(Player) : CameraModel)|null $factory
	 */
	private function __construct(?\Closure $factory, private ?string $modelType, private array $params, private float $duration){
		$this->factory = $factory;
	}

	/**
	 * @phpstan-param \Closure(Player) : CameraModel $factory
	 * @param float $duration how long the model is expected to run (only used to compute the cutscene length)
	 */
	public static function fromFactory(\Closure $factory, float $duration = 0.0) : self{
		return new self($factory, null, [], $duration);
	}

	/**
	 * @param mixed[] $params
	 */
	public static function fromType(string $type, array $params = []) : self{
		$duration = isset($params["duration"]) ? Json::float($params["duration"], "duration") : 0.0;
		return new self(null, $type, $params, $duration);
	}

	public function getType() : string{
		return "model";
	}

	public function execute(CutscenePlayer $playback) : void{
		$viewer = $playback->getViewer();
		$model = $this->factory !== null ? ($this->factory)($viewer) : Cinematic::models()->create($this->modelType ?? "fixed", $this->params, $viewer);
		//the cutscene decides when the view returns to the player, not the model
		if($model instanceof BaseModel || $model instanceof PathPlayback || $model instanceof SequenceModel){
			$model->clearOnFinish(false);
		}
		$playback->getCamera()->play($model);
	}

	public function getDuration() : float{
		return $this->duration;
	}

	public function toArray() : array{
		if($this->modelType === null){
			throw new \LogicException("Model actions created from a PHP closure cannot be saved to JSON");
		}
		return ["model" => $this->modelType, "params" => $this->params];
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(array $data) : self{
		return self::fromType(Json::string($data["model"] ?? null, "model"), Json::array($data["params"] ?? [], "params"));
	}
}
