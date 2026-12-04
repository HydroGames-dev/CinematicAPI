<?php

declare(strict_types=1);

namespace cinematic\editor;

use cinematic\camera\CameraManager;
use cinematic\camera\Ease;
use cinematic\model\StopReason;
use cinematic\path\CameraPath;
use cinematic\path\Interpolation;
use cinematic\path\Keyframe;
use cinematic\path\PathManager;
use cinematic\path\PathPlayback;
use pocketmine\color\Color;
use pocketmine\item\Item;
use pocketmine\math\Vector3;
use pocketmine\player\Player;
use pocketmine\utils\TextFormat;
use pocketmine\world\particle\DustParticle;
use pocketmine\world\particle\FlameParticle;
use pocketmine\world\particle\HappyVillagerParticle;
use function array_pop;
use function array_search;
use function array_slice;
use function array_values;
use function count;
use function max;
use function min;
use function round;
use const PHP_FLOAT_MAX;

/**
 * An in-game editing session for one camera path.
 *
 * The player gets a hotbar of {@see EditorTool}s; the path is drawn with particles that only they can see.
 * Every operation is also available as a method (and through `/cinematic editor ...`).
 */
final class PathEditor{

	private const HISTORY_SIZE = 50;
	private const DEFAULT_SPEED = 5.0; //blocks per second used to guess the duration of new segments

	private int $selected = -1;
	private bool $dirty = false;
	private bool $open = false;
	private int $ticks = 0;
	private int $lastToolUse = -100;

	/** @phpstan-var list<array<mixed>> */
	private array $history = [];

	/** @phpstan-var array<int, Item> */
	private array $savedInventory = [];
	private int $savedHeldSlot = 0;
	private bool $savedAllowFlight = false;

	private ?PathPlayback $preview = null;

	public function __construct(
		private Player $player,
		private CameraPath $path,
		private PathManager $paths,
		private CameraManager $cameras
	){
		$this->selected = $path->count() - 1;
	}

	public function getPlayer() : Player{ return $this->player; }

	/** The path being edited (a working copy until saved). */
	public function getPath() : CameraPath{ return $this->path; }

	/** Index of the selected keyframe, -1 if none. */
	public function getSelected() : int{ return $this->selected; }

	public function getSelectedKeyframe() : ?Keyframe{
		return $this->path->getKeyframe($this->selected);
	}

	public function hasUnsavedChanges() : bool{ return $this->dirty; }

	public function isOpen() : bool{ return $this->open; }

	public function isPreviewing() : bool{ return $this->preview !== null && $this->preview->isRunning(); }

	// ------------------------------------------------------------------------------------------------------------
	// Session

	/** @internal use EditorManager::open() */
	public function open() : void{
		if($this->open){
			return;
		}
		$this->open = true;
		$inventory = $this->player->getInventory();
		$this->savedInventory = $inventory->getContents(true);
		$this->savedHeldSlot = $inventory->getHeldItemIndex();
		$this->savedAllowFlight = $this->player->getAllowFlight();

		$inventory->clearAll();
		foreach(EditorTool::cases() as $tool){
			$inventory->setItem($tool->getSlot(), $tool->createItem());
		}
		$inventory->setHeldItemIndex(0);
		$this->player->setAllowFlight(true);
		if($this->path->getWorld() === null){
			$this->path->world($this->player->getWorld()->getFolderName());
		}

		$this->player->sendMessage(TextFormat::AQUA . "Editing path \"{$this->path->getName()}\". " . TextFormat::GRAY . "Hold a tool to see what it does, use it with right-click/tap (sneak for the alternative). " . TextFormat::WHITE . "/cinematic editor help" . TextFormat::GRAY . " lists the commands.");
	}

	/**
	 * @internal use EditorManager::close()
	 */
	public function close(bool $save) : void{
		if(!$this->open){
			return;
		}
		$this->open = false;
		$this->stopPreview();
		if($save){
			$this->save();
		}
		if($this->player->isConnected()){
			$inventory = $this->player->getInventory();
			$inventory->setContents($this->savedInventory);
			$inventory->setHeldItemIndex($this->savedHeldSlot);
			$this->player->setAllowFlight($this->savedAllowFlight);
			if(!$this->savedAllowFlight){
				$this->player->setFlying(false);
			}
			$this->player->sendActionBarMessage("");
			$this->player->sendMessage(TextFormat::GRAY . "Left the path editor" . ($save ? " (saved)." : ($this->dirty ? TextFormat::RED . " without saving." : ".")));
		}
	}

