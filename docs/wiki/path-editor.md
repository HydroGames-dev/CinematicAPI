# In-game Path Editor

The path editor lets you build [camera paths](paths-and-keyframes.md) directly in your world: fly to a spot, look in the right direction and drop a keyframe. The path is drawn with particles that only you can see, and you can preview it at any time.

## Starting and leaving

```
/cinematic editor castle_intro
```

- If a path with that name exists, you edit a **working copy** of it; nothing changes on disk until you save.
- Otherwise a new, empty path is created.
- The name may only contain letters, digits, `_`, `-` and `.` (max 64 characters). Names that are editor sub-commands (`save`, `exit`, `quit`, `undo`, `add`, `select`, `duration`, `hold`, `ease`, `lookat`, `interpolation`, `loop`, `speed`, `total`, `preview`, `tools`, `help`) cannot be opened with the command.
- Any editing session you already had is closed **without saving**.

You need the `cinematic.command.editor` permission (op by default), and the command only works in game.

While editing:

- your inventory is replaced by the editor tools (it is saved and given back when you leave), and you can fly;
- tools cannot be dropped, moved in the inventory, or used to break or place blocks;
- if you die, you keep your inventory (the tools);
- your inventory is restored if you disconnect, and when the server stops (without saving the path).

Leave with the **slimeball** (*Save & exit*; sneak + use to leave without saving) or with:

```
/cinematic editor exit save    # save and leave
/cinematic editor exit         # leave without saving
```

If a stray editor tool remains in an inventory (for example after a crash), it is removed as soon as it is used outside an editing session.

## The hotbar tools

Right-click (or tap) to **use** a tool; **sneak + use** for the alternative action. Hold a tool to read its description in the item lore.

| Slot | Item | Tool | Use | Sneak + use |
| --- | --- | --- | --- | --- |
| 1 | Emerald | **Add keyframe** | Adds a keyframe at your eyes, looking where you look, at the end of the path. | Inserts it **after the selected** keyframe instead. |
| 2 | Compass | **Select keyframe** | Selects the keyframe nearest to you. | Selects the next keyframe (wraps around). |
| 3 | Blaze rod | **Move keyframe here** | Moves the selected keyframe to your eyes and gives it your rotation. | Only copies your rotation. Both remove a look-at target. |
| 4 | Flint | **Delete keyframe** | Deletes the selected keyframe. | **Undo** the last change. |
| 5 | Clock | **Segment duration** | +0.5 s to reach the selected keyframe. | −0.5 s. |
| 6 | Paper | **Easing** | Next ease curve for the selected keyframe. | Previous ease curve. |
| 7 | Glowstone dust | **Look-at target** | Makes the selected keyframe look at the centre of the block you are looking at (up to 128 blocks away). | Clears the look-at target (the keyframe uses its own rotation again). |
| 8 | Nether star | **Preview** | Plays the whole path. | Plays from the selected keyframe. |
| 9 | Slimeball | **Save & exit** | Saves the path and leaves the editor. | Leaves **without saving**. |

Notes:

