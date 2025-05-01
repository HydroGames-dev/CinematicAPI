<?php

namespace cinematic;

use cinematic\CameraAPI;
use pocketmine\utils\SingletonTrait;
use pocketmine\block\utils\DyeColor;
use pocketmine\math\Vector2;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\types\hud\{HudElement, HudVisibility};
use pocketmine\network\mcpe\protocol\SetHudPacket;
use pocketmine\player\Player;
use pocketmine\Server;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstructionEaseType;

class CameraTest{
	use SingletonTrait;

	private $savedPositon = null;

	public function hideHud(Player $player){
		$pk = SetHudPacket::create(
			[
				HudElement::PAPER_DOLL,
				HudElement::ARMOR,
				HudElement::TOOLTIPS,
				HudElement::TOUCH_CONTROLS,
				HudElement::CROSSHAIR,
				HudElement::HOTBAR,
				HudElement::HEALTH,
				HudElement::FOOD,
				HudElement::AIR_BUBBLES,
				HudElement::HORSE_HEALTH,
				HudElement::STATUS_EFFECTS,
				HudElement::ITEM_TEXT
		], HudVisibility::HIDE);
		$player->getNetworkSession()->sendDataPacket($pk);
	}

	public function showHud(Player $player){
		$packet = SetHudPacket::create(
			[
				HudElement::PAPER_DOLL,
				HudElement::ARMOR,
				HudElement::TOOLTIPS,
				HudElement::TOUCH_CONTROLS,
				HudElement::CROSSHAIR,
				HudElement::HOTBAR,
				HudElement::HEALTH,
				HudElement::FOOD,
				HudElement::AIR_BUBBLES,
				HudElement::HORSE_HEALTH,
				HudElement::STATUS_EFFECTS,
				HudElement::ITEM_TEXT
			], HudVisibility::RESET);
		$player->getNetworkSession()->sendDataPacket($packet);
	}

	public function makeFadeEffect(Player $player){
		$cam = new CameraAPI($player);
		$cam->addFade(DyeColor::BLACK(), 0.1, 0.5, 0.1);
		$cam->resetCamera();
	}

	public function createZoomInEffect(Player $player){
		$cam = new CameraAPI($player);
		$directionVector = $player->getDirectionVector()->normalize()->multiply(16);
		$pos = $player->getEyePos()->addVector($directionVector);
		$yaw = $player->getLocation()->getYaw();
		$pitch = $player->getLocation()->getPitch();
		$cam->setCamera(
			0,
			$pos,
			CameraSetInstructionEaseType::IN_OUT_QUINT,
			0.05,
			null,
			$pitch,
			$yaw
		);
	}

	public function createZoomOutEffect(Player $player){
		$cam = new CameraAPI($player);
		$cam->setCamera(0, $player->getEyePos(), CameraSetInstructionEaseType::IN_OUT_QUINT, 0.05);
		$cam->resetCamera();
	}

	public function setTargetAt(Player $player, Vector3 $vector){
		$cam = new CameraAPI($player);
		$cam->setCameraTarget($vector);
	}

	public function followPlayer(Player $player){
		$cam = new CameraAPI($player);
		$cam->setTestCamera(
			$cam->getPreset("follow_orbit"),
			$player->getEyePos()->add(0, 6, 0),
			CameraSetInstructionEaseType::IN_OUT_CIRC,
			0.2,
			null,
			0,
			0,
			new Vector2(0.0,0.0),
			new Vector3(0.0, 5.0, 0.0),
			false
		);
	}

