<?php

declare(strict_types=1);

namespace cinematic\replay;

use pocketmine\block\Block;
use pocketmine\block\VanillaBlocks;
use pocketmine\item\Item;
use pocketmine\item\VanillaItems;
use pocketmine\nbt\LittleEndianNbtSerializer;
use pocketmine\nbt\TreeRoot;
use pocketmine\world\format\io\GlobalBlockStateHandlers;
use function base64_decode;
use function base64_encode;

/**
 * Converts blocks and items to version-independent strings (base64 NBT) and back. Block states are upgraded on load,
 * so replays recorded on an older server version still play on a newer one.
 *
 * @internal
 */
final class ReplaySerializer{

	private function __construct(){
		//NOOP
	}

	/**
	 * @return string[]
	 * @phpstan-return array{name: string, nbt: string}
	 */
	public static function encodeBlock(Block $block) : array{
		$data = GlobalBlockStateHandlers::getSerializer()->serializeBlock($block);
		return [
			"name" => $data->getName(),
			"nbt" => base64_encode((new LittleEndianNbtSerializer())->write(new TreeRoot($data->toNbt())))
		];
	}

	/**
	 * @return int the internal block state id, or the "info update" block if the state is unknown
	 */
	public static function decodeBlock(string $nbt) : int{
		try{
			$raw = base64_decode($nbt, true);
			if($raw === false){
				throw new \InvalidArgumentException("invalid base64");
			}
			$tag = (new LittleEndianNbtSerializer())->read($raw)->mustGetCompoundTag();
			$data = GlobalBlockStateHandlers::getUpgrader()->upgradeBlockStateNbt($tag);
			return GlobalBlockStateHandlers::getDeserializer()->deserialize($data);
		}catch(\Exception){
			return VanillaBlocks::INFO_UPDATE()->getStateId();
		}
	}

	public static function encodeItem(Item $item) : string{
		if($item->isNull()){
			return "";
		}
		$copy = clone $item;
		$copy->setCount(1);
		return base64_encode((new LittleEndianNbtSerializer())->write(new TreeRoot($copy->nbtSerialize())));
	}

	public static function decodeItem(string $nbt) : Item{
		if($nbt === ""){
			return VanillaItems::AIR();
		}
		try{
			$raw = base64_decode($nbt, true);
			if($raw === false){
				return VanillaItems::AIR();
			}
			return Item::safeNbtDeserialize((new LittleEndianNbtSerializer())->read($raw)->mustGetCompoundTag(), "replay item");
		}catch(\Exception){
			return VanillaItems::AIR();
		}
	}
}
