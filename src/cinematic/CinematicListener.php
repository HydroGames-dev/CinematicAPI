<?php

declare(strict_types=1);

namespace cinematic;

use cinematic\editor\EditorTool;
use cinematic\model\StopReason;
use cinematic\replay\ReplayFrame;
use pocketmine\event\block\BlockBreakEvent;
use pocketmine\event\block\BlockBurnEvent;
use pocketmine\event\block\BlockDeathEvent;
use pocketmine\event\block\BlockExplodeEvent;
use pocketmine\event\block\BlockFormEvent;
use pocketmine\event\block\BlockGrowEvent;
use pocketmine\event\block\BlockMeltEvent;
use pocketmine\event\block\BlockPlaceEvent;
use pocketmine\event\block\BlockSpreadEvent;
use pocketmine\event\block\LeavesDecayEvent;
use pocketmine\event\block\StructureGrowEvent;
use pocketmine\event\entity\EntityDamageByEntityEvent;
use pocketmine\event\entity\EntityDamageEvent;
use pocketmine\event\entity\EntityDeathEvent;
use pocketmine\event\entity\EntityExplodeEvent;
use pocketmine\event\inventory\InventoryTransactionEvent;
use pocketmine\event\Listener;
use pocketmine\event\player\PlayerBucketEmptyEvent;
use pocketmine\event\player\PlayerBucketFillEvent;
use pocketmine\event\player\PlayerChatEvent;
use pocketmine\event\player\PlayerDeathEvent;
use pocketmine\event\player\PlayerDropItemEvent;
use pocketmine\event\player\PlayerInteractEvent;
use pocketmine\event\player\PlayerItemUseEvent;
use pocketmine\event\player\PlayerJoinEvent;
use pocketmine\event\player\PlayerMissSwingEvent;
use pocketmine\event\player\PlayerQuitEvent;
use pocketmine\event\player\PlayerRespawnEvent;
use pocketmine\event\player\PlayerToggleSneakEvent;
use pocketmine\event\server\DataPacketReceiveEvent;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\AnimatePacket;
use pocketmine\player\Player;
use pocketmine\world\World;
use function spl_object_id;

/**
 * Connects CinematicAPI to the server: presets on join, cleanup on quit, cutscene skipping, editor tools and replay
 * recording hooks.
 *
 * @internal
 */
final class CinematicListener implements Listener{

	/** @phpstan-var array<int, int> player id => server tick of the last recorded swing */
	private array $lastSwing = [];

	public function __construct(private Loader $plugin){}

	// ------------------------------------------------------------------------------------------------------------
	// Lifecycle

	public function onJoin(PlayerJoinEvent $event) : void{
		$this->plugin->getPresetRegistry()->sendTo($event->getPlayer());
	}

	/**
	 * @priority LOWEST
	 */
	public function onQuit(PlayerQuitEvent $event) : void{
		$player = $event->getPlayer();
		//editor first: gives the real inventory back before the player data is saved
		$this->plugin->getEditorManager()->close($player);
		$this->plugin->getCutsceneManager()->stop($player, StopReason::DISCONNECTED);
		$this->plugin->getReplayManager()->stopWatching($player);
		$this->plugin->getCameraManager()->remove($player);
		unset($this->lastSwing[$player->getId()]);
	}

