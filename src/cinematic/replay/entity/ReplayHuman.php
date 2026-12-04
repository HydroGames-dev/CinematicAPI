<?php

declare(strict_types=1);

namespace cinematic\replay\entity;

use cinematic\replay\ReplayActor;
use pocketmine\entity\Human;
use pocketmine\entity\Location;

/**
 * Ghost of a recorded player or human NPC, wearing their recorded skin.
 */
final class ReplayHuman extends Human implements ReplayEntity{
	use ReplayEntityTrait;

	public function __construct(Location $location, ReplayActor $actor){
		$this->replayActor = $actor;
		parent::__construct($location, $actor->createSkin());
		$this->setNameTag($actor->name);
		$this->setNameTagAlwaysVisible();
		$this->setHasGravity(false);
		$this->setNoClientPredictions();
	}
}
