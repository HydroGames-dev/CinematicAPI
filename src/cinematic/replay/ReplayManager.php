<?php

declare(strict_types=1);

namespace cinematic\replay;

use cinematic\camera\CameraManager;
use cinematic\model\StopReason;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;
use pocketmine\player\Player;
use pocketmine\Server;
use pocketmine\world\World;
use Symfony\Component\Filesystem\Path;
use function array_values;
use function basename;
use function file_exists;
use function file_get_contents;
use function file_put_contents;
use function glob;
use function is_dir;
use function mkdir;
use function preg_match;
use function sort;
use function spl_object_id;
use function strtolower;
use function unlink;

/**
 * Keeps track of recordings, saved replays (`plugin_data/CinematicAPI/replays/*.replay`) and running playbacks.
 */
final class ReplayManager{

	public const FILE_EXTENSION = ".replay";

	/**
	 * @var ReplayRecorder[]
	 * @phpstan-var array<string, ReplayRecorder>
	 */
	private array $recorders = [];

	/**
	 * @var ReplayPlayer[]
	 * @phpstan-var array<int, ReplayPlayer>
	 */
	private array $playbacks = [];

	/**
	 * @var Replay[]
	 * @phpstan-var array<string, Replay>
	 */
	private array $cache = [];

	private bool $autoSave = true;

	public function __construct(
		private string $directory,
		private \Logger $logger,
		private CameraManager $cameras
	){
		if(!is_dir($directory)){
			mkdir($directory, 0777, true);
		}
	}

	public function getDirectory() : string{
		return $this->directory;
	}

	public static function isValidName(string $name) : bool{
		return preg_match('/^[A-Za-z0-9_\-.]{1,64}$/', $name) === 1;
	}

	/** Whether finished recordings are saved to disk automatically (default true). */
	public function setAutoSave(bool $autoSave) : void{
		$this->autoSave = $autoSave;
	}

