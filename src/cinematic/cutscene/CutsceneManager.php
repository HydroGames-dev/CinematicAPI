<?php

declare(strict_types=1);

namespace cinematic\cutscene;

use cinematic\camera\CameraManager;
use cinematic\model\StopReason;
use pocketmine\player\Player;
use Symfony\Component\Filesystem\Path;
use function array_filter;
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
 * Registry of cutscenes (from code or `plugin_data/CinematicAPI/cutscenes/*.json`) and of running playbacks.
 */
final class CutsceneManager{

	/**
	 * @var Cutscene[]
	 * @phpstan-var array<string, Cutscene>
	 */
	private array $cutscenes = [];

	/**
	 * Lower-case names of the cutscenes that were loaded from (or saved to) a file.
	 * @phpstan-var array<string, true>
	 */
	private array $fromFiles = [];

	/**
	 * @var CutscenePlayer[]
	 * @phpstan-var array<int, CutscenePlayer>
	 */
	private array $active = [];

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

	/**
	 * @return int number of files loaded
	 */
	public function reload() : int{
		//forget cutscenes whose file was deleted; ones registered from code are kept
		foreach($this->fromFiles as $key => $_){
			unset($this->cutscenes[$key]);
		}
		$this->fromFiles = [];
		$loaded = 0;
		foreach(glob(Path::join($this->directory, "*.json")) ?: [] as $file){
			try{
				$contents = file_get_contents($file);
				if($contents === false){
					throw new \RuntimeException("cannot read file");
				}
				$name = basename($file, ".json");
				//the file name wins, so saving and deleting by name always hit this file
				$this->register(Cutscene::fromJson($contents, $name)->rename($name));
				$this->fromFiles[strtolower($name)] = true;
				$loaded++;
			}catch(\Throwable $e){
				$this->logger->error("Could not load cutscene " . basename($file) . ": " . $e->getMessage());
			}
		}
		return $loaded;
	}

	public function register(Cutscene $cutscene) : void{
		$this->cutscenes[strtolower($cutscene->getName())] = $cutscene;
	}

	public function get(string $name) : ?Cutscene{
		return $this->cutscenes[strtolower($name)] ?? null;
	}

	public function has(string $name) : bool{
		return isset($this->cutscenes[strtolower($name)]);
	}

	/**
	 * @return string[]
	 */
	public function getNames() : array{
		$names = [];
		foreach($this->cutscenes as $cutscene){
			$names[] = $cutscene->getName();
		}
		sort($names);
		return $names;
	}

	public function save(Cutscene $cutscene) : void{
		if(!self::isValidName($cutscene->getName())){
			throw new \InvalidArgumentException("Invalid cutscene name \"{$cutscene->getName()}\"");
		}
		file_put_contents(Path::join($this->directory, $cutscene->getName() . ".json"), $cutscene->toJson());
		$this->register($cutscene);
		$this->fromFiles[strtolower($cutscene->getName())] = true;
	}

	public function delete(string $name) : bool{
		$key = strtolower($name);
		$known = $this->cutscenes[$key] ?? null;
		//use the stored spelling so the file is found on case-sensitive file systems
		$name = $known?->getName() ?? $name;
		unset($this->cutscenes[$key], $this->fromFiles[$key]);
		$known = $known !== null;
		if(self::isValidName($name)){
			$file = Path::join($this->directory, $name . ".json");
			if(file_exists($file)){
				unlink($file);
				return true;
			}
		}
		return $known;
	}

	/**
	 * Plays a cutscene for each player. A cutscene already playing for a player is stopped first.
	 *
	 * @return CutscenePlayer[] the playbacks that actually started
	 * @phpstan-return list<CutscenePlayer>
	 */
	public function play(Cutscene|string $cutscene, Player ...$players) : array{
		if(!$cutscene instanceof Cutscene){
			$resolved = $this->get($cutscene);
			if($resolved === null){
				throw new \InvalidArgumentException("Unknown cutscene \"$cutscene\"");
			}
			$cutscene = $resolved;
		}
		$started = [];
		foreach($players as $player){
			if(!$player->isConnected()){
				continue;
			}
			$this->stop($player, StopReason::REPLACED);
			$playback = new CutscenePlayer($cutscene, $player, $this->cameras->get($player));
			$id = spl_object_id($player);
			$this->active[$id] = $playback;
			if(!$playback->start()){
				unset($this->active[$id]);
				continue;
			}
			if(!$playback->isRunning()){
				unset($this->active[$id]);
			}
			$started[] = $playback;
		}
		return $started;
	}

	public function getPlayback(Player $player) : ?CutscenePlayer{
		$id = spl_object_id($player);
		$playback = $this->active[$id] ?? null;
		if($playback !== null && !$playback->isRunning()){
			//stopped directly through CutscenePlayer::stop()
			unset($this->active[$id]);
			return null;
		}
		return $playback;
	}

	public function isWatching(Player $player) : bool{
		return $this->getPlayback($player) !== null;
	}

	public function stop(Player $player, StopReason $reason = StopReason::STOPPED) : bool{
		$id = spl_object_id($player);
		$playback = $this->active[$id] ?? null;
		if($playback === null){
			return false;
		}
		unset($this->active[$id]);
		$playback->stop($reason);
		return true;
	}

	public function skip(Player $player) : bool{
		$playback = $this->getPlayback($player);
		if($playback === null || !$playback->skip()){
			return false;
		}
		unset($this->active[spl_object_id($player)]);
		return true;
	}

	/**
	 * @return CutscenePlayer[]
	 * @phpstan-return list<CutscenePlayer>
	 */
	public function getActive() : array{
		return array_values(array_filter($this->active, fn(CutscenePlayer $playback) => $playback->isRunning()));
	}

	public function stopAll() : void{
		foreach($this->active as $playback){
			$playback->stop(StopReason::STOPPED);
		}
		$this->active = [];
	}

	public function tick(float $deltaSeconds) : void{
		foreach($this->active as $id => $playback){
			if(!$playback->tick($deltaSeconds)){
				unset($this->active[$id]);
			}
		}
	}
}
