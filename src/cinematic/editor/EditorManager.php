<?php

declare(strict_types=1);

namespace cinematic\editor;

use cinematic\camera\CameraManager;
use cinematic\path\CameraPath;
use cinematic\path\PathManager;
use pocketmine\item\Item;
use pocketmine\player\Player;
use function array_values;
use function spl_object_id;

/**
 * Keeps the in-game path editing sessions.
 *
 * ```php
 * Cinematic::editors()->open($player, "castle_intro");  // edit (or create) a saved path
 * ```
 */
final class EditorManager{

	/**
	 * @var PathEditor[]
	 * @phpstan-var array<int, PathEditor>
	 */
	private array $editors = [];

	public function __construct(
		private PathManager $paths,
		private CameraManager $cameras
	){}

	/**
	 * Starts editing a path. A saved path with that name is loaded (as a working copy), otherwise a new one is created.
	 * Any session the player already had is closed without saving.
	 *
	 * @throws \InvalidArgumentException if the name is not a valid file name
	 */
	public function open(Player $player, CameraPath|string $path) : PathEditor{
		if($path instanceof CameraPath){
			$working = $path->copy();
		}else{
			if(!PathManager::isValidName($path)){
				throw new \InvalidArgumentException("Invalid path name \"$path\" (letters, digits, _ - . only, max 64)");
			}
			$working = $this->paths->get($path)?->copy() ?? CameraPath::create($path);
		}
		$this->close($player);
		$editor = new PathEditor($player, $working, $this->paths, $this->cameras);
		$this->editors[spl_object_id($player)] = $editor;
		$editor->open();
		return $editor;
	}

	public function get(Player $player) : ?PathEditor{
		return $this->editors[spl_object_id($player)] ?? null;
	}

	public function isEditing(Player $player) : bool{
		return isset($this->editors[spl_object_id($player)]);
	}

	/**
	 * @return PathEditor[]
	 * @phpstan-return list<PathEditor>
	 */
	public function getAll() : array{
		return array_values($this->editors);
	}

	/**
	 * Ends a player's editing session and gives their inventory back.
	 */
	public function close(Player $player, bool $save = false) : bool{
		$id = spl_object_id($player);
		$editor = $this->editors[$id] ?? null;
		if($editor === null){
			return false;
		}
		unset($this->editors[$id]);
		$editor->close($save);
		return true;
	}

	public function closeAll(bool $save = false) : void{
		foreach($this->editors as $editor){
			$editor->close($save);
		}
		$this->editors = [];
	}

	/**
	 * @internal called by the listener when an item is used
	 * @return bool whether the item was an editor tool (the event should then be cancelled)
	 */
	public function handleItemUse(Player $player, Item $item, bool $sneaking) : bool{
		$tool = EditorTool::fromItem($item);
		if($tool === null){
			return false;
		}
		$editor = $this->get($player);
		if($editor === null){
			//a stray tool (e.g. after a crash): remove it
			$player->getInventory()->remove($item);
			return true;
		}
		if($tool === EditorTool::SAVE){
			$this->close($player, !$sneaking);
			return true;
		}
		$editor->useTool($tool, $sneaking);
		return true;
	}

	public function tick() : void{
		foreach($this->editors as $id => $editor){
			if(!$editor->getPlayer()->isConnected()){
				unset($this->editors[$id]);
				continue;
			}
			$editor->tick();
		}
	}
}
