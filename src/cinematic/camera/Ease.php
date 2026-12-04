<?php

declare(strict_types=1);

namespace cinematic\camera;

use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstructionEaseType;
use function array_map;
use function cos;
use function exp;
use function explode;
use function implode;
use function max;
use function min;
use function pow;
use function preg_replace;
use function sin;
use function sqrt;
use function str_starts_with;
use function strtolower;
use function substr;
use function trim;
use function ucfirst;
use const M_PI;

/**
 * Every easing curve the Bedrock client understands.
 *
 * The enum values are the exact identifiers used by the protocol (and by `/camera` in vanilla), so
 * `Ease::IN_OUT_SINE->value === "in_out_sine"`.
 *
 * Besides converting to the protocol type, each case can be evaluated on the server with {@see Ease::apply()}.
 * CinematicAPI uses that to sample smooth paths and models with exactly the same curve shape the client uses.
 */
enum Ease : string{
	case LINEAR = "linear";
	case SPRING = "spring";
	case IN_QUAD = "in_quad";
	case OUT_QUAD = "out_quad";
	case IN_OUT_QUAD = "in_out_quad";
	case IN_CUBIC = "in_cubic";
	case OUT_CUBIC = "out_cubic";
	case IN_OUT_CUBIC = "in_out_cubic";
	case IN_QUART = "in_quart";
	case OUT_QUART = "out_quart";
	case IN_OUT_QUART = "in_out_quart";
	case IN_QUINT = "in_quint";
	case OUT_QUINT = "out_quint";
	case IN_OUT_QUINT = "in_out_quint";
	case IN_SINE = "in_sine";
	case OUT_SINE = "out_sine";
	case IN_OUT_SINE = "in_out_sine";
	case IN_EXPO = "in_expo";
	case OUT_EXPO = "out_expo";
	case IN_OUT_EXPO = "in_out_expo";
	case IN_CIRC = "in_circ";
	case OUT_CIRC = "out_circ";
	case IN_OUT_CIRC = "in_out_circ";
	case IN_BOUNCE = "in_bounce";
	case OUT_BOUNCE = "out_bounce";
	case IN_OUT_BOUNCE = "in_out_bounce";
	case IN_BACK = "in_back";
	case OUT_BACK = "out_back";
	case IN_OUT_BACK = "in_out_back";
	case IN_ELASTIC = "in_elastic";
	case OUT_ELASTIC = "out_elastic";
	case IN_OUT_ELASTIC = "in_out_elastic";
	case INVERSE_LERP = "inverse_lerp";

	/**
	 * Parses user input such as `in_out_sine`, `inOutSine`, `easeInOutSine`, `IN-OUT-SINE` or `in out sine`.
	 *
	 * @throws \InvalidArgumentException if the name does not match any curve
	 */
	public static function fromString(string $name) : self{
		$ease = self::tryFromString($name);
		if($ease === null){
			throw new \InvalidArgumentException("Unknown ease \"$name\". Valid values: " . implode(", ", array_map(fn(self $e) => $e->value, self::cases())));
		}
		return $ease;
	}

	public static function tryFromString(string $name) : ?self{
		$normalized = trim($name);
		//camelCase -> snake_case
		$normalized = (string) preg_replace('/([a-z])([A-Z])/', '$1_$2', $normalized);
		$normalized = strtolower((string) preg_replace('/[\s\-]+/', '_', $normalized));
		if(str_starts_with($normalized, "ease_")){
			$normalized = substr($normalized, 5);
		}
		return self::tryFrom($normalized);
	}

	/**
	 * Converts the old integer constants (CinematicAPI 1.x files / PocketMine < 5.20) to an ease.
	 */
	public static function fromOrdinal(int $ordinal) : self{
		return self::cases()[$ordinal] ?? self::LINEAR;
	}

	public function toProtocol() : CameraSetInstructionEaseType{
		return CameraSetInstructionEaseType::from($this->value);
	}

	public static function fromProtocol(CameraSetInstructionEaseType $type) : self{
		return self::from($type->value);
	}

	/** Human readable name, e.g. "In Out Sine". */
	public function getDisplayName() : string{
		return implode(" ", array_map(ucfirst(...), explode("_", $this->value)));
	}

