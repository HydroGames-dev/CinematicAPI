<?php

declare(strict_types=1);

namespace cinematic\camera\preset;

use pocketmine\math\Vector2;
use pocketmine\math\Vector3;

/**
 * Extra presets shipped with CinematicAPI. They inherit from vanilla presets and only change documented values
 * (radius, offsets, audio), so every client understands them. Disable them with `extra-presets: false` in config.yml.
 *
 * ```php
 * Cinematic::camera($player)->usePreset(Presets::OVER_SHOULDER);
 * ```
 */
final class Presets{

	/** Free camera that hears sounds from the player instead of the camera (good for spectating). */
	public const FREE_PLAYER_AUDIO = "cinematic:free_player_audio";
	/** Third-person camera close behind the player. */
	public const CLOSE_ORBIT = "cinematic:close_orbit";
	/** Third-person camera far behind the player, for big builds and vehicles. */
	public const WIDE_ORBIT = "cinematic:wide_orbit";
	/** Over-the-shoulder third-person view, shifted to the right. */
	public const OVER_SHOULDER = "cinematic:over_shoulder";
	/** Over-the-shoulder third-person view, shifted to the left. */
	public const OVER_SHOULDER_LEFT = "cinematic:over_shoulder_left";
	/** Low chase camera looking slightly over the player. */
	public const CHASE = "cinematic:chase";
	/** Fixed-direction boom camera, close. */
	public const BOOM_CLOSE = "cinematic:boom_close";
	/** Fixed-direction boom camera, far (strategy / overview). */
	public const BOOM_FAR = "cinematic:boom_far";

	private function __construct(){
		//NOOP
	}

	/**
	 * @return Preset[]
	 * @phpstan-return list<Preset>
	 */
	public static function all() : array{
		return [
			Preset::create(self::FREE_PLAYER_AUDIO)->inherit(Preset::FREE)->audioListener(AudioListener::PLAYER)->playerEffects(false),
			Preset::create(self::CLOSE_ORBIT)->inherit(Preset::FOLLOW_ORBIT)->radius(2.5),
			Preset::create(self::WIDE_ORBIT)->inherit(Preset::FOLLOW_ORBIT)->radius(12.0),
			Preset::create(self::OVER_SHOULDER)->inherit(Preset::FOLLOW_ORBIT)->radius(3.0)->viewOffset(new Vector2(0.9, 0.3)),
			Preset::create(self::OVER_SHOULDER_LEFT)->inherit(Preset::FOLLOW_ORBIT)->radius(3.0)->viewOffset(new Vector2(-0.9, 0.3)),
			Preset::create(self::CHASE)->inherit(Preset::FOLLOW_ORBIT)->radius(6.0)->entityOffset(new Vector3(0, 1, 0)),
			Preset::create(self::BOOM_CLOSE)->inherit(Preset::FIXED_BOOM)->radius(6.0),
			Preset::create(self::BOOM_FAR)->inherit(Preset::FIXED_BOOM)->radius(20.0),
		];
	}

	public static function registerAll(PresetRegistry $registry, bool $broadcast = false) : void{
		foreach(self::all() as $preset){
			$registry->register($preset, $broadcast);
		}
	}
}
