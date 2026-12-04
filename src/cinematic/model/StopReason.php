<?php

declare(strict_types=1);

namespace cinematic\model;

/** Why a camera model, path, cutscene or replay stopped. */
enum StopReason : string{
	/** It reached its end. */
	case FINISHED = "finished";
	/** Code or a command stopped it. */
	case STOPPED = "stopped";
	/** Another model was started on the same camera. */
	case REPLACED = "replaced";
	/** The viewer skipped it (e.g. by sneaking during a skippable cutscene). */
	case SKIPPED = "skipped";
	/** The viewer left the server. */
	case DISCONNECTED = "disconnected";
	/** Something it depended on disappeared (target entity despawned, world unloaded...). */
	case INVALID = "invalid";
}