	public function isAutoSaving() : bool{
		return $this->autoSave;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Recording

	/**
	 * Creates a recorder. Configure it and call `start()`.
	 *
	 * @throws \InvalidArgumentException if the name is invalid or already being recorded
	 */
	public function record(string $name, World $world) : ReplayRecorder{
		if(!self::isValidName($name)){
			throw new \InvalidArgumentException("Invalid replay name \"$name\" (letters, digits, _ - . only, max 64)");
		}
		$existing = $this->recorders[strtolower($name)] ?? null;
		if($existing !== null){
			if($existing->isRecording()){
				throw new \InvalidArgumentException("A recording called \"$name\" is already running");
			}
			//prepared but never started: release the name
			$existing->discard();
			unset($this->recorders[strtolower($name)]);
		}
		$recorder = new ReplayRecorder($name, $world, function(ReplayRecorder $recorder, ?Replay $replay) : void{
			if(($this->recorders[strtolower($recorder->getName())] ?? null) === $recorder){
				unset($this->recorders[strtolower($recorder->getName())]);
			}
			if($replay !== null){
				$this->cache[strtolower($replay->getName())] = $replay;
				if($this->autoSave){
					try{
						$this->save($replay);
					}catch(\Throwable $e){
						$this->logger->error("Could not save replay \"{$replay->getName()}\": " . $e->getMessage());
					}
				}
			}
		});
		$this->recorders[strtolower($name)] = $recorder;
		return $recorder;
	}

	public function getRecorder(string $name) : ?ReplayRecorder{
		return $this->recorders[strtolower($name)] ?? null;
	}

	public function isRecording(string $name) : bool{
		return $this->getRecorder($name)?->isRecording() ?? false;
	}

	/**
	 * @return ReplayRecorder[]
	 * @phpstan-return list<ReplayRecorder>
	 */
	public function getRecorders() : array{
		return array_values($this->recorders);
	}

	/**
	 * Stops (and saves) every running recording.
	 */
	public function stopAllRecordings() : void{
		foreach($this->recorders as $recorder){
			if($recorder->isRecording()){
				$recorder->stop();
			}else{
				$recorder->discard();
			}
		}
		$this->recorders = [];
	}

	// ------------------------------------------------------------------------------------------------------------
	// Storage

	public function getFile(string $name) : string{
		return Path::join($this->directory, $name . self::FILE_EXTENSION);
	}

	public function save(Replay $replay) : void{
		if(!self::isValidName($replay->getName())){
			throw new \InvalidArgumentException("Invalid replay name \"{$replay->getName()}\"");
		}
		if(file_put_contents($this->getFile($replay->getName()), $replay->encode()) === false){
			throw new \RuntimeException("Could not write " . $this->getFile($replay->getName()));
		}
		$this->cache[strtolower($replay->getName())] = $replay;
	}

	public function has(string $name) : bool{
		return isset($this->cache[strtolower($name)]) || (self::isValidName($name) && file_exists($this->getFile($name)));
	}

	/**
	 * Loads a saved replay (cached after the first load).
	 *
	 * @throws \InvalidArgumentException if it does not exist or cannot be read
	 */
	public function load(string $name) : Replay{
		$cached = $this->cache[strtolower($name)] ?? null;
		if($cached !== null){
			return $cached;
		}
		if(!self::isValidName($name) || !file_exists($file = $this->getFile($name))){
			throw new \InvalidArgumentException("Unknown replay \"$name\"");
		}
		$contents = file_get_contents($file);
		if($contents === false){
			throw new \InvalidArgumentException("Cannot read $file");
		}
		$replay = Replay::decode($contents, $name);
		if($replay->getName() !== $name){
			//the file name wins, so saving and deleting by name always hit this file
			$replay->rename($name);
		}
		return $this->cache[strtolower($name)] = $replay;
	}

	public function delete(string $name) : bool{
		unset($this->cache[strtolower($name)]);
		if(self::isValidName($name) && file_exists($file = $this->getFile($name))){
			return unlink($file);
		}
		return false;
	}

	/** Forgets cached replays (they are loaded again from disk when needed). */
	public function clearCache() : void{
		$this->cache = [];
	}

	/**
	 * @return string[] names of saved replays
	 */
	public function getNames() : array{
		$names = [];
		foreach(glob(Path::join($this->directory, "*" . self::FILE_EXTENSION)) ?: [] as $file){
			$names[strtolower(basename($file, self::FILE_EXTENSION))] = basename($file, self::FILE_EXTENSION);
		}
		foreach($this->cache as $key => $replay){
			$names[$key] ??= $replay->getName();
		}
		$names = array_values($names);
		sort($names);
		return $names;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Playback

	/**
	 * Starts playing a replay for the viewers. Viewers already watching something stop watching it first.
	 * Check {@see ReplayPlayer::isRunning()}: a plugin may cancel the start.
	 *
	 * @throws \InvalidArgumentException if the replay or its world cannot be found
	 */
	public function play(Replay|string $replay, Player ...$viewers) : ReplayPlayer{
		$replay = $replay instanceof Replay ? $replay : $this->load($replay);
		$worldManager = Server::getInstance()->getWorldManager();
		$world = $worldManager->getWorldByName($replay->getWorld());
		if($world === null && $worldManager->loadWorld($replay->getWorld())){
			$world = $worldManager->getWorldByName($replay->getWorld());
		}
		if($world === null){
			throw new \InvalidArgumentException("World \"{$replay->getWorld()}\" of replay \"{$replay->getName()}\" is not available");
		}
		foreach($viewers as $viewer){
			$this->stopWatching($viewer);
		}
		$playback = new ReplayPlayer($replay, $world, $this->cameras, ...$viewers);
		if($playback->start()){
			$this->playbacks[spl_object_id($playback)] = $playback;
		}
		return $playback;
	}

	public function getPlayback(Player $viewer) : ?ReplayPlayer{
		foreach($this->playbacks as $playback){
			if($playback->isRunning() && $playback->isViewer($viewer)){
				return $playback;
			}
		}
		return null;
	}

	public function isWatching(Player $viewer) : bool{
		return $this->getPlayback($viewer) !== null;
	}

	/**
	 * Makes a player stop watching. The playback ends when its last viewer leaves.
	 */
	public function stopWatching(Player $viewer) : bool{
		$playback = $this->getPlayback($viewer);
		if($playback === null){
			return false;
		}
		$playback->removeViewer($viewer);
		return true;
	}

	/**
	 * @return ReplayPlayer[]
	 * @phpstan-return list<ReplayPlayer>
	 */
	public function getPlaybacks() : array{
		return array_values($this->playbacks);
	}

	public function stopAllPlaybacks() : void{
		foreach($this->playbacks as $playback){
			$playback->stop(StopReason::STOPPED);
		}
		$this->playbacks = [];
	}

	// ------------------------------------------------------------------------------------------------------------
	// Hooks

	/** @internal */
	public function notifyBlockChange(World $world, Vector3 $position) : void{
		foreach($this->recorders as $recorder){
			if($recorder->getWorld() === $world){
				$recorder->notifyBlockChange($position);
			}
		}
	}

	/**
	 * @internal
	 * @param mixed[] $extra
	 * @phpstan-param array<string, mixed> $extra
	 */
	public function notifyEntityEvent(Entity $entity, string $type, array $extra = []) : void{
		foreach($this->recorders as $recorder){
			if($recorder->getWorld() === $entity->getWorld()){
				$recorder->notifyEntityEvent($entity, $type, $extra);
			}
		}
	}

	/** @internal */
	public function notifyChat(Player $player, string $message) : void{
		foreach($this->recorders as $recorder){
			if($recorder->getWorld() === $player->getWorld()){
				$recorder->notifyChat($player, $message);
			}
		}
	}

	/**
	 * @internal called once per server tick
	 */
	public function tick() : void{
		foreach($this->recorders as $recorder){
			if($recorder->isRecording()){
				$recorder->tick(); //removes itself from the list when it ends
			}
		}
		foreach($this->playbacks as $id => $playback){
			if(!$playback->tick()){
				unset($this->playbacks[$id]);
			}
		}
	}

	public function shutdown() : void{
		$this->stopAllPlaybacks();
		$this->stopAllRecordings();
	}
}
