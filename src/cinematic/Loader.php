<?php

namespace cinematic;

use pocketmine\command\Command;
use pocketmine\plugin\PluginBase;
use pocketmine\utils\Config;
use cinematic\CinematicCommand;
class Loader extends PluginBase {

	public static Loader $instance;
	public ?Config $config = null;

	public function onLoad(): void{
		self::$instance = $this;
	}

	public function onEnable(): void{
		$this->config = new Config($this->getDataFolder() . "/cinematic.json");
		$this->getServer()->getPluginManager()->registerEvents(new CameraListener(), $this);
		$this->registerCommand(
			new CinematicCommand("cinematic", "Camera System", "cinematic.command.editor", ["cm"])
		);
	}

	/**
	 * @return void
	 */
	public function onDisable(): void{
		$this->config->save();
		$this->getServer()->getLogger()->info("[Cinematic] Disabling...");
	}

	/**
	 * @param Command ...$commands
	 * @return void
	 */
	public function registerCommand(Command ...$commands): void{
		foreach($commands as $command){
			$this->getServer()->getCommandMap()->register("cm", $command);
		}
		$this->getServer()->getLogger()->info("[Cinematic] Registered Commands!");
	}

	/**
	 * @return static
	 */
	public static function getInstance() : self {
		return self::$instance;
	}

	/**
     * @return Config
     */
    public function getPluginConfig(): ?Config {    
		return $this->config;
    }
}