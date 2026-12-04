<?php

declare(strict_types=1);

namespace cinematic\camera;

use pocketmine\network\mcpe\protocol\types\hud\HudElement;
use function array_map;
use function implode;
use function str_replace;
use function strtolower;
use function strtoupper;
use function trim;

/**
 * Helpers for {@see HudElement}, the HUD parts that can be hidden with Camera::hideHud().
 */
final class Hud{

	private function __construct(){
		//NOOP
	}

	/**
	 * Every HUD element.
	 *
	 * @return HudElement[]
	 * @phpstan-return list<HudElement>
	 */
	public static function all() : array{
		return HudElement::cases();
	}

	/**
	 * The elements usually hidden for cinematics (everything except touch controls, so mobile players can still press "skip").
	 *
	 * @return HudElement[]
	 * @phpstan-return list<HudElement>
	 */
	public static function cinematic() : array{
		$elements = [];
		foreach(HudElement::cases() as $element){
			if($element !== HudElement::TOUCH_CONTROLS){
				$elements[] = $element;
			}
		}
		return $elements;
	}

	/**
	 * Parses "hotbar", "paper_doll", "air-bubbles"...
	 */
	public static function fromString(string $name) : HudElement{
		$normalized = strtoupper(str_replace([" ", "-"], "_", trim($name)));
		foreach(HudElement::cases() as $element){
			if($element->name === $normalized){
				return $element;
			}
		}
		throw new \InvalidArgumentException("Unknown HUD element \"$name\". Valid: " . implode(", ", self::names()));
	}

	/** @return string[] */
	public static function names() : array{
		return array_map(fn(HudElement $e) => strtolower($e->name), HudElement::cases());
	}
}