	public function save() : void{
		$this->paths->save($this->path->copy());
		$this->dirty = false;
		$this->notify(TextFormat::GREEN . "Saved \"{$this->path->getName()}\" (" . $this->path->count() . " keyframes, " . round($this->path->getDuration(), 1) . "s)");
	}

	// ------------------------------------------------------------------------------------------------------------
	// Editing operations

	private function remember() : void{
		$this->history[] = $this->path->toArray();
		if(count($this->history) > self::HISTORY_SIZE){
			$this->history = array_values(array_slice($this->history, -self::HISTORY_SIZE));
		}
		$this->dirty = true;
	}

	public function undo() : bool{
		$snapshot = array_pop($this->history);
		if($snapshot === null){
			$this->notify(TextFormat::RED . "Nothing to undo");
			return false;
		}
		$this->path = CameraPath::fromArray($snapshot, $this->path->getName());
		$this->selected = min($this->selected, $this->path->count() - 1);
		$this->dirty = true;
		$this->notify("Undone");
		return true;
	}

	/**
	 * Adds a keyframe at the player's eyes with their current rotation.
	 *
	 * @param bool $afterSelected insert after the selected keyframe instead of at the end
	 */
	public function addKeyframe(bool $afterSelected = false) : Keyframe{
		$this->remember();
		$location = $this->player->getLocation();
		$position = $this->player->getEyePos();
		$index = $afterSelected && $this->selected >= 0 ? $this->selected + 1 : $this->path->count();
		$previous = $this->path->getKeyframe($index - 1);
		$duration = $previous === null ? 0.0 : max(0.5, min(20.0, round($previous->getPosition()->distance($position) / self::DEFAULT_SPEED, 1)));
		$keyframe = new Keyframe($position, $location->yaw, $location->pitch, null, $duration);
		$this->path->insert($index, $keyframe);
		$this->selected = $index;
		$this->notify(TextFormat::GREEN . "Added keyframe #" . ($index + 1) . ($duration > 0 ? " ({$duration}s)" : ""));
		return $keyframe;
	}

	public function select(int $index) : bool{
		if($this->path->getKeyframe($index) === null){
			return false;
		}
		$this->selected = $index;
		$this->notify("Selected keyframe #" . ($index + 1));
		return true;
	}

	public function selectNearest() : bool{
		$position = $this->player->getEyePos();
		$best = -1;
		$bestDistance = PHP_FLOAT_MAX;
		foreach($this->path->getKeyframes() as $index => $keyframe){
			$distance = $keyframe->getPosition()->distanceSquared($position);
			if($distance < $bestDistance){
				$bestDistance = $distance;
				$best = $index;
			}
		}
		return $best >= 0 && $this->select($best);
	}

	public function selectNext(int $direction = 1) : bool{
		$count = $this->path->count();
		if($count === 0){
			return false;
		}
		return $this->select((($this->selected + $direction) % $count + $count) % $count);
	}

	/**
	 * Moves the selected keyframe to the player's eyes (and rotation).
	 */
	public function moveSelected(bool $rotationOnly = false) : bool{
		$keyframe = $this->getSelectedKeyframe();
		if($keyframe === null){
			$this->notify(TextFormat::RED . "No keyframe selected");
			return false;
		}
		$this->remember();
		$location = $this->player->getLocation();
		if(!$rotationOnly){
			$keyframe->setPosition($this->player->getEyePos());
		}
		$keyframe->rotation($location->yaw, $location->pitch);
		$keyframe->lookAt(null);
		$this->notify(($rotationOnly ? "Rotated" : "Moved") . " keyframe #" . ($this->selected + 1));
		return true;
	}

	public function deleteSelected() : bool{
		if($this->getSelectedKeyframe() === null){
			$this->notify(TextFormat::RED . "No keyframe selected");
			return false;
		}
		$this->remember();
		$this->path->remove($this->selected);
		$this->notify(TextFormat::YELLOW . "Deleted keyframe #" . ($this->selected + 1));
		$this->selected = min($this->selected, $this->path->count() - 1);
		return true;
	}

	/** Sets how long the camera takes to reach the selected keyframe. */
	public function setDuration(float $seconds) : bool{
		$keyframe = $this->getSelectedKeyframe();
		if($keyframe === null){
			return false;
		}
		$this->remember();
		$keyframe->duration(max(0.0, round($seconds, 2)));
		$this->notify("Keyframe #" . ($this->selected + 1) . " reached in " . $keyframe->getDuration() . "s");
		return true;
	}

