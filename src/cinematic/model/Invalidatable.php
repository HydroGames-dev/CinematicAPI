<?php

declare(strict_types=1);

namespace cinematic\model;

/**
 * A {@see CameraModel} that can tell why it stopped by itself: when {@see CameraModel::tick()} returns false and
 * {@see Invalidatable::isInvalidated()} is true, the model is stopped with {@see StopReason::INVALID} (its target
 * despawned, died or changed world...) instead of {@see StopReason::FINISHED}.
 */
interface Invalidatable{

	public function isInvalidated() : bool;
}