	public function createAnimationMap1(Player $player){
		$cam = new CameraAPI($player);
		$cam->startTiming(function (CameraAPI $cam, int $seconds, Player $player): void{
			if($player->isSneaking()){
				$player->setInvisible(false);
				$this->showHud($player);
				$player->teleport(Server::getInstance()->getWorldManager()->getWorldByName("TestWorld")->getSafeSpawn());
				$cam->stopRunning();
				Server::getInstance()->getLogger()->info("Stopped Camera (Skipped)");
			}
			$remainingTime = 27 - $seconds;
			$xpProgress = max(0, min(1, $remainingTime / 27));
			$player->getXpManager()->setXpProgress($xpProgress);
			$player->sendActionBarMessage(
				"§dSneak §7- §eto Skip CutScene.§r\n".
				"§5Time Left §7- §3{$remainingTime} seconds§r"
			);
			switch($seconds){
				case 0:
					Server::getInstance()->getLogger()->info("Playing Camera");
					$this->hideHud($player);
					$player->setInvisible(true);
					//$cam->addFade(DyeColor::BLACK(), 0.1, 1.2, 0.1);
					break;
				case 1:
					$pos = new Vector3(53, 119, -55);
					$lookat = new Vector3(23, 100, -23);
					$cam->setCamera(0, $pos, CameraSetInstructionEaseType::LINEAR, 1.0, $lookat);
					break;
				case 3:
					$player->sendTitle("§3Speed §eUHC");
					break;
				case 5:
					$pos = new Vector3(-34, 111, -34);
					$lookat = new Vector3(-23, 100, -23);
					$cam->setCamera(0, $pos, CameraSetInstructionEaseType::LINEAR, 1.0, $lookat);
					break;
				case 7:
					$player->sendTitle("§dPresented By");
					break;
				case 9:
					$pos = new Vector3(-33, 111, 33);
					$lookat = new Vector3(-23, 100, 23);
					$cam->setCamera(0, $pos, CameraSetInstructionEaseType::LINEAR, 1.0, $lookat);
					break;
				case 11:
					$player->sendTitle("§gHydro§9Games §3Network");
					break;
				case 13:
					// $cam->addFade(DyeColor::BLACK(), 0.1, 1.3, 0.1);
					$cam->resetCamera();
					$player->teleport(new Vector3(-80, 87, -50));
					$pos = new Vector3(-80, 87, -50);
					$lookat = new Vector3(-87, 81, 44);
					$cam->setCamera(0, $pos, CameraSetInstructionEaseType::LINEAR, 1.0, $lookat, 0, 2);
					break;
				case 15:
					$player->sendTitle("§eExplore the Mines§r", "§aGather Resources & Gear Up§r");
					break;
				case 17:
					// $cam->addFade(DyeColor::BLACK(), 0.1, 1.3, 0.1);
					$cam->resetCamera();
					$player->teleport(new Vector3(0, 86, -25));
					$pos = new Vector3(0, 86, -25);
					$lookat = new Vector3(0, 85, -15);
					$cam->setCamera(0, $pos, CameraSetInstructionEaseType::LINEAR, 1.0, $lookat);
					break;
				case 19:
					$player->sendTitle("§aKill Other Players§r", "§e& Steal their Loot!");
					break;
				case 21:
					$pos = new Vector3(0, 87, 29);
					$lookat = new Vector3(0, 85, 15);
					$pitch = 0;
					$yaw = 2;
					$cam->setCamera(0, $pos, CameraSetInstructionEaseType::LINEAR, 1.0, $lookat, $pitch, $yaw);
					break;
				case 23:
					$pos = new Vector3(0, 115, 0);
					$lookat = new Vector3(0, 92, 0);
					//$cam->addFade(DyeColor::BLACK(), 0.1, 1.2, 0.1);
					$cam->setCamera(0, $pos, CameraSetInstructionEaseType::LINEAR, 1.0, $lookat);
					$player->sendTitle("§aLast One Standing§r", "§eWins");
					break;
				case 25:
					$player->sendTitle("§aGood Luck§r");
					//$cam->addFade(DyeColor::BLACK(), 0.1, 1.2, 0.1);
					$player->setInvisible(false);
					$this->showHud($player);
					$player->teleport(Server::getInstance()->getWorldManager()->getWorldByName("TestWorld")->getSafeSpawn());
					Server::getInstance()->getLogger()->info("Stopped Camera");
					$cam->stopRunning();
					$player->getXpManager()->setXpAndProgress(0, 0.0);
					break;
			}
		}, 27);
	}
}