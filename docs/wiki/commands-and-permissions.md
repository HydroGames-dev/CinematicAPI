# Commands & Permissions

Everything is under one command: **`/cinematic`**, with the aliases **`/cin`** and **`/cm`**. Run `/cinematic help` in game for the list of sub-commands you are allowed to use.

## Permissions

| Permission | Default | Grants |
| --- | --- | --- |
| `cinematic.command` | everyone | Using `/cinematic` at all, `/cinematic help` and `/cinematic version` |
| `cinematic.command.skip` | everyone | `/cinematic skip` (skipping by sneaking needs no permission) |
| `cinematic.command.camera` | op | `presets`, `preset`, `reset`, `stop`, `fade`, `shake`, `fov`, `hud`, `models`, `model` |
| `cinematic.command.path` | op | `/cinematic path …` |
| `cinematic.command.editor` | op | `/cinematic editor …` (in-game path editor) |
| `cinematic.command.cutscene` | op | `/cinematic cutscene …` |
| `cinematic.command.replay` | op | Managing replays: `record`, `stop`, `mark`, `list`, `info`, `delete`, `topath`. Includes `cinematic.command.replay.watch` |
| `cinematic.command.replay.watch` | op | Watching replays and controlling the playback: `play`, `pause`, `resume`, `speed`, `seek`, `skip`, `follow`, `pov`, `orbit`, `free`, `leave`… |
| `cinematic.command.reload` | op | `/cinematic reload` |

To let every player watch replays but not record them, give `cinematic.command.replay.watch` to everyone with your permission plugin.

## Conventions

- `<value>` is required, `[value]` is optional.
- **Player arguments** (`[player|@a]`): a player name (prefix matching, like `/tp`), `@s` for yourself, or `@a` for every online player. When omitted the command targets you, so it only works in game.
- To give a later optional argument while keeping the default target, write `@s`: `/cinematic preset free @s 2`.
- Errors are shown in red together with the usage line of the sub-command.
- Sub-command names are case-insensitive.

## General

| Command | Permission | Description |
| --- | --- | --- |
| `/cinematic help [page\|command]` | `cinematic.command` | Lists the sub-commands you may use (8 per page). With a name, lists the sub-commands starting with it. `/cinematic ?` works too. |
| `/cinematic version` | `cinematic.command` | Version and counts of paths, cutscenes, replays and presets. Aliases: `about`, `info`. |
| `/cinematic reload` | `cinematic.command.reload` | Reloads paths and cutscenes from disk and forgets cached replays. It does **not** reload `config.yml` (restart for that). |

## Camera

All camera sub-commands need `cinematic.command.camera`.

| Command | Description |
| --- | --- |
| `/cinematic presets` | Lists every registered camera preset. |
| `/cinematic preset <name> [player\|@a] [ease seconds]` | Switches to a preset (`free`, `minecraft:third_person`, `cinematic:over_shoulder`, `myserver:drone`…). The short vanilla form without `minecraft:` is accepted. With ease seconds > 0 the transition uses `in_out_sine`. |
| `/cinematic reset [player\|@a]` | Gives the camera back: stops the model, clears the camera, resets FOV, stops shaking, shows the HUD. Alias: `clear`. |
| `/cinematic stop [player\|@a]` | Stops everything for the player: cutscene, replay, path editor (without saving) and camera. |
| `/cinematic fade [color] [in] [stay] [out] [player\|@a]` | Fades the screen to a colour and back. Colour: `#rrggbb`, `#rgb`, `rrggbb`, a dye name (`light_blue`, `red`…), `black` or `white`. Defaults: `black 0.5 0.5 0.5`; each time 0–10 s. |
| `/cinematic shake [intensity] [seconds] [rotational\|positional] [player\|@a]` | Shakes the camera. Intensity 0–4 (default 0.5; `0` stops all shaking), seconds 0–60 (default 1), type default `rotational` (`rot`, `rotation`, `pos`, `position` also work). |
| `/cinematic fov <degrees\|reset> [seconds] [player\|@a]` | Changes the field of view (1–179, lower = zoom in) or resets it, over 0–30 seconds (default 0) with `in_out_sine`. |
| `/cinematic hud <show\|hide> [player\|@a] [elements...]` | Shows or hides HUD elements. Without elements, `hide` hides everything except the touch controls and `show` restores everything. Element names are listed in `/cinematic help hud` (e.g. `hotbar`, `paper_doll`, `crosshair`, `health`). `on/off`, `true/false`, `yes/no` also work. To list elements for yourself, give the player: `/cinematic hud hide @s hotbar crosshair`. |
| `/cinematic models` | Lists camera model types with their aliases and descriptions. |
| `/cinematic model <type> [key=value...] [for=<player\|@a>]` | Plays a camera model. Example: `/cinematic model orbit center=here radius=8 duration=10`. See [Camera Models](camera-models.md) for every type and parameter. |