	public function adjustDuration(float $delta) : bool{
		$keyframe = $this->getSelectedKeyframe();
		return $keyframe !== null && $this->setDuration($keyframe->getDuration() + $delta);
	}

	/** Sets how long the camera stays at the selected keyframe. */
	public function setHold(float $seconds) : bool{
		$keyframe = $this->getSelectedKeyframe();
		if($keyframe === null){
			return false;
		}
		$this->remember();
		$keyframe->hold(max(0.0, round($seconds, 2)));
		$this->notify("Keyframe #" . ($this->selected + 1) . " holds " . $keyframe->getHold() . "s");
		return true;
	}

	public function setEase(Ease $ease) : bool{
		$keyframe = $this->getSelectedKeyframe();
		if($keyframe === null){
			return false;
		}
		$this->remember();
		$keyframe->ease($ease);
		$this->notify("Keyframe #" . ($this->selected + 1) . " easing: " . $ease->value);
		return true;
	}

	public function cycleEase(int $direction = 1) : bool{
		$keyframe = $this->getSelectedKeyframe();
		if($keyframe === null){
			return false;
		}
		$cases = Ease::cases();
		$index = (int) array_search($keyframe->getEase(), $cases, true);
		$count = count($cases);
		return $this->setEase($cases[(($index + $direction) % $count + $count) % $count]);
	}

	/**
	 * Makes the selected keyframe look at a point (null = use its own rotation again).
	 */
	public function setLookAt(?Vector3 $target) : bool{
		$keyframe = $this->getSelectedKeyframe();
		if($keyframe === null){
			return false;
		}
		$this->remember();
		$keyframe->lookAt($target);
		$this->notify($target === null ? "Keyframe #" . ($this->selected + 1) . " uses its own rotation" : "Keyframe #" . ($this->selected + 1) . " looks at " . round($target->x, 1) . " " . round($target->y, 1) . " " . round($target->z, 1));
		return true;
	}

	public function setInterpolation(Interpolation $interpolation) : void{
		$this->remember();
		$this->path->interpolation($interpolation);
		$this->notify("Interpolation: " . $interpolation->value);
	}

	public function setLooping(bool $loop) : void{
		$this->remember();
		$this->path->loop($loop);
		$this->notify($loop ? "The path now loops" : "The path no longer loops");
	}

	/** Spreads the total duration so the camera moves at a constant speed. */
	public function setSpeed(float $blocksPerSecond) : void{
		$this->remember();
		$this->path->setSpeed($blocksPerSecond);
		$this->notify("Constant speed " . $blocksPerSecond . " blocks/s (" . round($this->path->getDuration(), 1) . "s)");
	}

	public function setTotalDuration(float $seconds) : void{
		$this->remember();
		$this->path->setTotalDuration($seconds);
		$this->notify("Total duration " . round($this->path->getDuration(), 1) . "s");
	}

	// ------------------------------------------------------------------------------------------------------------
	// Preview

	public function preview(bool $fromSelected = false) : bool{
		if($this->path->count() < 2){
			$this->notify(TextFormat::RED . "Add at least 2 keyframes first");
			return false;
		}
		$path = $this->path->copy();
		if($fromSelected && $this->selected > 0){
			for($i = 0; $i < $this->selected && $path->count() > 2; ++$i){
				$path->remove(0);
			}
		}
		$this->stopPreview();
		$this->preview = (new PathPlayback($path))->clearOnFinish();
		$this->cameras->get($this->player)->play($this->preview);
		$this->notify("Previewing (" . round($path->getDuration(), 1) . "s). Use any tool to stop.");
		return true;
	}