	/**
	 * Evaluates the curve.
	 *
	 * @param float $t progress in the range 0..1 (values outside are clamped)
	 * @return float eased progress. Usually 0..1, but back/elastic/spring curves overshoot on purpose.
	 */
	public function apply(float $t) : float{
		$t = max(0.0, min(1.0, $t));
		return match($this){
			self::LINEAR, self::INVERSE_LERP => $t,
			self::SPRING => 1 - cos($t * M_PI * 4.5) * exp(-6 * $t),

			self::IN_QUAD => $t * $t,
			self::OUT_QUAD => 1 - (1 - $t) * (1 - $t),
			self::IN_OUT_QUAD => $t < 0.5 ? 2 * $t * $t : 1 - pow(-2 * $t + 2, 2) / 2,

			self::IN_CUBIC => $t ** 3,
			self::OUT_CUBIC => 1 - pow(1 - $t, 3),
			self::IN_OUT_CUBIC => $t < 0.5 ? 4 * $t ** 3 : 1 - pow(-2 * $t + 2, 3) / 2,

			self::IN_QUART => $t ** 4,
			self::OUT_QUART => 1 - pow(1 - $t, 4),
			self::IN_OUT_QUART => $t < 0.5 ? 8 * $t ** 4 : 1 - pow(-2 * $t + 2, 4) / 2,

			self::IN_QUINT => $t ** 5,
			self::OUT_QUINT => 1 - pow(1 - $t, 5),
			self::IN_OUT_QUINT => $t < 0.5 ? 16 * $t ** 5 : 1 - pow(-2 * $t + 2, 5) / 2,

			self::IN_SINE => 1 - cos(($t * M_PI) / 2),
			self::OUT_SINE => sin(($t * M_PI) / 2),
			self::IN_OUT_SINE => -(cos(M_PI * $t) - 1) / 2,

			self::IN_EXPO => $t <= 0.0 ? 0.0 : pow(2, 10 * $t - 10),
			self::OUT_EXPO => $t >= 1.0 ? 1.0 : 1 - pow(2, -10 * $t),
			self::IN_OUT_EXPO => match(true){
				$t <= 0.0 => 0.0,
				$t >= 1.0 => 1.0,
				$t < 0.5 => pow(2, 20 * $t - 10) / 2,
				default => (2 - pow(2, -20 * $t + 10)) / 2
			},

			self::IN_CIRC => 1 - sqrt(1 - $t * $t),
			self::OUT_CIRC => sqrt(1 - pow($t - 1, 2)),
			self::IN_OUT_CIRC => $t < 0.5
				? (1 - sqrt(1 - pow(2 * $t, 2))) / 2
				: (sqrt(1 - pow(-2 * $t + 2, 2)) + 1) / 2,

			self::IN_BOUNCE => 1 - self::bounceOut(1 - $t),
			self::OUT_BOUNCE => self::bounceOut($t),
			self::IN_OUT_BOUNCE => $t < 0.5
				? (1 - self::bounceOut(1 - 2 * $t)) / 2
				: (1 + self::bounceOut(2 * $t - 1)) / 2,

			self::IN_BACK => 2.70158 * $t ** 3 - 1.70158 * $t * $t,
			self::OUT_BACK => 1 + 2.70158 * pow($t - 1, 3) + 1.70158 * pow($t - 1, 2),
			self::IN_OUT_BACK => $t < 0.5
				? (pow(2 * $t, 2) * ((2.5949095 + 1) * 2 * $t - 2.5949095)) / 2
				: (pow(2 * $t - 2, 2) * ((2.5949095 + 1) * ($t * 2 - 2) + 2.5949095) + 2) / 2,

			self::IN_ELASTIC => match(true){
				$t <= 0.0 => 0.0,
				$t >= 1.0 => 1.0,
				default => -pow(2, 10 * $t - 10) * sin(($t * 10 - 10.75) * ((2 * M_PI) / 3))
			},
			self::OUT_ELASTIC => match(true){
				$t <= 0.0 => 0.0,
				$t >= 1.0 => 1.0,
				default => pow(2, -10 * $t) * sin(($t * 10 - 0.75) * ((2 * M_PI) / 3)) + 1
			},
			self::IN_OUT_ELASTIC => match(true){
				$t <= 0.0 => 0.0,
				$t >= 1.0 => 1.0,
				$t < 0.5 => -(pow(2, 20 * $t - 10) * sin((20 * $t - 11.125) * ((2 * M_PI) / 4.5))) / 2,
				default => (pow(2, -20 * $t + 10) * sin((20 * $t - 11.125) * ((2 * M_PI) / 4.5))) / 2 + 1
			},
		};
	}

	private static function bounceOut(float $t) : float{
		$n1 = 7.5625;
		$d1 = 2.75;
		if($t < 1 / $d1){
			return $n1 * $t * $t;
		}
		if($t < 2 / $d1){
			$t -= 1.5 / $d1;
			return $n1 * $t * $t + 0.75;
		}
		if($t < 2.5 / $d1){
			$t -= 2.25 / $d1;
			return $n1 * $t * $t + 0.9375;
		}
		$t -= 2.625 / $d1;
		return $n1 * $t * $t + 0.984375;
	}
}
