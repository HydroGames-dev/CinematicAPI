<?php

declare(strict_types=1);

namespace cinematic\command;

use cinematic\camera\Ease;
use cinematic\editor\EditorManager;
use cinematic\editor\EditorTool;
use cinematic\editor\PathEditor;
use cinematic\Loader;
use cinematic\path\Interpolation;
use pocketmine\command\CommandSender;
use pocketmine\math\Vector3;
use pocketmine\utils\TextFormat;
use function implode;
use function in_array;
use function strtolower;

/**
 * `/cinematic editor ...`: the in-game path editor.
 *
 * @internal
 */
final class EditorCommands{

	public const PERMISSION = "cinematic.command.editor";

	private const HELP = [
		"editor <name>" => "start editing a path (creates it if new)",
		"editor save" => "save without leaving",
		"editor exit [save]" => "leave the editor (optionally saving)",
		"editor undo" => "undo the last change",
		"editor add" => "add a keyframe where you are",
		"editor select <number>" => "select a keyframe",
		"editor duration <seconds>" => "time to reach the selected keyframe",
		"editor hold <seconds>" => "time to stay at the selected keyframe",
		"editor ease <ease>" => "easing of the selected keyframe",
		"editor lookat <x> <y> <z>|here|off" => "aim the selected keyframe at a point",
		"editor interpolation <catmull_rom|linear|step>" => "how keyframes are connected",
		"editor loop <on|off>" => "loop the path",
		"editor speed <blocks/s>" => "retime the path to a constant speed",
		"editor total <seconds>" => "retime the path to a total duration",
		"editor preview [selected]" => "play the path",
		"editor tools" => "give the hotbar tools again",
	];

	private function __construct(){
		//NOOP
	}

	public static function register(CinematicCommand $command, Loader $plugin) : void{
		$editors = $plugin->getEditorManager();
		$command->addSubCommand(new SubCommand(
			"editor",
			"editor <name|save|exit|undo|add|select|duration|hold|ease|lookat|interpolation|loop|speed|total|preview|tools|help> ...",
			"In-game path editor with hotbar tools and particle preview",
			self::PERMISSION,
			function(CommandSender $sender, array $args) use ($editors) : void{
				$player = Args::sender($sender);
				$action = $args[0] ?? "help";
				$editor = $editors->get($player);
				$lower = strtolower($action);

				if($lower === "help"){
					$lines = [TextFormat::AQUA . "Path editor commands:"];
					foreach(self::HELP as $usage => $description){
						$lines[] = TextFormat::WHITE . "/cinematic $usage" . TextFormat::GRAY . " - $description";
					}
					$lines[] = TextFormat::AQUA . "Hotbar tools:";
					foreach(EditorTool::cases() as $tool){
						$lines[] = TextFormat::WHITE . ($tool->getSlot() + 1) . ". " . $tool->getLabel() . TextFormat::GRAY . " - " . $tool->getUsage();
					}
					$sender->sendMessage(implode("\n", $lines));
					return;
				}

				$known = ["save", "exit", "quit", "undo", "add", "select", "duration", "hold", "ease", "lookat", "interpolation", "loop", "speed", "total", "preview", "tools"];
				if(!in_array($lower, $known, true)){
					$editor = $editors->open($player, $action);
					$sender->sendMessage(TextFormat::GRAY . $editor->getPath()->count() . " keyframe(s) loaded.");
					return;
				}
				if($editor === null){
					throw new \InvalidArgumentException("You are not editing a path. Start with /cinematic editor <name>");
				}
				self::handle($editors, $editor, $lower, $args);
			},
			["edit"]
		));
	}

	/**
	 * @param string[] $args
	 */
	private static function handle(EditorManager $editors, PathEditor $editor, string $action, array $args) : void{
		$player = $editor->getPlayer();
		switch($action){
			case "save":
				$editor->save();
				break;
			case "exit":
			case "quit":
				$editors->close($player, in_array(strtolower($args[1] ?? ""), ["save", "yes", "true", "on"], true));
				break;
			case "undo":
				$editor->undo();
				break;
			case "add":
				$editor->addKeyframe();
				break;
			case "select":
				if(!$editor->select(Args::int($args[1] ?? null, "keyframe number") - 1)){
					throw new \InvalidArgumentException("No keyframe #" . ($args[1] ?? "?"));
				}
				break;
			case "duration":
				self::requireSelection($editor);
				$editor->setDuration(Args::float($args[1] ?? null, "seconds", null, 0.0, 600.0));
				break;
			case "hold":
				self::requireSelection($editor);
				$editor->setHold(Args::float($args[1] ?? null, "seconds", null, 0.0, 600.0));
				break;
			case "ease":
				self::requireSelection($editor);
				$editor->setEase(Ease::fromString(Args::required($args[1] ?? null, "ease")));
				break;
			case "lookat":
				self::requireSelection($editor);
				$first = strtolower(Args::required($args[1] ?? null, "target (x y z, here or off)"));
				if($first === "off" || $first === "none"){
					$editor->setLookAt(null);
				}elseif($first === "here"){
					$editor->setLookAt($player->getPosition()->add(0, 1, 0));
				}else{
					$editor->setLookAt(new Vector3(
						Args::float($args[1] ?? null, "x"),
						Args::float($args[2] ?? null, "y"),
						Args::float($args[3] ?? null, "z")
					));
				}
				break;
			case "interpolation":
				$editor->setInterpolation(Interpolation::fromString(Args::required($args[1] ?? null, "interpolation")));
				break;
			case "loop":
				$editor->setLooping(Args::bool($args[1] ?? null, "on/off", true));
				break;
			case "speed":
				$editor->setSpeed(Args::float($args[1] ?? null, "blocks per second", null, 0.05, 200.0));
				break;
			case "total":
				$editor->setTotalDuration(Args::float($args[1] ?? null, "seconds", null, 0.1, 3600.0));
				break;
			case "preview":
				$editor->preview(strtolower($args[1] ?? "") === "selected");
				break;
			case "tools":
				foreach(EditorTool::cases() as $tool){
					$player->getInventory()->setItem($tool->getSlot(), $tool->createItem());
				}
				break;
		}
	}

	private static function requireSelection(PathEditor $editor) : void{
		if($editor->getSelectedKeyframe() === null){
			throw new \InvalidArgumentException("Select a keyframe first (compass tool or /cinematic editor select <n>)");
		}
	}
}
