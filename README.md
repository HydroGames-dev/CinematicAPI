# CinematicAPI

Camera control, camera models, keyframed paths, cutscenes and replays for **Axolotl / PocketMine-MP 5** (Minecraft Bedrock 1.26.60).

CinematicAPI is both a plugin for server owners (commands, `config.yml`, JSON files and browser tools) and an API for plugin developers (`cinematic\Cinematic`).

**Website, web tools and wiki: <https://hydrogames-dev.github.io/CinematicAPI/>**

## Features

- **Camera** — move, rotate and look at points with 33 easing curves; fades, shakes, field of view (zoom), HUD hiding, entity targeting and attachment.
- **Presets** — the six vanilla presets, eight extra ones (close/wide orbit, over-the-shoulder, chase, boom…) and your own presets in `config.yml` or PHP. Preset indexes are handled for you.
- **Camera models** — server-driven cameras: fixed, target, orbit, spiral, follow, shoulder, fixed angle, top-down, isometric, side-scroller, point of view, dolly, crane, entity attach, sequences and path playback. Create them in PHP, in JSON or with `/cinematic model`.
- **Camera paths** — keyframes with durations, holds, eases, look-at targets, FOV and labels; linear, Catmull-Rom or step interpolation; loops, constant-speed retiming; orbit/spiral/line/figure-eight/crane generators; three playback modes.
- **In-game path editor** — build paths with hotbar tools, a particle preview and undo.
- **Cutscenes** — timelines of shots, models, paths, fades, titles, sounds, commands and teleports, in PHP or JSON, skippable by sneaking.
- **Replays** — record a world or an area (players, mobs, blocks, chat, markers) and watch it again with ghost entities, client-side blocks, pause/seek/speed and follow, POV, orbit or free cameras.
- **Events** — start and end events for cutscenes, paths, recordings and replay playbacks (the cutscene, recording and playback start events can be cancelled).
- **Web tools** — path editor, cutscene builder, model and preset generators, easing previewer and replay viewer.

## Requirements

