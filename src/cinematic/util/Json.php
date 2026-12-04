<?php

declare(strict_types=1);

namespace cinematic\util;

use pocketmine\math\Vector2;
use pocketmine\math\Vector3;
use function array_is_list;
use function count;
use function is_array;
use function is_bool;
use function is_float;
use function is_int;
use function is_numeric;
use function is_string;
use function round;
use function strtolower;
use function trim;

/**
 * Small helpers for reading and writing the JSON formats used by CinematicAPI (paths, cutscenes, replays).
 * Reading is lenient: vectors may be written as {"x":1,"y":2,"z":3} or [1,2,3].
 */
final class Json{

	private function __construct(){
		//NOOP
	}

	/**
	 * @return array{x: float, y: float, z: float}
	 */
	public static function fromVector3(Vector3 $vector, int $precision = 4) : array{
		return [
			"x" => round($vector->x, $precision),
			"y" => round($vector->y, $precision),
			"z" => round($vector->z, $precision),
		];
	}

	/**
	 * @return array{x: float, y: float}
	 */
	public static function fromVector2(Vector2 $vector, int $precision = 4) : array{
		return ["x" => round($vector->x, $precision), "y" => round($vector->y, $precision)];
	}

	public static function toVector3(mixed $value, string $field = "vector") : Vector3{
		if(is_array($value)){
			if(array_is_list($value) && count($value) === 3){
				return new Vector3(self::float($value[0], $field), self::float($value[1], $field), self::float($value[2], $field));
			}
			if(isset($value["x"], $value["y"], $value["z"])){
				return new Vector3(self::float($value["x"], $field), self::float($value["y"], $field), self::float($value["z"], $field));
			}
		}
		throw new \InvalidArgumentException("\"$field\" must be {\"x\":..,\"y\":..,\"z\":..} or [x, y, z]");
	}

	public static function toVector3OrNull(mixed $value, string $field = "vector") : ?Vector3{
		return $value === null ? null : self::toVector3($value, $field);
	}

	public static function toVector2(mixed $value, string $field = "vector") : Vector2{
		if(is_array($value)){
			if(array_is_list($value) && count($value) === 2){
				return new Vector2(self::float($value[0], $field), self::float($value[1], $field));
			}
			if(isset($value["x"], $value["y"])){
				return new Vector2(self::float($value["x"], $field), self::float($value["y"], $field));
			}
		}
		throw new \InvalidArgumentException("\"$field\" must be {\"x\":..,\"y\":..} or [x, y]");
	}

	public static function float(mixed $value, string $field = "value") : float{
		if(is_int($value) || is_float($value)){
			return (float) $value;
		}
		if(is_string($value) && is_numeric($value)){
			return (float) $value;
		}
		throw new \InvalidArgumentException("\"$field\" must be a number");
	}

	public static function floatOrNull(mixed $value, string $field = "value") : ?float{
		return $value === null ? null : self::float($value, $field);
	}

	public static function int(mixed $value, string $field = "value") : int{
		return (int) self::float($value, $field);
	}

	public static function string(mixed $value, string $field = "value") : string{
		if(is_string($value)){
			return $value;
		}
		if(is_int($value) || is_float($value)){
			return (string) $value;
		}
		throw new \InvalidArgumentException("\"$field\" must be a string");
	}

	public static function bool(mixed $value, string $field = "value") : bool{
		if(is_bool($value)){
			return $value;
		}
		if($value === 1 || $value === 0 || $value === 1.0 || $value === 0.0){
			return $value == 1;
		}
		if(is_string($value)){
			switch(strtolower(trim($value))){
				case "true": case "yes": case "on": case "1":
					return true;
				case "false": case "no": case "off": case "0":
					return false;
			}
		}
		throw new \InvalidArgumentException("\"$field\" must be true or false");
	}

	/**
	 * @phpstan-return array<mixed>
	 */
	public static function array(mixed $value, string $field = "value") : array{
		if(!is_array($value)){
			throw new \InvalidArgumentException("\"$field\" must be an object or list");
		}
		return $value;
	}
}