- **Durations of new keyframes** are guessed from the distance to the previous keyframe at 5 blocks per second, rounded to 0.1 s and kept between 0.5 and 20 seconds. The first keyframe gets 0.
- A keyframe's **duration** is the time to travel to it *from the previous keyframe*, and its **ease** shapes that movement (see [Paths & Keyframes](paths-and-keyframes.md#keyframes-and-timing)).
- The *Easing* tool cycles through all 33 curves in the order of the [easing table](easing.md#all-curves).
- **Preview** needs at least 2 keyframes. While a preview plays, using **any** tool stops it. *Preview from the selected keyframe* always keeps at least 2 keyframes.
- A single tap is sometimes sent twice by the client; uses closer than 4 ticks apart are ignored.
- Every change can be undone (50 steps), with the flint (sneak) or `/cinematic editor undo`.

## What you see

Every half second the path is drawn with particles visible only to you — only when you are in the world the path was made for, and not during a preview:

| Particles | Meaning |
| --- | --- |
| Light blue dust line | The path the camera will follow (sampled exactly like playback). |
| Flame | A keyframe. |
| Happy villager (green) | The **selected** keyframe. |
| 3 yellow dust dots | The direction a keyframe looks in. |
| Orange dust line | From the selected keyframe to its look-at target. |

The action bar shows a status line:

```
castle_intro | 5 keyframes | 18.5s | catmull_rom, loop
#3 in 4.0s hold 1.0s ease in_out_sine look-at *
```

The first line is the path name, keyframe count, total duration, interpolation and loop. The second line describes the selected keyframe: its number, time to reach it, hold, ease and whether it has a look-at target. A red `*` means there are unsaved changes. Short confirmations of each action appear as a tip.

When you open a new path, it remembers your current world (`world` field of the path).

## Editor commands

Every tool action, and more, is available as a command. All of them need `cinematic.command.editor`; `/cinematic edit` is an alias.

| Command | Description |
| --- | --- |
| `/cinematic editor <name>` | Starts editing a path. |
| `/cinematic editor help` | Lists the editor commands and tools. |
| `/cinematic editor save` | Saves without leaving. |
| `/cinematic editor exit [save]` | Leaves; with `save` it saves first. Alias `quit`. |
| `/cinematic editor undo` | Undoes the last change. |
| `/cinematic editor add` | Adds a keyframe at your eyes. |
| `/cinematic editor select <number>` | Selects keyframe #number (starting at 1). |
| `/cinematic editor duration <seconds>` | Time to reach the selected keyframe (0–600). |
| `/cinematic editor hold <seconds>` | Time to stay on the selected keyframe (0–600). |
| `/cinematic editor ease <ease>` | Ease of the selected keyframe, e.g. `in_out_sine` (any spelling accepted by [`Ease::fromString()`](easing.md#writing-ease-names)). |
| `/cinematic editor lookat <x> <y> <z>\|here\|off` | Look-at target of the selected keyframe; `here` = one block above your feet; `off` = none. |
| `/cinematic editor interpolation <catmull_rom\|linear\|step>` | How keyframes are connected. |
| `/cinematic editor loop [on\|off]` | Loops the path. |
| `/cinematic editor speed <blocks/s>` | Retimes the whole path to a constant speed. |
| `/cinematic editor total <seconds>` | Retimes the whole path to a total duration (holds are kept). |
| `/cinematic editor preview [selected]` | Plays the path (from the selected keyframe with `selected`). |
| `/cinematic editor tools` | Gives the hotbar tools again. |

## A typical session

1. `/cinematic editor gate_flyby`
2. Fly to the starting point, look at the gate, use the **emerald**.
3. Fly along the route and add keyframes every few blocks. Curves look best with keyframes spread evenly.
4. Select a keyframe with the **compass** and fix its timing with the **clock** or `/cinematic editor duration 3`.
5. Make the last keyframe look at the gate: look at the gate block and use the **glowstone dust**.
6. Give the arrival a soft ending: `/cinematic editor ease out_sine`.
7. Retime everything to a pleasant speed: `/cinematic editor speed 4`.
8. Use the **nether star** to preview, adjust, repeat.
9. Use the **slimeball** to save and leave, then `/cinematic path play gate_flyby`.

To fine-tune a path on a computer, download `plugin_data/CinematicAPI/paths/gate_flyby.json` and open it in the [web path editor](web-tools.md).

## PHP API

`Cinematic::editors()` returns the `cinematic\editor\EditorManager`:

| Method | Description |
| --- | --- |
| `open(Player $player, CameraPath\|string $path) : PathEditor` | Starts editing a path object (a copy is edited) or a saved path by name (created if missing). Closes the player's previous session without saving. Throws `InvalidArgumentException` for an invalid name. |
| `get(Player $player) : ?PathEditor`, `isEditing(Player $player)` | The player's session. |
| `getAll() : list<PathEditor>` | Every session. |
| `close(Player $player, bool $save = false) : bool` | Ends a session and restores the inventory. |
| `closeAll(bool $save = false)` | Ends every session. |

A `cinematic\editor\PathEditor` exposes every operation:

| Method | Description |
| --- | --- |
| `getPlayer()`, `getPath()` | The editor and the working copy of the path. |
| `getSelected() : int`, `getSelectedKeyframe() : ?Keyframe` | Selection (-1 / `null` when none). |
| `hasUnsavedChanges()`, `isOpen()`, `isPreviewing()` | State. |
| `save()` | Saves a copy of the path with `PathManager::save()`. |
| `undo() : bool` | Undoes the last change. |
| `addKeyframe(bool $afterSelected = false) : Keyframe` | Adds a keyframe at the player's eyes. |
| `select(int $index)`, `selectNearest()`, `selectNext(int $direction = 1)` | Selection (indexes start at 0). |
| `moveSelected(bool $rotationOnly = false)` | Moves / rotates the selected keyframe to the player. |
| `deleteSelected()` | Deletes the selected keyframe. |
| `setDuration(float $seconds)`, `adjustDuration(float $delta)`, `setHold(float $seconds)` | Timing of the selected keyframe. |
| `setEase(Ease $ease)`, `cycleEase(int $direction = 1)` | Ease of the selected keyframe. |
| `setLookAt(?Vector3 $target)` | Look-at target of the selected keyframe. |
| `setInterpolation(Interpolation $interpolation)`, `setLooping(bool $loop)` | Path settings. |
| `setSpeed(float $blocksPerSecond)`, `setTotalDuration(float $seconds)` | Retiming. |
| `preview(bool $fromSelected = false) : bool`, `stopPreview()` | Preview. |
| `getStatusLine() : string` | The action bar text. |

`cinematic\editor\EditorTool` is the enum of the nine tools (`ADD`, `SELECT`, `MOVE`, `DELETE`, `TIMING`, `EASE`, `LOOK_AT`, `PREVIEW`, `SAVE`) with `getSlot()`, `getLabel()`, `getUsage()`, `createItem()` and `EditorTool::fromItem(Item $item)`. Tool items carry the NBT tag `cinematic_editor_tool` (`EditorTool::NBT_TAG`).

```php
use cinematic\Cinematic;
use cinematic\path\Interpolation;

$editor = Cinematic::editors()->open($player, "lobby_tour");
$editor->setInterpolation(Interpolation::CATMULL_ROM);
$editor->setLooping(true);
```
