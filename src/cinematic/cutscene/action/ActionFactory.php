<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\util\Json;
use function array_keys;
use function implode;
use function strtolower;

/**
 * Creates cutscene actions from their JSON representation. Register custom action types with {@see ActionFactory::register()}.
 */
final class ActionFactory{

	/**
	 * @var \Closure[]
	 * @phpstan-var array<string, \Closure(array<mixed>) : CutsceneAction>
	 */
	private static array $factories = [];

	private function __construct(){
		//NOOP
	}

	/**
	 * @phpstan-param \Closure(array<mixed>) : CutsceneAction $factory receives the event object (without "time")
	 */
	public static function register(string $type, \Closure $factory) : void{
		self::init();
		self::$factories[strtolower($type)] = $factory;
	}

	/**
	 * @param mixed[] $data an event object such as {"type": "title", "title": "Hi"}
	 */
	public static function fromArray(array $data) : CutsceneAction{
		self::init();
		$type = strtolower(Json::string($data["type"] ?? null, "type"));
		$factory = self::$factories[$type] ?? null;
		if($factory === null){
			throw new \InvalidArgumentException("Unknown cutscene event type \"$type\". Valid types: " . implode(", ", self::getTypes()));
		}
		return $factory($data);
	}

	/**
	 * @return string[]
	 */
	public static function getTypes() : array{
		self::init();
		return array_keys(self::$factories);
	}

	private static function init() : void{
		if(self::$factories !== []){
			return;
		}
		self::$factories = [
			"camera" => fn(array $d) => CameraAction::fromArray($d),
			"model" => fn(array $d) => ModelAction::fromArray($d),
			"path" => fn(array $d) => PathAction::fromArray($d),
			"fade" => fn(array $d) => EffectAction::fromArray("fade", $d),
			"shake" => fn(array $d) => EffectAction::fromArray("shake", $d),
			"stop_shake" => fn(array $d) => EffectAction::fromArray("stop_shake", $d),
			"fov" => fn(array $d) => EffectAction::fromArray("fov", $d),
			"hud" => fn(array $d) => EffectAction::fromArray("hud", $d),
			"clear" => fn(array $d) => EffectAction::fromArray("clear", $d),
			TextAction::TITLE => fn(array $d) => TextAction::fromArray(TextAction::TITLE, $d),
			TextAction::MESSAGE => fn(array $d) => TextAction::fromArray(TextAction::MESSAGE, $d),
			TextAction::ACTIONBAR => fn(array $d) => TextAction::fromArray(TextAction::ACTIONBAR, $d),
			TextAction::TIP => fn(array $d) => TextAction::fromArray(TextAction::TIP, $d),
			TextAction::POPUP => fn(array $d) => TextAction::fromArray(TextAction::POPUP, $d),
			"sound" => fn(array $d) => SoundAction::fromArray($d),
			"command" => fn(array $d) => CommandAction::fromArray($d),
			"teleport" => fn(array $d) => TeleportAction::fromArray($d),
		];
	}
}