### `key=value` parameters

Used by `/cinematic model` and `/cinematic path generate`:

| Written as | Becomes |
| --- | --- |
| `radius=8`, `speed=-15.5` | a number |
| `loop=true`, `lock_on=false` | a boolean |
| `center=10,64,-3` | a position |
| `center=~,~5,~` | a position relative to **your feet** (`~` = same coordinate, `~5` = plus 5) |
| `center=here` | your **eye** position |
| `to_rotation=90,20` | a pair (used for `[yaw, pitch]` rotations) |
| `entity=@self`, `target=@player:Steve`, `entity=@entity:42`, `entity=Steve` | text — entity references, see [Model Factory](model-factory.md#entity-references) |

Keys are case-insensitive. `for=` is not a model parameter: it chooses who sees the model (default: you).

## Paths

`/cinematic path …` needs `cinematic.command.path`. Alias: `/cinematic paths`. Without an action it lists the paths.

| Command | Description |
| --- | --- |
| `/cinematic path list` | Lists the loaded paths. |
| `/cinematic path play <name> [player\|@a] [mode] [speed]` | Plays a path. Mode: `smooth` (default), `keyframe` or `spline` (see [Paths & Keyframes](paths-and-keyframes.md#playback-modes)). Speed multiplier 0.05–20 (default 1). |
| `/cinematic path info <name>` | Keyframes, duration, length, interpolation, loop, world, and every keyframe. |
| `/cinematic path delete <name>` | Deletes the path (memory and file). |
| `/cinematic path copy <name> <new name>` | Saves a copy under a new name. |
| `/cinematic path reverse <name> <new name>` | Saves a reversed copy under a new name. |
| `/cinematic path generate <generator> <name> [key=value...]` | Generates and saves a path (see below). |
| `/cinematic path reload` | Reloads the path files. |

### Path generators

| Generator (aliases) | Parameters and defaults |
| --- | --- |
| `orbit` (`circle`) | `center` (default: your eyes), `radius=10`, `height=5`, `duration=12`, `points=12`, `degrees=360`, `start_angle=0`, `look_height=0` |
| `spiral` (`helix`) | `center` (default: your eyes), `radius_from=4`, `radius_to=14`, `height_from=1`, `height_to=12`, `turns=1`, `duration=15`, `points=12` (per turn), `start_angle=0` |
| `line` (`dolly`) | `from` (default: your eyes), `to` (required), `look_at`, `duration=5`, `ease=in_out_sine` |
| `figure8` (`figure_eight`, `eight`) | `center` (default: your eyes), `radius=12`, `height=6`, `duration=16`, `points=16` |
| `crane` (`rise`) | `base` (default: your eyes), `from_height=1`, `to_height=12`, `duration=6`, `back=6` |

Generated paths get your world and your name as author when run in game. Examples:

```
/cinematic path generate orbit arena center=0,80,0 radius=40 height=20 duration=30
/cinematic path generate spiral reveal center=here radius_from=5 radius_to=25 height_from=2 height_to=20 turns=1.5
/cinematic path generate line flyby from=~-30,~10,~ to=~30,~10,~ look_at=here duration=8 ease=in_out_cubic
```

## Path editor

`/cinematic editor …` needs `cinematic.command.editor` and only works in game. Alias: `/cinematic edit`.

| Command | Description |
| --- | --- |
| `/cinematic editor <name>` | Starts editing a path (loaded as a working copy, or created if new). Any other editing session you had is closed **without saving**. |
| `/cinematic editor help` | Lists the editor commands and hotbar tools (also shown without arguments). |
| `/cinematic editor save` | Saves without leaving. |
| `/cinematic editor exit [save]` | Leaves the editor; with `save` (or `yes`, `true`, `on`) it saves first. Alias: `quit`. |
| `/cinematic editor undo` | Undoes the last change (50 steps). |
| `/cinematic editor add` | Adds a keyframe at your eyes. |
| `/cinematic editor select <number>` | Selects keyframe #number (starting at 1). |
| `/cinematic editor duration <seconds>` | Time to reach the selected keyframe (0–600). |
| `/cinematic editor hold <seconds>` | Time to stay on the selected keyframe (0–600). |
| `/cinematic editor ease <ease>` | Easing of the movement arriving at the selected keyframe. |
| `/cinematic editor lookat <x> <y> <z>\|here\|off` | Makes the selected keyframe look at a point; `here` = one block above your feet; `off` (or `none`) = use its own rotation. |
| `/cinematic editor interpolation <catmull_rom\|linear\|step>` | How keyframes are connected. |
| `/cinematic editor loop [on\|off]` | Loops the path (default `on`). |
| `/cinematic editor speed <blocks/s>` | Retimes the path to a constant speed (0.05–200). |
| `/cinematic editor total <seconds>` | Retimes the path to a total duration (0.1–3600). |
| `/cinematic editor preview [selected]` | Plays the path (from the selected keyframe with `selected`). |
| `/cinematic editor tools` | Gives the hotbar tools again. |

See [In-game Path Editor](path-editor.md).

## Cutscenes

`/cinematic cutscene …` needs `cinematic.command.cutscene`. Aliases: `/cinematic cs`, `/cinematic cutscenes`. Without an action it lists the cutscenes.

| Command | Description |
| --- | --- |
| `/cinematic cutscene list` | Lists the loaded cutscenes. |
| `/cinematic cutscene play <name> [player\|@a]` | Plays a cutscene. A cutscene the player was already watching is stopped first. |
| `/cinematic cutscene stop [player\|@a]` | Stops the cutscene of the player(s). |
| `/cinematic cutscene info <name>` | Duration, events and their times. |
| `/cinematic cutscene reload` | Reloads the cutscene files. |
| `/cinematic skip` | Skips the cutscene you are watching, if it is skippable. Permission `cinematic.command.skip` (everyone). |

## Replays

`/cinematic replay …` needs `cinematic.command.replay.watch`; the management actions additionally need `cinematic.command.replay`. Alias: `/cinematic replays`. Without an action it shows the replay help.

### Recording and managing (`cinematic.command.replay`)

| Command | Description |
| --- | --- |
| `/cinematic replay record <name> [radius] [max seconds]` | Starts recording your current world. With a radius (1–10000) only a cube of that half-size around you is recorded; with max seconds (≥ 1) the recording stops by itself. In game only. |
| `/cinematic replay stop [name]` | Stops a recording and saves it. The name can be left out when exactly one recording exists. |
| `/cinematic replay mark [label]` | Adds a timeline marker (default label `Marker`) to every running recording. |
| `/cinematic replay list` | Saved replays and running recordings with their elapsed time. |
| `/cinematic replay info <name>` | World, length, date, author, actors (with ids), number of changed blocks and markers. |
| `/cinematic replay delete <name>` | Deletes a saved replay. |
| `/cinematic replay topath <replay> <actor> [path] [spacing]` | Turns an actor's movement into a camera path (default name `<replay>_<actor>`, keyframe spacing 0.05–10 s, default 0.5). |

### Watching (`cinematic.command.replay.watch`)

| Command | Description |
| --- | --- |
| `/cinematic replay help` | Lists the replay commands. |
| `/cinematic replay play <name> [player\|@a]` | Starts watching a replay. Alias: `watch`. |
| `/cinematic replay pause` / `resume` / `toggle` | Pauses / resumes (`unpause` also works) / toggles. |
| `/cinematic replay speed <x>` | Playback speed, 0.1–10. |
| `/cinematic replay seek <seconds>` | Jumps to a time. |
| `/cinematic replay skip [±seconds]` | Jumps forwards or backwards (default 10). |
| `/cinematic replay restart` | Back to the beginning. |
| `/cinematic replay follow <actor> [distance]` | Chase camera behind an actor (distance 0.5–64, default 4). |
| `/cinematic replay pov <actor>` | Sees through the actor's eyes. |
| `/cinematic replay orbit <actor> [radius]` | Circles around the actor (radius 1–64, default 6). |
| `/cinematic replay free` | Free spectator camera. |
| `/cinematic replay leave` | Stops watching (alias `exit`). The playback ends when its last viewer leaves. |

Actors are given by name (case-insensitive; players win over mobs with the same name) or by the id shown in `/cinematic replay info`.

The control actions (everything except `play`) act on the replay **you** are watching, so they only work in game. See [Replays](replays.md).

## Adding your own sub-commands (PHP)

```php
use cinematic\Cinematic;
use cinematic\command\SubCommand;
use pocketmine\command\CommandSender;

Cinematic::plugin()->getCinematicCommand()->addSubCommand(new SubCommand(
	"hello",                    // name
	"hello [name]",             // usage shown in help and on errors
	"Says hello",               // description
	"cinematic.command",        // permission
	function(CommandSender $sender, array $args) : void{
		$sender->sendMessage("Hello " . ($args[0] ?? $sender->getName()));
	},
	["hi"]                      // aliases
));
```

Throwing an `\InvalidArgumentException` or `\LogicException` from the handler shows its message in red followed by the usage line.
