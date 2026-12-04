<?php

declare(strict_types=1);

namespace cinematic\command;

use pocketmine\command\CommandSender;
use pocketmine\player\Player;
use pocketmine\Server;
use function array_values;
use function count;
use function explode;
use function is_numeric;
use function str_contains;
use function str_starts_with;
use function strtolower;
use function substr;

/**
 * Argument parsing helpers for the `/cinematic` command. Errors are reported with \InvalidArgumentException,
 * whose message is shown to the sender.
 *
 * @internal
 */
final class Args{

	private function __construct(){
		//NOOP
	}

	public static function sender(CommandSender $sender) : Player{
		if(!$sender instanceof Player){
			throw new \InvalidArgumentException("This command can only be used in game");
		}
		return $sender;
	}

	/**
	 * A target player: the given name ("@s" = sender), or the sender when no name is given.
	 */
	public static function player(CommandSender $sender, ?string $name) : Player{
		if($name === null || $name === "@s"){
			return self::sender($sender);
		}
		$player = Server::getInstance()->getPlayerByPrefix($name);
		if($player === null){
			throw new \InvalidArgumentException("Player \"$name\" is not online");
		}
		return $player;
	}

	/**
	 * One or more players: "@a" for everyone online, otherwise like {@see Args::player()}.
	 *
	 * @return Player[]
	 * @phpstan-return list<Player>
	 */
	public static function players(CommandSender $sender, ?string $name) : array{
		if($name === "@a"){
			$players = array_values(Server::getInstance()->getOnlinePlayers());
			if(count($players) === 0){
				throw new \InvalidArgumentException("Nobody is online");
			}
			return $players;
		}
		return [self::player($sender, $name)];
	}

	public static function float(?string $value, string $name, ?float $default = null, ?float $min = null, ?float $max = null) : float{
		if($value === null){
			if($default === null){
				throw new \InvalidArgumentException("Missing $name");
			}
			return $default;
		}
		if(!is_numeric($value)){
			throw new \InvalidArgumentException("$name must be a number, \"$value\" given");
		}
		$float = (float) $value;
		if(($min !== null && $float < $min) || ($max !== null && $float > $max)){
			throw new \InvalidArgumentException("$name must be between " . ($min ?? "-∞") . " and " . ($max ?? "∞"));
		}
		return $float;
	}

	public static function int(?string $value, string $name, ?int $default = null) : int{
		return (int) self::float($value, $name, $default === null ? null : (float) $default);
	}

	public static function bool(?string $value, string $name, ?bool $default = null) : bool{
		if($value === null){
			return $default ?? throw new \InvalidArgumentException("Missing $name");
		}
		return match(strtolower($value)){
			"on", "true", "yes", "1", "enable", "enabled", "show" => true,
			"off", "false", "no", "0", "disable", "disabled", "hide" => false,
			default => throw new \InvalidArgumentException("$name must be on/off, \"$value\" given")
		};
	}

	public static function required(?string $value, string $name) : string{
		if($value === null || $value === ""){
			throw new \InvalidArgumentException("Missing $name");
		}
		return $value;
	}

	/**
	 * Parses `key=value` arguments into model parameters.
	 *
	 * - numbers become floats, `true`/`false` booleans
	 * - `x,y,z` becomes a position; `~` is relative to the sender (`~,~5,~` = 5 blocks above)
	 * - `here` is the sender's eye position
	 * - anything else stays a string (entity references such as `@self` or `@player:Steve`)
	 *
	 * @param string[] $args
	 * @return mixed[]
	 * @phpstan-return array<string, mixed>
	 */
	public static function keyValues(array $args, ?Player $relativeTo = null) : array{
		$params = [];
		foreach($args as $arg){
			if(!str_contains($arg, "=")){
				throw new \InvalidArgumentException("Expected key=value, got \"$arg\"");
			}
			[$key, $value] = explode("=", $arg, 2);
			$params[strtolower($key)] = self::parseValue($value, $relativeTo);
		}
		return $params;
	}

	private static function parseValue(string $value, ?Player $relativeTo) : mixed{
		$lower = strtolower($value);
		if($lower === "true" || $lower === "false"){
			return $lower === "true";
		}
		if(is_numeric($value)){
			return (float) $value;
		}
		if($lower === "here" && $relativeTo !== null){
			$eye = $relativeTo->getEyePos();
			return [$eye->x, $eye->y, $eye->z];
		}
		if(str_contains($value, ",")){
			$parts = explode(",", $value);
			if(count($parts) === 3){
				$base = $relativeTo?->getPosition();
				$axes = [$base?->x ?? 0.0, $base?->y ?? 0.0, $base?->z ?? 0.0];
				$vector = [];
				foreach($parts as $i => $part){
					if(str_starts_with($part, "~")){
						if($relativeTo === null){
							throw new \InvalidArgumentException("Relative coordinates (~) can only be used in game");
						}
						$offset = substr($part, 1);
						$vector[] = $axes[$i] + ($offset === "" ? 0.0 : (float) $offset);
					}elseif(is_numeric($part)){
						$vector[] = (float) $part;
					}else{
						throw new \InvalidArgumentException("Invalid coordinate \"$part\" in \"$value\"");
					}
				}
				return $vector;
			}
			if(count($parts) === 2 && is_numeric($parts[0]) && is_numeric($parts[1])){
				return [(float) $parts[0], (float) $parts[1]];
			}
		}
		return $value;
	}
}