	/**
	 * Sneaking skips a skippable cutscene.
	 */
	public function onSneak(PlayerToggleSneakEvent $event) : void{
		if($event->isSneaking()){
			$this->plugin->getCutsceneManager()->skip($event->getPlayer());
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Editor tools

	/**
	 * @priority LOW
	 */
	public function onItemUse(PlayerItemUseEvent $event) : void{
		$player = $event->getPlayer();
		if($this->plugin->getEditorManager()->handleItemUse($player, $event->getItem(), $player->isSneaking())){
			$event->cancel();
		}
	}

	/**
	 * @priority LOW
	 */
	public function onInteract(PlayerInteractEvent $event) : void{
		$item = $event->getItem();
		if(EditorTool::fromItem($item) === null){
			return;
		}
		$event->cancel();
		if($event->getAction() === PlayerInteractEvent::RIGHT_CLICK_BLOCK){
			$player = $event->getPlayer();
			$this->plugin->getEditorManager()->handleItemUse($player, $item, $player->isSneaking());
		}
	}

	public function onDrop(PlayerDropItemEvent $event) : void{
		if(EditorTool::fromItem($event->getItem()) !== null){
			$event->cancel();
		}
	}

	public function onInventoryTransaction(InventoryTransactionEvent $event) : void{
		if($this->plugin->getEditorManager()->isEditing($event->getTransaction()->getSource())){
			$event->cancel();
		}
	}

	/**
	 * @priority LOW
	 */
	public function onBreakWithTool(BlockBreakEvent $event) : void{
		if(EditorTool::fromItem($event->getItem()) !== null){
			$event->cancel();
		}
	}

	/**
	 * @priority LOW
	 */
	public function onPlaceWithTool(BlockPlaceEvent $event) : void{
		if(EditorTool::fromItem($event->getItem()) !== null){
			$event->cancel();
		}
	}

	/**
	 * @priority HIGH
	 */
	public function onEditorDeath(PlayerDeathEvent $event) : void{
		if($this->plugin->getEditorManager()->isEditing($event->getPlayer())){
			$event->setKeepInventory(true);
			$event->setDrops([]);
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Replay recording: blocks

	private function blockChanged(World $world, Vector3 $position) : void{
		$this->plugin->getReplayManager()->notifyBlockChange($world, $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordBreak(BlockBreakEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordPlace(BlockPlaceEvent $event) : void{
		$world = $event->getPlayer()->getWorld();
		foreach($event->getTransaction()->getBlocks() as [$x, $y, $z, $_]){
			$this->blockChanged($world, new Vector3($x, $y, $z));
		}
	}

	/**
	 * @priority MONITOR
	 */
	public function recordStructure(StructureGrowEvent $event) : void{
		$world = $event->getBlock()->getPosition()->getWorld();
		foreach($event->getTransaction()->getBlocks() as [$x, $y, $z, $_]){
			$this->blockChanged($world, new Vector3($x, $y, $z));
		}
	}

	/**
	 * @priority MONITOR
	 */
	public function recordBurn(BlockBurnEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordForm(BlockFormEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordGrow(BlockGrowEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordMelt(BlockMeltEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordSpread(BlockSpreadEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordBlockDeath(BlockDeathEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordDecay(LeavesDecayEvent $event) : void{
		$position = $event->getBlock()->getPosition();
		$this->blockChanged($position->getWorld(), $position);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordEntityExplosion(EntityExplodeEvent $event) : void{
		$world = $event->getPosition()->getWorld();
		foreach($event->getBlockList() as $block){
			$this->blockChanged($world, $block->getPosition());
		}
	}

	/**
	 * @priority MONITOR
	 */
	public function recordBlockExplosion(BlockExplodeEvent $event) : void{
		$world = $event->getPosition()->getWorld();
		foreach($event->getAffectedBlocks() as $block){
			$this->blockChanged($world, $block->getPosition());
		}
	}

	/**
	 * @priority MONITOR
	 */
	public function recordBucketEmpty(PlayerBucketEmptyEvent $event) : void{
		$clicked = $event->getBlockClicked()->getPosition();
		$this->blockChanged($clicked->getWorld(), $clicked);
		$this->blockChanged($clicked->getWorld(), $clicked->getSide($event->getBlockFace()));
	}

	/**
	 * @priority MONITOR
	 */
	public function recordBucketFill(PlayerBucketFillEvent $event) : void{
		$clicked = $event->getBlockClicked()->getPosition();
		$this->blockChanged($clicked->getWorld(), $clicked);
	}

	// ------------------------------------------------------------------------------------------------------------
	// Replay recording: entities

	private function recordSwing(Player $player) : void{
		$tick = $this->plugin->getServer()->getTick();
		$id = $player->getId();
		if(($this->lastSwing[$id] ?? -10) > $tick - 3){
			return; //clients may send many swing packets per click
		}
		$this->lastSwing[$id] = $tick;
		$this->plugin->getReplayManager()->notifyEntityEvent($player, ReplayFrame::EVENT_SWING);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordSwingPacket(DataPacketReceiveEvent $event) : void{
		$packet = $event->getPacket();
		if($packet instanceof AnimatePacket && $packet->action === AnimatePacket::ACTION_SWING_ARM){
			$player = $event->getOrigin()->getPlayer();
			if($player !== null){
				$this->recordSwing($player);
			}
		}
	}

	/**
	 * @priority MONITOR
	 */
	public function recordMissSwing(PlayerMissSwingEvent $event) : void{
		$this->recordSwing($event->getPlayer());
	}

	/**
	 * @priority MONITOR
	 */
	public function recordDamage(EntityDamageEvent $event) : void{
		$replays = $this->plugin->getReplayManager();
		$replays->notifyEntityEvent($event->getEntity(), ReplayFrame::EVENT_HURT);
		if($event instanceof EntityDamageByEntityEvent){
			$damager = $event->getDamager();
			if($damager instanceof Player){
				$this->recordSwing($damager);
			}elseif($damager !== null){
				$replays->notifyEntityEvent($damager, ReplayFrame::EVENT_SWING);
			}
		}
	}

	/**
	 * @priority MONITOR
	 */
	public function recordDeath(EntityDeathEvent $event) : void{
		$this->plugin->getReplayManager()->notifyEntityEvent($event->getEntity(), ReplayFrame::EVENT_DEATH);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordRespawn(PlayerRespawnEvent $event) : void{
		$this->plugin->getReplayManager()->notifyEntityEvent($event->getPlayer(), ReplayFrame::EVENT_RESPAWN);
	}

	/**
	 * @priority MONITOR
	 */
	public function recordChat(PlayerChatEvent $event) : void{
		$this->plugin->getReplayManager()->notifyChat($event->getPlayer(), $event->getMessage());
	}
}
