<?php

declare(strict_types=1);

namespace cinematic\replay\entity;

use cinematic\replay\Replay;
use cinematic\replay\ReplayActor;
use pocketmine\entity\NeverSavedWithChunkEntity;
use pocketmine\math\Vector3;
use pocketmine\player\Player;

/**
 * A "ghost" entity that re-enacts a {@see ReplayActor} during replay playback.
 *
 * Ghosts are only visible to the replay's viewers, are never saved, cannot be damaged and have no physics.
 */
interface ReplayEntity extends NeverSavedWithChunkEntity{

	public function getReplayActor() : ReplayActor;

	/** Makes the ghost visible to a player (if they are close enough to see it). */
	public function allowViewer(Player $player) : void;

	/** Hides the ghost from a player. */
	public function disallowViewer(Player $player) : void;

	/**
	 * Moves the ghost. Movement is interpolated client-side unless $teleport is set.
	 */
	public function replayMove(Vector3 $position, float $yaw, float $pitch, bool $teleport = false) : void;

	/**
	 * Applies recorded state changes (sneaking, name tag, equipment...).
	 *
	 * @param mixed[] $state
	 * @phpstan-param array<string, mixed> $state
	 */
	public function applyReplayState(array $state, Replay $replay) : void;

	/** Plays a recorded animation event (swing, hurt, death). */
	public function playReplayEvent(string $type) : void;
}
