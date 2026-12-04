<?php

declare(strict_types=1);

namespace cinematic\model;

use cinematic\camera\Ease;
use cinematic\math\Rotation;
use cinematic\util\Json;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;
use pocketmine\player\Player;
use pocketmine\Server;
use function array_key_exists;
use function count;
use function is_array;
use function is_numeric;
use function is_string;
use function str_starts_with;
use function strtolower;
use function substr;

/**
 * Typed access to the parameters of a model described in JSON (cutscene files, commands, the website).
 *
 * Entity parameters accept:
 * - `"@self"` (or `"@viewer"`) — the player watching
 * - `"@player:Steve"` or just `"Steve"` — an online player
 * - `"@entity:123"` — an entity by runtime id
 *
 * Position parameters accept `[x, y, z]` or `{"x": 0, "y": 64, "z": 0}`.
 */
final class ModelParams{

	/**
	 * @param mixed[] $params
	 */
	public function __construct(
		private array $params,
		private ?Player $viewer = null
	){}

	public function getViewer() : ?Player{
		return $this->viewer;
	}

	/**
	 * @return mixed[]
	 */
	public function toArray() : array{
		return $this->params;
	}

	public function has(string $key) : bool{
		return array_key_exists($key, $this->params) && $this->params[$key] !== null;
	}

	public function float(string $key, float $default) : float{
		return $this->has($key) ? Json::float($this->params[$key], $key) : $default;
	}

	public function floatOrNull(string $key) : ?float{
		return $this->has($key) ? Json::float($this->params[$key], $key) : null;
	}

	public function int(string $key, int $default) : int{
		return $this->has($key) ? Json::int($this->params[$key], $key) : $default;
	}

	public function bool(string $key, bool $default) : bool{
		return $this->has($key) ? Json::bool($this->params[$key], $key) : $default;
	}

	public function string(string $key, string $default) : string{
		return $this->has($key) ? Json::string($this->params[$key], $key) : $default;
	}

	public function stringOrNull(string $key) : ?string{
		return $this->has($key) ? Json::string($this->params[$key], $key) : null;
	}

	/**
	 * Calls `$apply` with the float value only when the parameter is present, so the model keeps its own default otherwise.
	 *
	 * @phpstan-param \Closure(float) : mixed $apply
	 */
	public function withFloat(string $key, \Closure $apply) : void{
		if($this->has($key)){
			$apply(Json::float($this->params[$key], $key));
		}
	}

	/**
	 * @phpstan-param \Closure(bool) : mixed $apply
	 */
	public function withBool(string $key, \Closure $apply) : void{
		if($this->has($key)){
			$apply(Json::bool($this->params[$key], $key));
		}
	}

	public function ease(string $key, Ease $default) : Ease{
		return $this->has($key) ? Ease::fromString(Json::string($this->params[$key], $key)) : $default;
	}

	/**
	 * A required position. Falls back to the viewer's eye position when `$viewerFallback` is set.
	 */
	public function vector(string $key, bool $viewerFallback = false) : Vector3{
		if($this->has($key)){
			return Json::toVector3($this->params[$key], $key);
		}
		if($viewerFallback && $this->viewer !== null){
			return $this->viewer->getEyePos();
		}
		throw new \InvalidArgumentException("Missing required parameter \"$key\"");
	}

	public function vectorOrNull(string $key) : ?Vector3{
		return $this->has($key) ? Json::toVector3($this->params[$key], $key) : null;
	}

	/**
	 * Accepts `[yaw, pitch]` or `{"yaw": 0, "pitch": 0}`.
	 */
	public function rotationOrNull(string $key) : ?Rotation{
		if(!$this->has($key)){
			return null;
		}
		$value = $this->params[$key];
		if(is_array($value)){
			if(isset($value["yaw"]) || isset($value["pitch"])){
				return new Rotation(Json::float($value["yaw"] ?? 0.0, "$key.yaw"), Json::float($value["pitch"] ?? 0.0, "$key.pitch"));
			}
			if(count($value) === 2 && isset($value[0], $value[1])){
				return new Rotation(Json::float($value[0], "$key[0]"), Json::float($value[1], "$key[1]"));
			}
		}
		throw new \InvalidArgumentException("\"$key\" must be [yaw, pitch] or {\"yaw\": .., \"pitch\": ..}");
	}

	/**
	 * A required entity. Missing parameters resolve to the viewer when `$defaultToViewer` is set.
	 */
	public function entity(string $key, bool $defaultToViewer = true) : Entity{
		if(!$this->has($key)){
			if($defaultToViewer && $this->viewer !== null){
				return $this->viewer;
			}
			throw new \InvalidArgumentException("Missing required entity parameter \"$key\"");
		}
		$value = $this->params[$key];
		if(!is_string($value) && !is_numeric($value)){
			throw new \InvalidArgumentException("\"$key\" must be an entity reference such as \"@self\", \"@player:Steve\" or \"@entity:12\"");
		}
		$entity = $this->resolveEntity((string) $value);
		if($entity === null){
			throw new \InvalidArgumentException("\"$key\": no entity matches \"$value\"");
		}
		return $entity;
	}

	/**
	 * A position or an entity. Strings are entity references, arrays/objects are positions.
	 */
	public function anchor(string $key, bool $defaultToViewer = true) : Vector3|Entity{
		if($this->has($key) && is_array($this->params[$key])){
			return Json::toVector3($this->params[$key], $key);
		}
		return $this->entity($key, $defaultToViewer);
	}

	public function anchorOrNull(string $key) : Vector3|Entity|null{
		return $this->has($key) ? $this->anchor($key, false) : null;
	}

	public function resolveEntity(string $reference) : ?Entity{
		$server = Server::getInstance();
		$lower = strtolower($reference);
		if($lower === "@self" || $lower === "@viewer" || $lower === "@s"){
			return $this->viewer;
		}
		if(str_starts_with($lower, "@entity:")){
			$id = substr($reference, 8);
			return is_numeric($id) ? $server->getWorldManager()->findEntity((int) $id) : null;
		}
		if(str_starts_with($lower, "@player:")){
			return $server->getPlayerExact(substr($reference, 8));
		}
		if(is_numeric($reference)){
			return $server->getWorldManager()->findEntity((int) $reference);
		}
		return $server->getPlayerExact($reference);
	}
}
