<?php

declare(strict_types=1);

namespace cinematic\util;

use pocketmine\block\utils\DyeColor;
use pocketmine\color\Color;
use pocketmine\network\mcpe\protocol\types\camera\CameraFadeInstructionColor;
use function hexdec;
use function ltrim;
use function preg_match;
use function sprintf;
use function str_replace;
use function strlen;
use function strtolower;
use function trim;

/**
 * Converts the many ways a user can describe a colour into what the client expects.
 */
final class Colors{

	private function __construct(){
		//NOOP
	}

	/**
	 * Accepts a {@see Color}, a {@see DyeColor}, a hex string ("#ff8800", "f80") or a dye name ("light_blue", "black").
	 */
	public static function parse(Color|DyeColor|string|null $color) : Color{
		if($color === null){
			return new Color(0, 0, 0);
		}
		if($color instanceof Color){
			return $color;
		}
		//DyeColor::BLACK is #1d1d21 and WHITE #f0f0f0, but cinematic black/white fades should be pure (as in 1.x)
		if($color === DyeColor::BLACK){
			return new Color(0, 0, 0);
		}
		if($color === DyeColor::WHITE){
			return new Color(255, 255, 255);
		}
		if($color instanceof DyeColor){
			return $color->getRgbValue();
		}
		$value = strtolower(trim($color));
		if($value === "black"){
			return new Color(0, 0, 0);
		}
		if($value === "white"){
			return new Color(255, 255, 255);
		}
		$hex = ltrim($value, "#");
		if(preg_match('/^[0-9a-f]{3}$/', $hex) === 1){
			$hex = $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
		}
		if(preg_match('/^[0-9a-f]{6}$/', $hex) === 1 && strlen($hex) === 6){
			return new Color((int) hexdec($hex[0] . $hex[1]), (int) hexdec($hex[2] . $hex[3]), (int) hexdec($hex[4] . $hex[5]));
		}
		$dyeName = str_replace([" ", "-"], "_", $value);
		foreach(DyeColor::cases() as $dye){
			if(strtolower($dye->name) === $dyeName){
				return $dye->getRgbValue();
			}
		}
		throw new \InvalidArgumentException("Unknown colour \"$color\". Use a hex value like #ff8800 or a dye colour name like light_blue");
	}

	public static function toFade(Color $color) : CameraFadeInstructionColor{
		return new CameraFadeInstructionColor($color->getR() / 255, $color->getG() / 255, $color->getB() / 255);
	}

	public static function toHex(Color $color) : string{
		return sprintf("#%02x%02x%02x", $color->getR(), $color->getG(), $color->getB());
	}
}
