<?php

namespace cinematic;

use cinematic\Camera;
use cinematic\CameraAPI;
use cinematic\Loader;
use pocketmine\command\Command;
use pocketmine\command\CommandSender;
use pocketmine\player\Player;
use pocketmine\Server;

class CinematicCommand extends Command {

	/** @var CameraAPI[] */
	public array $apiList = [];
	
	/**
	 * @param string $name
	 * @param string $description
	 * @param string|null $permission
	 * @param array $aliases
	 */
	public function __construct(string $name, string $description, ?string $permission, array $aliases = []){
		parent::__construct($name, $description, "", $aliases);
		parent::setPermission($permission);
	}
	/**
	 * @param CommandSender $sender
	 * @param string $commandLabel
	 * @param array $args
	 * @return void
	 */
	public function execute(CommandSender $sender, string $commandLabel, array $args): void{
		if(!$sender->hasPermission("cinematic.command.editor")){
			$sender->sendMessage("§cNo Permission to run this command.");
			return;
		}
		if(count($args) === 0){
			$sender->sendMessage("§cUnknown command. Try /cam help for more details");
			return;
		}
		if($sender instanceof Player){
			if(!Server::getInstance()->isOp($sender->getName())){
				$sender->sendMessage("§cNo Permission to run this command.");
				return;
			}
			$name = $sender->getName();
			switch($args[0]){
				case "help":
					$sender->sendMessage(
						'§8-=[§a+§8]§b=-§bCamera System Commands§b-=§8[§a+§8]=-' . "\n" .
						'§e/cam help - §7Shows this message.' . "\n" .
						'§e/cam hide - §7hide your hud.' . "\n" .
						'§e/cam show - §7show your hud.' . "\n" .
						'§e/cam reset - §7reset camera.' . "\n" .
						'§8-=[§a+§8]=- §8[§dH§6G§8] -=[§a+§8]=-'
					);
				break;
				case "hide":
					$api = new CameraAPI($sender);
					$api->hideHud();
					break;
				case "show":
					$api = new CameraAPI($sender);
					$api->showHud();
					break;
				case "reset":
					$api = new CameraAPI($sender);
					$api->resetCamera();
					break;
				case "test":
					$sender->teleport(Server::getInstance()->getWorldManager()->getWorldByName("TestWorld")->getSafeSpawn());
					Camera::getInstance()->createAnimationMap1($sender);
					break;
			}
		}
    }
}