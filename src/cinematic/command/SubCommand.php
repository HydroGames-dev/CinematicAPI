<?php

declare(strict_types=1);

namespace cinematic\command;

use pocketmine\command\CommandSender;

/**
 * One `/cinematic <name>` sub-command.
 */
final class SubCommand{

	/**
	 * @param string[] $aliases
	 * @phpstan-param \Closure(CommandSender, list<string>) : void $handler
	 */
	public function __construct(
		public readonly string $name,
		public readonly string $usage,
		public readonly string $description,
		public readonly string $permission,
		public readonly \Closure $handler,
		public readonly array $aliases = []
	){}
}
