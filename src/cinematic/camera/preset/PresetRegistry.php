<?php

declare(strict_types=1);

namespace cinematic\camera\preset;

use pocketmine\network\mcpe\protocol\CameraPresetsPacket;
use pocketmine\player\Player;
use pocketmine\Server;
use function array_keys;
use function array_map;
use function array_search;
use function array_values;
use function implode;
use function str_starts_with;

/**
 * Holds every camera preset known to the server.
 *
 * Camera "set" instructions reference presets by their index in the preset list the client received, so all presets
 * must be registered here and sent with {@see PresetRegistry::sendTo()} (CinematicAPI does that automatically
 * when a player joins and whenever the list changes).
 */
final class PresetRegistry{

	/**
	 * @var Preset[]
	 * @phpstan-var array<string, Preset>
	 */
	private array $presets = [];

	public function __construct(){
		$this->register(Preset::create(Preset::FREE)->audioListener(AudioListener::CAMERA)->playerEffects(false), false);
		$this->register(Preset::create(Preset::FIRST_PERSON)->audioListener(AudioListener::PLAYER)->playerEffects(false), false);
		$this->register(Preset::create(Preset::THIRD_PERSON)->audioListener(AudioListener::PLAYER)->playerEffects(false), false);
		$this->register(Preset::create(Preset::THIRD_PERSON_FRONT)->audioListener(AudioListener::PLAYER)->playerEffects(false), false);
		$this->register(Preset::create(Preset::FOLLOW_ORBIT)->audioListener(AudioListener::PLAYER)->playerEffects(false), false);
		$this->register(Preset::create(Preset::FIXED_BOOM)->audioListener(AudioListener::PLAYER)->playerEffects(false), false);
	}

	/**
	 * Registers a preset (or replaces one with the same name, keeping its index).
	 *
	 * @param bool $broadcast resend the preset list to every online player
	 */
	public function register(Preset $preset, bool $broadcast = true) : void{
		$this->presets[$preset->getName()] = $preset;
		if($broadcast){
			$this->sendToAll();
		}
	}

	/**
	 * Removes a custom preset. Vanilla presets cannot be removed.
	 */
	public function unregister(string $name, bool $broadcast = true) : bool{
		$name = $this->resolveName($name);
		if($name === null || self::isVanilla($name)){
			return false;
		}
		unset($this->presets[$name]);
		if($broadcast){
			$this->sendToAll();
		}
		return true;
	}

	public static function isVanilla(string $name) : bool{
		return str_starts_with($name, "minecraft:");
	}

	/**
	 * Accepts "minecraft:free" as well as the short form "free".
	 */
	public function resolveName(string $name) : ?string{
		if(isset($this->presets[$name])){
			return $name;
		}
		if(isset($this->presets["minecraft:" . $name])){
			return "minecraft:" . $name;
		}
		return null;
	}

	public function has(string $name) : bool{
		return $this->resolveName($name) !== null;
	}

	public function get(string $name) : ?Preset{
		$resolved = $this->resolveName($name);
		return $resolved === null ? null : $this->presets[$resolved];
	}

	/**
	 * Network index of a preset, used inside camera set instructions.
	 *
	 * @throws \InvalidArgumentException if the preset is not registered
	 */
	public function getIndex(string $name) : int{
		$resolved = $this->resolveName($name);
		if($resolved !== null){
			$index = array_search($resolved, array_keys($this->presets), true);
			if($index !== false){
				return $index;
			}
		}
		throw new \InvalidArgumentException("Unknown camera preset \"$name\". Registered presets: " . implode(", ", array_keys($this->presets)));
	}

	public function getByIndex(int $index) : ?Preset{
		return array_values($this->presets)[$index] ?? null;
	}

	/**
	 * @return Preset[]
	 * @phpstan-return array<string, Preset>
	 */
	public function all() : array{
		return $this->presets;
	}

	/** @return string[] */
	public function getNames() : array{
		return array_keys($this->presets);
	}

	public function createPacket() : CameraPresetsPacket{
		return CameraPresetsPacket::create(array_values(array_map(fn(Preset $preset) => $preset->toProtocol(), $this->presets)));
	}

	public function sendTo(Player ...$players) : void{
		$packet = $this->createPacket();
		foreach($players as $player){
			if($player->isConnected()){
				$player->getNetworkSession()->sendDataPacket($packet);
			}
		}
	}

	public function sendToAll() : void{
		$this->sendTo(...array_values(Server::getInstance()->getOnlinePlayers()));
	}
}
