<?php

declare(strict_types=1);

namespace cinematic\editor;

use pocketmine\item\Item;
use pocketmine\item\VanillaItems;
use pocketmine\utils\TextFormat;

/**
 * The hotbar tools of the in-game path editor. Right-click (or tap) to use, sneak + use for the alternative action.
 */
enum EditorTool : string{

	case ADD = "add";
	case SELECT = "select";
	case MOVE = "move";
	case DELETE = "delete";
	case TIMING = "timing";
	case EASE = "ease";
	case LOOK_AT = "look_at";
	case PREVIEW = "preview";
	case SAVE = "save";

	public const NBT_TAG = "cinematic_editor_tool";

	public function getSlot() : int{
		return match($this){
			self::ADD => 0,
			self::SELECT => 1,
			self::MOVE => 2,
			self::DELETE => 3,
			self::TIMING => 4,
			self::EASE => 5,
			self::LOOK_AT => 6,
			self::PREVIEW => 7,
			self::SAVE => 8,
		};
	}

	public function getLabel() : string{
		return match($this){
			self::ADD => "Add keyframe",
			self::SELECT => "Select keyframe",
			self::MOVE => "Move keyframe here",
			self::DELETE => "Delete keyframe",
			self::TIMING => "Segment duration",
			self::EASE => "Easing",
			self::LOOK_AT => "Look-at target",
			self::PREVIEW => "Preview",
			self::SAVE => "Save & exit",
		};
	}

	/** What "use" and "sneak + use" do. */
	public function getUsage() : string{
		return match($this){
			self::ADD => "Use: add a keyframe at your eyes, looking where you look. Sneak: insert after the selected one",
			self::SELECT => "Use: select the nearest keyframe. Sneak: select the next one",
			self::MOVE => "Use: move the selected keyframe to you. Sneak: only copy your rotation",
			self::DELETE => "Use: delete the selected keyframe. Sneak: undo the last change",
			self::TIMING => "Use: +0.5s to reach the selected keyframe. Sneak: -0.5s",
			self::EASE => "Use: next easing for the selected keyframe. Sneak: previous",
			self::LOOK_AT => "Use: aim the selected keyframe at the block you look at. Sneak: clear",
			self::PREVIEW => "Use: play the whole path. Sneak: play from the selected keyframe",
			self::SAVE => "Use: save and leave the editor. Sneak: leave without saving",
		};
	}

	public function createItem() : Item{
		$item = match($this){
			self::ADD => VanillaItems::EMERALD(),
			self::SELECT => VanillaItems::COMPASS(),
			self::MOVE => VanillaItems::BLAZE_ROD(),
			self::DELETE => VanillaItems::FLINT(),
			self::TIMING => VanillaItems::CLOCK(),
			self::EASE => VanillaItems::PAPER(),
			self::LOOK_AT => VanillaItems::GLOWSTONE_DUST(),
			self::PREVIEW => VanillaItems::NETHER_STAR(),
			self::SAVE => VanillaItems::SLIMEBALL(),
		};
		$item->setCustomName(TextFormat::RESET . TextFormat::AQUA . $this->getLabel());
		$item->setLore([TextFormat::RESET . TextFormat::GRAY . $this->getUsage()]);
		$item->setNamedTag($item->getNamedTag()->setString(self::NBT_TAG, $this->value));
		return $item;
	}

	public static function fromItem(Item $item) : ?self{
		if(!$item->hasNamedTag()){
			return null;
		}
		return self::tryFrom($item->getNamedTag()->getString(self::NBT_TAG, ""));
	}
}
