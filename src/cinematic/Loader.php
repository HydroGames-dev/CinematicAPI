<?php

declare(strict_types=1);

namespace cinematic;

use cinematic\camera\CameraManager;
use cinematic\camera\preset\Preset;
use cinematic\camera\preset\PresetRegistry;
use cinematic\camera\preset\Presets;
use cinematic\command\CameraCommands;
use cinematic\command\CinematicCommand;
use cinematic\command\CutsceneCommands;
use cinematic\command\EditorCommands;
use cinematic\command\GeneralCommands;
use cinematic\command\PathCommands;
use cinematic\command\ReplayCommands;
use cinematic\cutscene\CutsceneManager;
use cinematic\editor\EditorManager;
use cinematic\model\ModelFactory;
use cinematic\path\PathManager;
use cinematic\replay\ReplayManager;
use cinematic\util\Json;
use pocketmine\plugin\PluginBase;
use pocketmine\scheduler\ClosureTask;
use Symfony\Component\Filesystem\Path;
use function file_exists;
use function is_array;
use function max;
use function microtime;
use function min;
use function strtolower;

/**
 * Plugin entry point. Use {@see Cinematic} to access the API from your own plugin.
 */
final class Loader extends PluginBase{

	/** Longest time step a camera may advance in one tick (prevents jumps after a lag spike). */
	private const MAX_DELTA = 0.25;

	private PresetRegistry $presetRegistry;
	private CameraManager $cameraManager;
	private PathManager $pathManager;
	private ModelFactory $modelFactory;
	private CutsceneManager $cutsceneManager;
	private ReplayManager $replayManager;
	private EditorManager $editorManager;
	private CinematicCommand $command;

	private bool $realTime = true;
	private float $lastTick = 0.0;
	private bool $started = false;

	protected function onEnable() : void{
		$this->saveDefaultConfig();
		$this->saveExamples();
		$config = $this->getConfig();
		$this->realTime = strtolower((string) $config->getNested("camera.timing", "real")) !== "tick";

		$this->presetRegistry = new PresetRegistry();
		if((bool) $config->get("extra-presets", true)){
			Presets::registerAll($this->presetRegistry);
		}
		$custom = $config->get("presets", []);
		if(is_array($custom)){
			foreach($custom as $index => $data){
				try{
					$this->presetRegistry->register(Preset::fromArray(Json::array($data, "presets[$index]")), false);
				}catch(\InvalidArgumentException $e){
					$this->getLogger()->error("Invalid preset #$index in config.yml: " . $e->getMessage());
				}
			}
		}

		$dataFolder = $this->getDataFolder();
		$this->cameraManager = new CameraManager($this->presetRegistry);
		$this->pathManager = new PathManager(Path::join($dataFolder, "paths"), $this->getLogger());
		$this->modelFactory = new ModelFactory($this->pathManager);
		$this->cutsceneManager = new CutsceneManager(Path::join($dataFolder, "cutscenes"), $this->getLogger(), $this->cameraManager);
		$this->replayManager = new ReplayManager(Path::join($dataFolder, "replays"), $this->getLogger(), $this->cameraManager);
		$this->replayManager->setAutoSave((bool) $config->getNested("replays.auto-save", true));
		$this->editorManager = new EditorManager($this->pathManager, $this->cameraManager);
		$this->started = true;

		Cinematic::setPlugin($this);

		$paths = $this->pathManager->reload();
		$cutscenes = $this->cutsceneManager->reload();
		$this->getLogger()->debug("Loaded $paths path(s) and $cutscenes cutscene(s)");

		$this->getServer()->getPluginManager()->registerEvents(new CinematicListener($this), $this);

		$this->command = new CinematicCommand($this);
		GeneralCommands::register($this->command, $this);
		CameraCommands::register($this->command, $this);
		PathCommands::register($this->command, $this);
		EditorCommands::register($this->command, $this);
		CutsceneCommands::register($this->command, $this);
		ReplayCommands::register($this->command, $this);
		$this->getServer()->getCommandMap()->register("cinematic", $this->command);

		$this->lastTick = microtime(true);
		$this->getScheduler()->scheduleRepeatingTask(new ClosureTask(fn() => $this->tick()), 1);

		//players already online when the plugin is (re)loaded
		$this->presetRegistry->sendToAll();
	}

	protected function onDisable() : void{
		if(!$this->started){
			return;
		}
		$this->editorManager->closeAll();
		$this->replayManager->shutdown();
		$this->cutsceneManager->stopAll();
		foreach($this->cameraManager->all() as $camera){
			if($camera->isOnline()){
				$camera->reset();
			}
			$camera->close();
		}
		Cinematic::setPlugin(null);
	}

	private function tick() : void{
		$now = microtime(true);
		$delta = $this->realTime ? max(0.0, min($now - $this->lastTick, self::MAX_DELTA)) : 0.05;
		$this->lastTick = $now;

		$this->cameraManager->tick($delta);
		$this->cutsceneManager->tick($delta);
		$this->replayManager->tick();
		$this->editorManager->tick();
	}

	private function saveExamples() : void{
		$dataFolder = $this->getDataFolder();
		if(!file_exists(Path::join($dataFolder, "cutscenes"))){
			$this->saveResource("cutscenes/welcome.json");
		}
		if(!file_exists(Path::join($dataFolder, "paths"))){
			$this->saveResource("paths/README.txt");
		}
	}

	public function getPresetRegistry() : PresetRegistry{ return $this->presetRegistry; }

	public function getCameraManager() : CameraManager{ return $this->cameraManager; }

	public function getPathManager() : PathManager{ return $this->pathManager; }

	public function getModelFactory() : ModelFactory{ return $this->modelFactory; }

	public function getCutsceneManager() : CutsceneManager{ return $this->cutsceneManager; }

	public function getReplayManager() : ReplayManager{ return $this->replayManager; }

	public function getEditorManager() : EditorManager{ return $this->editorManager; }

	/** The `/cinematic` command; register your own sub-commands on it. */
	public function getCinematicCommand() : CinematicCommand{ return $this->command; }
}
