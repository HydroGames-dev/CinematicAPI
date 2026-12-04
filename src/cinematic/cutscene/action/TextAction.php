<?php

declare(strict_types=1);

namespace cinematic\cutscene\action;

use cinematic\cutscene\CutscenePlayer;
use cinematic\util\Json;
use function in_array;

/**
 * Shows text to the viewer: a title (with subtitle), a chat message, an action bar, a tip or a popup.
 * Texts support placeholders such as {player} and {world} (see {@see Placeholders}).
 */
final class TextAction implements CutsceneAction{
	public const TITLE = "title";
	public const MESSAGE = "message";
	public const ACTIONBAR = "actionbar";

	/** Seconds an action bar message stays before the skip hint is shown again. */
	private const ACTIONBAR_HOLD = 3.0;
	public const TIP = "tip";
	public const POPUP = "popup";

	private function __construct(
		private string $kind,
		private string $text,
		private string $subtitle = "",
		private float $fadeIn = 0.5,
		private float $stay = 2.0,
		private float $fadeOut = 0.5
	){
		if(!in_array($kind, [self::TITLE, self::MESSAGE, self::ACTIONBAR, self::TIP, self::POPUP], true)){
			throw new \InvalidArgumentException("Unknown text kind \"$kind\"");
		}
	}

	public static function title(string $title, string $subtitle = "", float $fadeIn = 0.5, float $stay = 2.0, float $fadeOut = 0.5) : self{
		return new self(self::TITLE, $title, $subtitle, $fadeIn, $stay, $fadeOut);
	}

	public static function message(string $text) : self{
		return new self(self::MESSAGE, $text);
	}

	public static function actionbar(string $text) : self{
		return new self(self::ACTIONBAR, $text);
	}

	public static function tip(string $text) : self{
		return new self(self::TIP, $text);
	}

	public static function popup(string $text) : self{
		return new self(self::POPUP, $text);
	}

	public function getType() : string{
		return $this->kind;
	}

	public function execute(CutscenePlayer $playback) : void{
		$player = $playback->getViewer();
		$text = Placeholders::apply($this->text, $player);
		if($this->kind === self::ACTIONBAR){
			//keep the skip hint from replacing this text right away
			$playback->holdSkipHint(self::ACTIONBAR_HOLD);
		}
		match($this->kind){
			self::TITLE => $player->sendTitle($text, Placeholders::apply($this->subtitle, $player), (int) ($this->fadeIn * 20), (int) ($this->stay * 20), (int) ($this->fadeOut * 20)),
			self::MESSAGE => $player->sendMessage($text),
			self::ACTIONBAR => $player->sendActionBarMessage($text),
			self::TIP => $player->sendTip($text),
			self::POPUP => $player->sendPopup($text),
			default => null
		};
	}

	public function getDuration() : float{
		return $this->kind === self::TITLE ? $this->fadeIn + $this->stay + $this->fadeOut : 0.0;
	}

	public function toArray() : array{
		if($this->kind === self::TITLE){
			return ["title" => $this->text, "subtitle" => $this->subtitle, "fadeIn" => $this->fadeIn, "stay" => $this->stay, "fadeOut" => $this->fadeOut];
		}
		return ["text" => $this->text];
	}

	/**
	 * @param mixed[] $data
	 */
	public static function fromArray(string $kind, array $data) : self{
		if($kind === self::TITLE){
			return self::title(
				Json::string($data["title"] ?? $data["text"] ?? "", "title"),
				Json::string($data["subtitle"] ?? "", "subtitle"),
				Json::float($data["fadeIn"] ?? 0.5, "fadeIn"),
				Json::float($data["stay"] ?? 2.0, "stay"),
				Json::float($data["fadeOut"] ?? 0.5, "fadeOut")
			);
		}
		return new self($kind, Json::string($data["text"] ?? "", "text"));
	}
}
