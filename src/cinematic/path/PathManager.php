<?php

declare(strict_types=1);

namespace cinematic\path;

use Symfony\Component\Filesystem\Path;
use function array_keys;
use function basename;
use function count;
use function file_exists;
use function file_get_contents;
use function file_put_contents;
use function glob;
use function is_dir;
use function mkdir;
use function preg_match;
use function sort;
use function strtolower;
use function unlink;

/**
 * Stores camera paths. Paths saved here live in `plugin_data/CinematicAPI/paths/<name>.json`
 * and can be edited by hand, in game (`/cinematic editor`) or in the web editor.
 */
final class PathManager{

	/**
	 * @var CameraPath[]
	 * @phpstan-var array<string, CameraPath>
	 */
	private array $paths = [];

	/**
	 * Lower-case names of the paths that were loaded from (or saved to) a file.
	 * @phpstan-var array<string, true>
	 */
	private array $fromFiles = [];

	public function __construct(
		private string $directory,
		private \Logger $logger
	){
		if(!is_dir($directory)){
			mkdir($directory, 0777, true);
		}
	}

	public function getDirectory() : string{
		return $this->directory;
	}

	/** Names may contain letters, digits, "_", "-" and "." (max 64 characters). */
	public static function isValidName(string $name) : bool{
		return preg_match('/^[A-Za-z0-9_\-.]{1,64}$/', $name) === 1;
	}

	/**
	 * (Re)loads every JSON file of the paths directory. Paths registered from code are kept.
	 *
	 * @return int number of files loaded
	 */
	public function reload() : int{
		//forget paths whose file was deleted; ones registered from code are kept
		foreach($this->fromFiles as $key => $_){
			unset($this->paths[$key]);
		}
		$this->fromFiles = [];
		$loaded = 0;
		foreach(glob(Path::join($this->directory, "*.json")) ?: [] as $file){
			$name = basename($file, ".json");
			try{
				$contents = file_get_contents($file);
				if($contents === false){
					throw new \RuntimeException("cannot read file");
				}
				$path = CameraPath::fromJson($contents, $name);
				if($path->getName() !== $name){
					//the file name wins, so saving and deleting by name always hit this file
					$path->rename($name);
				}
				$this->paths[strtolower($name)] = $path;
				$this->fromFiles[strtolower($name)] = true;
				$loaded++;
			}catch(\Throwable $e){
				$this->logger->error("Could not load camera path " . basename($file) . ": " . $e->getMessage());
			}
		}
		return $loaded;
	}

	/** Makes a path available by name without saving it to disk. */
	public function register(CameraPath $path) : void{
		$this->paths[strtolower($path->getName())] = $path;
	}

	public function has(string $name) : bool{
		return isset($this->paths[strtolower($name)]);
	}

	public function get(string $name) : ?CameraPath{
		return $this->paths[strtolower($name)] ?? null;
	}

	/**
	 * Saves (and registers) a path as `<name>.json`.
	 *
	 * @throws \InvalidArgumentException if the name is not a valid file name
	 */
	public function save(CameraPath $path) : void{
		if(!self::isValidName($path->getName())){
			throw new \InvalidArgumentException("Invalid path name \"{$path->getName()}\": use letters, digits, _ - and . only");
		}
		file_put_contents($this->getFile($path->getName()), $path->toJson());
		$this->register($path);
		$this->fromFiles[strtolower($path->getName())] = true;
	}

	public function delete(string $name) : bool{
		$key = strtolower($name);
		$known = $this->paths[$key] ?? null;
		//use the stored spelling so the file is found on case-sensitive file systems
		$name = $known?->getName() ?? $name;
		unset($this->paths[$key], $this->fromFiles[$key]);
		$known = $known !== null;
		if(self::isValidName($name)){
			$file = $this->getFile($name);
			if(file_exists($file)){
				unlink($file);
				return true;
			}
		}
		return $known;
	}

	public function getFile(string $name) : string{
		return Path::join($this->directory, $name . ".json");
	}

	/**
	 * @return string[]
	 */
	public function getNames() : array{
		$names = [];
		foreach($this->paths as $path){
			$names[] = $path->getName();
		}
		sort($names);
		return $names;
	}

	/**
	 * @return CameraPath[]
	 * @phpstan-return array<string, CameraPath>
	 */
	public function all() : array{
		return $this->paths;
	}

	public function count() : int{
		return count(array_keys($this->paths));
	}
}
