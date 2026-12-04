# Web Tools

The website <https://hydrogames-dev.github.io/CinematicAPI/> has browser tools that read and write the same files and names as the plugin. They run entirely in your browser: nothing is uploaded, and you move files between the website and your server yourself.

The tools share a JavaScript port of the plugin's maths (easing curves, path interpolation, playback modes, generators, camera models, colours and the replay format), so a path previewed on the website moves the way the server plays it. Cameras the game client places itself (the third-person, follow-orbit and fixed-boom presets, entity attach) follow the values documented by Minecraft; what the documentation leaves open (for example the third-person distance) is noted on screen, and blocks never push the preview camera closer.

## The tools

| Page | What it is for | Produces / reads |
| --- | --- | --- |
| [Path editor](https://hydrogames-dev.github.io/CinematicAPI/editor.html) (`editor.html`) | Build camera paths in a 3D view: keyframes, durations, holds, eases, look-at targets, FOV, interpolation and loop. A small preview shows what the in-game camera sees, in the playback mode you choose (smooth, keyframe or spline). Also generates orbit, spiral, line, figure-eight and crane paths. Has a local library, undo, share links and a **Download plugin** button. | Path JSON (`paths/<name>.json`), PHP code, commands |
| [Cutscene builder](https://hydrogames-dev.github.io/CinematicAPI/cutscene.html) (`cutscene.html`) | Lay out a cutscene timeline (camera shots, models, paths, fades, titles, sounds, commands, teleports…) by dragging events, and drag an event's right edge to change its length. A simulated game screen shows the camera view in 3D with fades, titles, HUD and chat, and problems are listed. | Cutscene JSON (`cutscenes/<name>.json`), PHP code |
| [Model builder](https://hydrogames-dev.github.io/CinematicAPI/models.html) (`models.html`) | Pick one of the 15 camera model types and its parameters, and watch it run in a 3D simulation using the plugin's own tick logic. | `/cinematic model …` commands, PHP code, cutscene `model` events |
| [Easing previewer](https://hydrogames-dev.github.io/CinematicAPI/easing.html) (`easing.html`) | Compare the 33 ease curves of `Ease`. | Ease names for JSON, commands and PHP |
| [Preset generator](https://hydrogames-dev.github.io/CinematicAPI/presets.html) (`presets.html`) | Describe a custom camera preset. | `config.yml` entries and PHP `Preset::create()` code |
| [Replay viewer](https://hydrogames-dev.github.io/CinematicAPI/replay.html) (`replay.html`) | Open a `.replay` file and play it back in 3D, with free, follow and first-person cameras. Lists actors, changed blocks, chat, deaths and markers. Turns an actor's movement into a camera path (like `Replay::toCameraPath()`) that opens in the path editor. | Reads `replays/<name>.replay`; produces path JSON |
| [Command reference](https://hydrogames-dev.github.io/CinematicAPI/commands.html) (`commands.html`) | Browse and build `/cinematic` commands. | Commands to paste in game or in the console |
| [Plugin generator](https://hydrogames-dev.github.io/CinematicAPI/plugin.html) (`plugin.html`) | Build a complete plugin from your paths and cutscenes, with no PHP needed. It bundles the files and plays them from commands (with their own permissions) or when players join (optionally only on the first join). | A ready-to-load `.phar`, or the source as a `.zip` |
| [Wiki](https://hydrogames-dev.github.io/CinematicAPI/wiki.html) (`wiki.html`) | This wiki, rendered on the website. | — |

In the cutscene builder an event's length comes from its own settings, so dragging its right edge (or pressing Alt+← / Alt+→ on the selected event) changes the setting it comes from: the stay of fades and titles, the transition of camera shots and FOV changes, the duration of shakes and models (or an orbit's revolutions), or the speed of a path. Instant events (sounds, commands, chat, teleports…) and camera cuts have no length to change.

Replay files are gzip-compressed; the replay viewer needs a browser with `DecompressionStream` support (all current browsers).

## Moving files between the website and the server

The plugin keeps its files in `plugin_data/CinematicAPI/`:

| Kind | Folder | File name |
| --- | --- | --- |
| Camera paths | `plugin_data/CinematicAPI/paths/` | `<name>.json` |
| Cutscenes | `plugin_data/CinematicAPI/cutscenes/` | `<name>.json` |
| Replays | `plugin_data/CinematicAPI/replays/` | `<name>.replay` |
| Presets | `plugin_data/CinematicAPI/config.yml`, `presets:` list | — |

The file name is the name you use in commands and code. Names may only contain letters, digits, `_`, `-` and `.` (max 64 characters).

### Website → server

1. Export or download the JSON from the tool.
2. Upload it to the right folder (FTP, your panel's file manager…), e.g. `plugin_data/CinematicAPI/paths/castle_flyover.json`.
3. Run `/cinematic reload` (permission `cinematic.command.reload`). It reloads paths and cutscenes from disk.
4. Test it:

   ```
   /cinematic path play castle_flyover
   /cinematic cutscene play intro
   ```

If a file is invalid, `/cinematic reload` writes the reason to the server console (for example *"Could not load cutscene intro.json: Event #3: …"*) and skips that file.

Preset changes in `config.yml` need a server **restart**: `/cinematic reload` does not re-read `config.yml`.

### Server → website

- **Paths** made with the [in-game editor](path-editor.md), `/cinematic path generate`, `/cinematic path copy` or `/cinematic path reverse` are in `plugin_data/CinematicAPI/paths/`. Download the file and open it in the path editor.
- **Replays** are in `plugin_data/CinematicAPI/replays/` (with `replays.auto-save: true`). Download the `.replay` file and open it in the replay viewer.
- **Cutscenes** you wrote by hand are in `plugin_data/CinematicAPI/cutscenes/`.

### Using coordinates from your world

Paths store absolute world coordinates. To get positions for the web tools, stand at the spot in game with *Show Coordinates* turned on in the world settings, or build a rough path with the in-game editor and download the file. In commands, `here` is your eye position and `~x,~y,~z` is relative to your feet (see the `key=value` parameters in [Commands & Permissions](commands-and-permissions.md)).

A path also remembers the world it was made in (`world` field), but that is only informational: a path plays in whatever world the viewer is in. See [Paths & Keyframes](paths-and-keyframes.md).

## Formats

The formats the tools produce are described in [JSON Formats](json-formats.md). Old 1.x waypoint files (a plain JSON list) can be opened as paths too; see [Migrating from 1.x](migration-from-1x.md).
