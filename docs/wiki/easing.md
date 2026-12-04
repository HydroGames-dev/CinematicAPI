# Easing Curves

An ease curve describes **how** a value goes from its start to its end over time: at constant speed (`linear`), starting slowly (`in_…`), ending slowly (`out_…`), or both (`in_out_…`). CinematicAPI uses the curves of the Bedrock camera protocol, as the `cinematic\camera\Ease` enum.

## Where eases are used

| Where | Effect |
| --- | --- |
| `Shot::ease()`, `Camera::moveTo()`, `lookAt()`, `rotate()`, `usePreset()` | The client's transition from the current camera to the new one. |
| `Camera::fov()`, `resetFov()` | The FOV change. |
| `Keyframe::ease()` / the `ease` field of a path keyframe | The movement **arriving** at that keyframe. |
| `DollyModel::ease()`, `CraneModel` (default `in_out_sine`) | The move from start to end. |
| `SpiralModel::ease()` (default `in_out_sine`) | The radius/height change. |
| `PathGenerator::line()` (default `in_out_sine`) | The ease of the end keyframe. |
| Cutscene `camera` and `fov` events | Same as the methods above. |
| The *Ease* tool of the [path editor](path-editor.md) | Cycles through every curve in the order below. |

The same curves are also evaluated **on the server** with `Ease::apply()`: smooth path playback and the models sample positions with exactly the curve shape the client uses.

## All curves

The enum value is the identifier used by the protocol, by vanilla `/camera` and in every JSON file (`Ease::IN_OUT_SINE->value === "in_out_sine"`). The number is the curve's position in the list (`Ease::fromOrdinal()`).

| # | Value | Constant | Shape |
| --- | --- | --- | --- |
| 0 | `linear` | `Ease::LINEAR` | Constant speed. |
| 1 | `spring` | `Ease::SPRING` | Overshoots and wobbles around the end like a spring before settling. |
| 2 | `in_quad` | `Ease::IN_QUAD` | Starts slowly, accelerates (t²). |
| 3 | `out_quad` | `Ease::OUT_QUAD` | Starts fast, decelerates. |
| 4 | `in_out_quad` | `Ease::IN_OUT_QUAD` | Slow at both ends. |
| 5 | `in_cubic` | `Ease::IN_CUBIC` | Like quad, stronger (t³). |
| 6 | `out_cubic` | `Ease::OUT_CUBIC` | |
| 7 | `in_out_cubic` | `Ease::IN_OUT_CUBIC` | |
| 8 | `in_quart` | `Ease::IN_QUART` | Stronger again (t⁴). |
| 9 | `out_quart` | `Ease::OUT_QUART` | |
| 10 | `in_out_quart` | `Ease::IN_OUT_QUART` | |
| 11 | `in_quint` | `Ease::IN_QUINT` | Strongest polynomial (t⁵). |
| 12 | `out_quint` | `Ease::OUT_QUINT` | |
| 13 | `in_out_quint` | `Ease::IN_OUT_QUINT` | |
| 14 | `in_sine` | `Ease::IN_SINE` | Gentle acceleration (sine). |
| 15 | `out_sine` | `Ease::OUT_SINE` | Gentle deceleration. |
| 16 | `in_out_sine` | `Ease::IN_OUT_SINE` | Gentle at both ends — the most "cinematic" default. |
| 17 | `in_expo` | `Ease::IN_EXPO` | Almost still, then very fast (exponential). |
| 18 | `out_expo` | `Ease::OUT_EXPO` | Very fast, then comes to rest slowly. |
| 19 | `in_out_expo` | `Ease::IN_OUT_EXPO` | |
| 20 | `in_circ` | `Ease::IN_CIRC` | Circular curve: slow start, sharp finish. |
| 21 | `out_circ` | `Ease::OUT_CIRC` | |
| 22 | `in_out_circ` | `Ease::IN_OUT_CIRC` | |
| 23 | `in_bounce` | `Ease::IN_BOUNCE` | Bounces at the start. |
| 24 | `out_bounce` | `Ease::OUT_BOUNCE` | Bounces at the end, like a dropped ball. |
| 25 | `in_out_bounce` | `Ease::IN_OUT_BOUNCE` | |
| 26 | `in_back` | `Ease::IN_BACK` | Pulls back a little before moving (goes below 0). |
| 27 | `out_back` | `Ease::OUT_BACK` | Overshoots the end a little, then comes back. |
| 28 | `in_out_back` | `Ease::IN_OUT_BACK` | Both. |
| 29 | `in_elastic` | `Ease::IN_ELASTIC` | Elastic oscillation at the start. |
| 30 | `out_elastic` | `Ease::OUT_ELASTIC` | Elastic oscillation around the end. |
| 31 | `in_out_elastic` | `Ease::IN_OUT_ELASTIC` | |
| 32 | `inverse_lerp` | `Ease::INVERSE_LERP` | Protocol curve; evaluated as linear on the server. |

The `back`, `elastic` and `spring` curves overshoot on purpose: a camera using them briefly goes past its target. That looks good for short moves and FOV punches but can clip through walls on paths.

Compare them visually with the [easing previewer](https://hydrogames-dev.github.io/CinematicAPI/easing.html).

## Writing ease names

`Ease::fromString()` accepts many spellings, so `in_out_sine`, `inOutSine`, `InOutSine`, `easeInOutSine`, `ease_in_out_sine`, `IN-OUT-SINE` and `in out sine` all mean `Ease::IN_OUT_SINE`. The input is trimmed, camelCase is split into words, spaces and dashes become `_`, it is lower-cased and a leading `ease_` is removed.

This parser is used for JSON files (paths, cutscenes, model parameters), commands and every PHP method that accepts `Ease|string`.

## PHP API

| Method | Description |
| --- | --- |
| `Ease::fromString(string $name) : Ease` | Parses a name (see above). Throws `InvalidArgumentException` listing the valid values. |
| `Ease::tryFromString(string $name) : ?Ease` | Same, returns `null` instead of throwing. |
| `Ease::fromOrdinal(int $ordinal) : Ease` | The curve at that position in the table; out-of-range numbers give `LINEAR`. Used for the integer ease types of 1.x files. |
| `toProtocol() : CameraSetInstructionEaseType` / `Ease::fromProtocol(...)` | Conversion to and from the protocol type. |
| `getDisplayName() : string` | Human-readable name, e.g. `"In Out Sine"`. |
| `apply(float $t) : float` | Evaluates the curve. `$t` is clamped to 0..1; the result is usually 0..1 but overshoots for back/elastic/spring. |

```php
use cinematic\camera\Ease;
use cinematic\math\CameraMath;

$ease = Ease::fromString("easeOutBack");
echo $ease->getDisplayName();           // Out Back
$u = $ease->apply(0.5);                 // eased progress at half time
$y = CameraMath::lerp(64.0, 80.0, $u);  // use it for your own animations
```

## Choosing a curve

| Shot | Suggested ease |
| --- | --- |
| Slow establishing flight, camera paths | `in_out_sine` |
| Camera arriving at a subject | `out_sine`, `out_cubic` |
| Camera leaving quickly | `in_cubic`, `in_expo` |
| Mechanical / constant motion (rails, turntables) | `linear` |
| Punchy zoom (FOV) | `out_back`, `out_expo` |
| Comedic or arcade effects | `out_bounce`, `out_elastic`, `spring` |