- [Axolotl](https://github.com/axolotl-pm/PocketMine-MP) (axolotl-pm/PocketMine-MP) **5.51.x** or another PocketMine-MP 5 build with the same protocol (Bedrock **1.26.60**)
- PHP **8.1** or newer

## Installation

1. Download `CinematicAPI.phar` from the [releases](https://github.com/HydroGames-dev/CinematicAPI/releases) (or [build it](#building-from-source)) and put it in your server's `plugins/` folder. A source folder in `plugins/CinematicAPI/` also works with a folder plugin loader such as DevTools.
2. Restart the server. The plugin creates `plugin_data/CinematicAPI/` with `config.yml`, `paths/`, `cutscenes/` (with an example `welcome` cutscene) and `replays/`.
3. Try it: `/cinematic cutscene play welcome`.

To use the API from your plugin, add the dependency to its `plugin.yml`:

```yaml
depend: [CinematicAPI]
```

## Quick start (PHP)

```php
use cinematic\Cinematic;
use cinematic\camera\Ease;
use cinematic\model\OrbitModel;
use pocketmine\math\Vector3;

$camera = Cinematic::camera($player);

// one eased camera move...
$camera->moveTo(new Vector3(0, 80, -20), lookAt: new Vector3(0, 70, 0), duration: 2.0, ease: Ease::IN_OUT_SINE);

// ...or a camera model: circle around a statue for 10 seconds, then give the view back
$camera->play(OrbitModel::around(new Vector3(0, 70, 0))->radius(12)->height(5)->speed(20)->duration(10));

// saved paths and cutscenes
Cinematic::playPath("castle_flyover", $player);
Cinematic::playCutscene("welcome", ...$players);

// record and watch a replay
$recorder = Cinematic::record("final", $world)->start();
// ... later
$replay = $recorder->stop();
Cinematic::watchReplay($replay, $player)->follow("Steve");

// give everything back
Cinematic::stop($player);
```

## Commands

Everything is under `/cinematic` (aliases `/cin`, `/cm`); `/cinematic help` lists what you may use.

| Command | Permission (default) |
| --- | --- |
| `/cinematic help`, `version` | `cinematic.command` (everyone) |
| `/cinematic preset`, `presets`, `reset`, `stop`, `fade`, `shake`, `fov`, `hud`, `model`, `models` | `cinematic.command.camera` (op) |
| `/cinematic path list\|play\|info\|delete\|copy\|reverse\|generate\|reload` | `cinematic.command.path` (op) |
| `/cinematic editor <path>` and its sub-commands | `cinematic.command.editor` (op) |
| `/cinematic cutscene list\|play\|stop\|info\|reload` | `cinematic.command.cutscene` (op) |
| `/cinematic skip` | `cinematic.command.skip` (everyone) |
| `/cinematic replay record\|stop\|mark\|list\|info\|delete\|topath` | `cinematic.command.replay` (op) |
| `/cinematic replay play\|pause\|resume\|speed\|seek\|skip\|follow\|pov\|orbit\|free\|leave…` | `cinematic.command.replay.watch` (op) |
| `/cinematic reload` | `cinematic.command.reload` (op) |

Full reference: [Commands & Permissions](docs/wiki/commands-and-permissions.md).

## Web tools

| Tool | |
| --- | --- |
| [Path editor](https://hydrogames-dev.github.io/CinematicAPI/editor.html) | Build and preview camera paths in 3D, export JSON, PHP or commands |
| [Cutscene builder](https://hydrogames-dev.github.io/CinematicAPI/cutscene.html) | Lay out cutscene timelines with a simulated game screen |
| [Model builder](https://hydrogames-dev.github.io/CinematicAPI/models.html) | Simulate the 15 camera models in 3D; get commands, PHP and JSON |
| [Easing previewer](https://hydrogames-dev.github.io/CinematicAPI/easing.html) | Compare the ease curves |
| [Preset generator](https://hydrogames-dev.github.io/CinematicAPI/presets.html) | `config.yml` and PHP presets |
| [Replay viewer](https://hydrogames-dev.github.io/CinematicAPI/replay.html) | Play `.replay` files in 3D, turn runs into paths |
| [Command reference](https://hydrogames-dev.github.io/CinematicAPI/commands.html) | Browse and build `/cinematic` commands |
| [Plugin generator](https://hydrogames-dev.github.io/CinematicAPI/plugin.html) | Turn your paths and cutscenes into a ready-to-load `.phar` plugin, no PHP needed |
| [Wiki](https://hydrogames-dev.github.io/CinematicAPI/wiki.html) | The documentation below, on the website |

## Documentation

- Introduction: [Home](docs/wiki/home.md), [Installation](docs/wiki/installation.md), [Getting Started](docs/wiki/getting-started.md)
- Server owners: [Commands & Permissions](docs/wiki/commands-and-permissions.md), [Configuration](docs/wiki/configuration.md), [Web Tools](docs/wiki/web-tools.md)
- Camera: [The Cinematic Facade](docs/wiki/the-cinematic-facade.md), [Camera Basics](docs/wiki/camera-basics.md), [Camera Presets](docs/wiki/presets.md), [Easing Curves](docs/wiki/easing.md), [Camera Models](docs/wiki/camera-models.md), [Model Factory & Custom Models](docs/wiki/model-factory.md)
- Paths: [Paths & Keyframes](docs/wiki/paths-and-keyframes.md), [In-game Path Editor](docs/wiki/path-editor.md)
- Cutscenes & Replays: [Cutscenes](docs/wiki/cutscenes.md), [Replays](docs/wiki/replays.md)
- Reference: [Events](docs/wiki/events.md), [JSON Formats](docs/wiki/json-formats.md), [API Reference](docs/wiki/api-reference.md)
- Guides: [Recipes](docs/wiki/recipes.md), [Migrating from 1.x](docs/wiki/migration-from-1x.md), [Troubleshooting & FAQ](docs/wiki/troubleshooting-faq.md)

Upgrading from 1.x? The old `CameraAPI` class still works (deprecated) — see [Migrating from 1.x](docs/wiki/migration-from-1x.md). Changes are listed in the [changelog](CHANGELOG.md).

## Building from source

```bash
git clone https://github.com/HydroGames-dev/CinematicAPI.git
cd CinematicAPI
composer install --ignore-platform-reqs   # dev tools: Axolotl, PHPStan, PHPUnit (server extensions are not needed)
composer analyse      # PHPStan (level 8)
composer test         # PHPUnit
composer build-phar   # writes build/out/CinematicAPI_v<version>.phar
```

### Releases

The release workflow builds the phar and publishes a GitHub release with it as `CinematicAPI.phar`, so <https://github.com/HydroGames-dev/CinematicAPI/releases/latest/download/CinematicAPI.phar> always points to the newest one. Start it in any of these ways; the tag must be `v` + the `version` in `plugin.yml`:

- **Actions → Release → Run workflow** (creates the tag `v<version>` on the chosen branch);
- push a tag: `git tag v2.0.0 && git push origin v2.0.0`;
- publish a release on GitHub with that tag: the workflow adds the phar to it.

### The website

The website and wiki are the static files in `docs/` (no build step). Any of these GitHub Pages settings (Settings → Pages) works:

| Source | Folder | Website address |
| --- | --- | --- |
| GitHub Actions (recommended) | — | `https://hydrogames-dev.github.io/CinematicAPI/`. The `Deploy website` workflow publishes `docs/` when it changes on the default branch. |
| Deploy from a branch | `/docs` | Same address, published by GitHub on every push. |
| Deploy from a branch | `/ (root)` | `https://hydrogames-dev.github.io/CinematicAPI/docs/`. The root `index.html` and `404.html` forward visitors and old links there. |

To try it locally, serve the folder over HTTP (the pages are ES modules): `python3 -m http.server -d docs 8000`, then open <http://localhost:8000/>. `node docs/tests/selftest.mjs` checks the JavaScript port of the plugin's maths and formats, and `node docs/tests/imports.mjs` that every import between the site's modules exists.

## License

[MIT](LICENSE) — made by HydroGames.