	public function stopPreview() : void{
		if($this->preview !== null){
			if($this->preview->isRunning() && $this->player->isConnected()){
				$this->cameras->get($this->player)->stop(true, StopReason::STOPPED);
			}
			$this->preview = null;
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Tools

	/**
	 * @internal called by the listener when the player uses a tool
	 */
	public function useTool(EditorTool $tool, bool $sneaking) : void{
		if($this->ticks - $this->lastToolUse < 4){
			return; //the client often sends two use packets for one tap
		}
		$this->lastToolUse = $this->ticks;
		if($this->isPreviewing()){
			$this->stopPreview();
			$this->notify("Preview stopped");
			return;
		}
		switch($tool){
			case EditorTool::ADD:
				$this->addKeyframe($sneaking);
				break;
			case EditorTool::SELECT:
				if($sneaking){
					$this->selectNext();
				}else{
					$this->selectNearest();
				}
				break;
			case EditorTool::MOVE:
				$this->moveSelected($sneaking);
				break;
			case EditorTool::DELETE:
				if($sneaking){
					$this->undo();
				}else{
					$this->deleteSelected();
				}
				break;
			case EditorTool::TIMING:
				$this->adjustDuration($sneaking ? -0.5 : 0.5);
				break;
			case EditorTool::EASE:
				$this->cycleEase($sneaking ? -1 : 1);
				break;
			case EditorTool::LOOK_AT:
				if($sneaking){
					$this->setLookAt(null);
				}else{
					$block = $this->player->getTargetBlock(128);
					if($block === null){
						$this->notify(TextFormat::RED . "Look at a block first");
					}else{
						$this->setLookAt($block->getPosition()->add(0.5, 0.5, 0.5));
					}
				}
				break;
			case EditorTool::PREVIEW:
				$this->preview($sneaking);
				break;
			case EditorTool::SAVE:
				break; //handled by the EditorManager (closes the session)
		}
	}

	// ------------------------------------------------------------------------------------------------------------
	// Display

	private function notify(string $message) : void{
		if($this->player->isConnected()){
			$this->player->sendTip($message);
		}
	}

	/**
	 * @internal called every tick
	 */
	public function tick() : void{
		$this->ticks++;
		if(!$this->player->isConnected()){
			return;
		}
		if($this->ticks % 10 === 0 && !$this->isPreviewing()){
			$this->drawPath();
		}
		if($this->ticks % 10 === 5){
			$this->player->sendActionBarMessage($this->getStatusLine());
		}
	}

	public function getStatusLine() : string{
		$line = TextFormat::AQUA . $this->path->getName() . TextFormat::DARK_GRAY . " | " . TextFormat::WHITE . $this->path->count() . TextFormat::GRAY . " keyframes"
			. TextFormat::DARK_GRAY . " | " . TextFormat::WHITE . round($this->path->getDuration(), 1) . "s"
			. TextFormat::DARK_GRAY . " | " . TextFormat::GRAY . $this->path->getInterpolation()->value . ($this->path->isLooping() ? ", loop" : "");
		$keyframe = $this->getSelectedKeyframe();
		if($keyframe !== null){
			$line .= "\n" . TextFormat::YELLOW . "#" . ($this->selected + 1) . TextFormat::GRAY . " in " . TextFormat::WHITE . $keyframe->getDuration() . "s"
				. TextFormat::GRAY . " hold " . TextFormat::WHITE . $keyframe->getHold() . "s"
				. TextFormat::GRAY . " ease " . TextFormat::WHITE . $keyframe->getEase()->value
				. ($keyframe->getLookAt() !== null ? TextFormat::GOLD . " look-at" : "");
		}
		if($this->dirty){
			$line .= TextFormat::RED . " *";
		}
		return $line;
	}

	private function drawPath() : void{
		$world = $this->player->getWorld();
		if($this->path->getWorld() !== null && $this->path->getWorld() !== $world->getFolderName()){
			return;
		}
		$viewers = [$this->player];
		$pathColor = new DustParticle(new Color(80, 200, 255));
		$directionColor = new DustParticle(new Color(255, 220, 60));
		$lookAtColor = new DustParticle(new Color(255, 120, 40));

		$duration = $this->path->getDuration();
		if($this->path->count() >= 2 && $duration > 0){
			$steps = (int) min(240, max(16, $duration * 6));
			for($i = 0; $i <= $steps; ++$i){
				$world->addParticle($this->path->sample($duration * $i / $steps)->position, $pathColor, $viewers);
			}
		}

		foreach($this->path->getKeyframes() as $index => $keyframe){
			$position = $keyframe->getPosition();
			$world->addParticle($position, $index === $this->selected ? new HappyVillagerParticle() : new FlameParticle(), $viewers);
			$direction = $keyframe->getRotation()->toDirection();
			for($d = 1; $d <= 3; ++$d){
				$world->addParticle($position->addVector($direction->multiply($d * 0.4)), $directionColor, $viewers);
			}
			$lookAt = $keyframe->getLookAt();
			if($index === $this->selected && $lookAt !== null){
				$distance = $position->distance($lookAt);
				$steps = (int) min(32, max(2, $distance * 2));
				for($i = 0; $i <= $steps; ++$i){
					$world->addParticle($position->addVector($lookAt->subtractVector($position)->multiply($i / $steps)), $lookAtColor, $viewers);
				}
			}
		}
	}
}
