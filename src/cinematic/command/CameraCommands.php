<?php

declare(strict_types=1);

namespace cinematic\command;

use cinematic\camera\Ease;
use cinematic\camera\Hud;
use cinematic\camera\ShakeType;
use cinematic\Cinematic;
use cinematic\Loader;
use pocketmine\command\CommandSender;
use pocketmine\player\Player;
use pocketmine\utils\TextFormat;
use function array_slice;
use function count;
use function implode;
use function strtolower;
use function substr;

/**
 * Camera sub-commands: presets, effects, models.
 *
 * @internal
 */
final class CameraCommands{

	public const PERMISSION = "cinematic.command.camera";

	private function __construct(){
		//NOOP
	}

	public static function register(CinematicCommand $command, Loader $plugin) : void{
		$cameras = $plugin->getCameraManager();
		$presets = $plugin->getPresetRegistry();
		$models = $plugin->getModelFactory();

		$command->addSubCommand(
			new SubCommand("presets", "presets", "List camera presets", self::PERMISSION, function(CommandSender $sender, array $args) use ($presets) : void{
				$sender->sendMessage(TextFormat::AQUA . "Presets (" . count($presets->getNames()) . "): " . TextFormat::WHITE . implode(", ", $presets->getNames()));
			}),

			new SubCommand("preset", "preset <name> [player|@a] [ease seconds]", "Switch to a camera preset", self::PERMISSION, function(CommandSender $sender, array $args) use ($cameras) : void{
				$preset = Args::required($args[0] ?? null, "preset name");
				$seconds = Args::float($args[2] ?? null, "ease seconds", 0.0, 0.0);
				foreach(Args::players($sender, $args[1] ?? null) as $player){
					$cameras->get($player)->usePreset($preset, $seconds, Ease::IN_OUT_SINE);
				}
				$sender->sendMessage(TextFormat::GREEN . "Preset $preset applied");
			}),

			new SubCommand("reset", "reset [player|@a]", "Give the camera back (stops models, FOV, shake, HUD)", self::PERMISSION, function(CommandSender $sender, array $args) use ($cameras) : void{
				foreach(Args::players($sender, $args[0] ?? null) as $player){
					$cameras->get($player)->reset();
				}
				$sender->sendMessage(TextFormat::GREEN . "Camera reset");
			}, ["clear"]),

			new SubCommand("stop", "stop [player|@a]", "Stop everything: cutscene, replay, editor and camera", self::PERMISSION, function(CommandSender $sender, array $args) : void{
				foreach(Args::players($sender, $args[0] ?? null) as $player){
					Cinematic::stop($player);
				}
				$sender->sendMessage(TextFormat::GREEN . "Stopped");
			}),

			new SubCommand("fade", "fade [color] [in] [stay] [out] [player|@a]", "Fade the screen to a colour (#rrggbb or dye name) and back", self::PERMISSION, function(CommandSender $sender, array $args) use ($cameras) : void{
				$color = $args[0] ?? "black";
				$in = Args::float($args[1] ?? null, "fade in", 0.5, 0.0, 10.0);
				$stay = Args::float($args[2] ?? null, "stay", 0.5, 0.0, 10.0);
				$out = Args::float($args[3] ?? null, "fade out", 0.5, 0.0, 10.0);
				foreach(Args::players($sender, $args[4] ?? null) as $player){
					$cameras->get($player)->fade($color, $in, $stay, $out);
				}
			}),

			new SubCommand("shake", "shake [intensity] [seconds] [rotational|positional] [player|@a]", "Shake the camera (intensity 0-4)", self::PERMISSION, function(CommandSender $sender, array $args) use ($cameras) : void{
				$intensity = Args::float($args[0] ?? null, "intensity", 0.5, 0.0, 4.0);
				$seconds = Args::float($args[1] ?? null, "seconds", 1.0, 0.0, 60.0);
				$type = ShakeType::fromString($args[2] ?? "rotational");
				foreach(Args::players($sender, $args[3] ?? null) as $player){
					$camera = $cameras->get($player);
					if($intensity > 0){
						$camera->shake($intensity, $seconds, $type);
					}else{
						$camera->stopShake();
					}
				}
			}),

			new SubCommand("fov", "fov <degrees|reset> [seconds] [player|@a]", "Change the field of view", self::PERMISSION, function(CommandSender $sender, array $args) use ($cameras) : void{
				$value = Args::required($args[0] ?? null, "FOV");
				$seconds = Args::float($args[1] ?? null, "seconds", 0.0, 0.0, 30.0);
				foreach(Args::players($sender, $args[2] ?? null) as $player){
					$camera = $cameras->get($player);
					if(strtolower($value) === "reset"){
						$camera->resetFov($seconds, Ease::IN_OUT_SINE);
					}else{
						$camera->fov(Args::float($value, "FOV", null, 1.0, 179.0), $seconds, Ease::IN_OUT_SINE);
					}
				}
			}),

			new SubCommand("hud", "hud <show|hide> [player|@a] [elements...]", "Show or hide HUD elements (" . implode(", ", Hud::names()) . ")", self::PERMISSION, function(CommandSender $sender, array $args) use ($cameras) : void{
				$visible = Args::bool($args[0] ?? null, "show/hide");
				$elements = [];
				foreach(array_slice($args, 2) as $name){
					$elements[] = Hud::fromString($name);
				}
				foreach(Args::players($sender, $args[1] ?? null) as $player){
					$camera = $cameras->get($player);
					if($visible){
						$camera->showHud(...$elements);
					}else{
						$camera->hideHud(...$elements);
					}
				}
			}),

			new SubCommand("models", "models", "List camera model types and their aliases", self::PERMISSION, function(CommandSender $sender, array $args) use ($models) : void{
				$lines = [TextFormat::AQUA . "Camera models " . TextFormat::GRAY . "(use with /cinematic model <type> key=value...)"];
				$aliases = [];
				foreach($models->getAliases() as $alias => $type){
					$aliases[$type][] = $alias;
				}
				foreach($models->getTypes() as $type => $description){
					$lines[] = TextFormat::WHITE . $type . (isset($aliases[$type]) ? TextFormat::DARK_GRAY . " (" . implode(", ", $aliases[$type]) . ")" : "") . TextFormat::GRAY . " - " . $description;
				}
				$sender->sendMessage(implode("\n", $lines));
			}),

			new SubCommand("model", "model <type> [key=value...] [for=<player|@a>]", "Play a camera model, e.g. model orbit center=here radius=8 duration=10", self::PERMISSION, function(CommandSender $sender, array $args) use ($cameras, $models) : void{
				$type = Args::required($args[0] ?? null, "model type");
				$rest = [];
				$target = null;
				foreach(array_slice($args, 1) as $arg){
					if(strtolower(substr($arg, 0, 4)) === "for="){
						$target = substr($arg, 4);
					}else{
						$rest[] = $arg;
					}
				}
				$self = $sender instanceof Player ? $sender : null;
				$params = Args::keyValues($rest, $self);
				foreach(Args::players($sender, $target) as $player){
					$cameras->get($player)->play($models->create($type, $params, $player));
				}
				$sender->sendMessage(TextFormat::GREEN . "Playing $type model");
			}),
		);
	}
}
