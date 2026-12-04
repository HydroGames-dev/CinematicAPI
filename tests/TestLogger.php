<?php

declare(strict_types=1);

namespace cinematic\tests;

/**
 * Collects log messages instead of printing them.
 */
final class TestLogger extends \SimpleLogger{

	/** @var list<string> */
	public array $messages = [];

	/**
	 * @param string $level
	 * @param string $message
	 * @return void
	 */
	public function log($level, $message){
		$this->messages[] = "[$level] $message";
	}

	/**
	 * @param mixed[][]|null $trace
	 * @phpstan-param list<array<string, mixed>>|null $trace
	 * @return void
	 */
	public function logException(\Throwable $e, $trace = null){
		$this->messages[] = "[exception] " . $e->getMessage();
	}
}
