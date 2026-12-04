# CinematicAPI Wiki

CinematicAPI is a plugin and developer API for **Axolotl / PocketMine-MP 5** servers that gives you full control over the Minecraft Bedrock camera:

- **Camera** — move, rotate, fade, shake, zoom (FOV), hide the HUD, switch presets, target or attach to entities.
- **Camera presets** — the six vanilla presets, eight extra presets shipped with the plugin, and your own presets from `config.yml` or PHP.
- **Camera models** — server-driven camera behaviours such as orbit, spiral, follow, over-the-shoulder, top-down, isometric, side-scroller, point-of-view, dolly, crane and more.
- **Camera paths** — keyframed flights with easing, look-at targets, FOV, loops and three playback modes.
- **In-game path editor** — build paths with hotbar tools and a particle preview.
- **Cutscenes** — timelines of shots, models, paths, titles, sounds, commands and teleports, written in PHP or JSON.
- **Replays** — record a world (or an area) and watch it again with ghost entities, fake blocks and a controllable camera.
- **Web tools** — path editor, cutscene builder, model and preset generators, easing previewer and replay viewer on the [website](https://hydrogames-dev.github.io/CinematicAPI/).

This wiki documents version **2.0.0** (`Cinematic::VERSION`). It is written for two audiences:

- **Server owners** who use commands, `config.yml`, JSON files and the web tools — no PHP needed.
- **Developers** who use the PHP API from their own plugins.

## Where to start

| You want to… | Read |
| --- | --- |
| Install the plugin | [Installation](installation.md) |
| See what it can do in five minutes | [Getting Started](getting-started.md) |
| Use it without writing code | [Commands & Permissions](commands-and-permissions.md), [Configuration](configuration.md), [Web Tools](web-tools.md), [In-game Path Editor](path-editor.md) |
| Use it from your plugin | [The Cinematic Facade](the-cinematic-facade.md), then [Camera Basics](camera-basics.md) |
| Copy a ready-made solution | [Recipes](recipes.md) |
| Upgrade a plugin written for 1.x | [Migrating from 1.x](migration-from-1x.md) |
| Fix a problem | [Troubleshooting & FAQ](troubleshooting-faq.md) |

## Map of the wiki

### Introduction

- [Installation](installation.md) — requirements, installing the phar, `depend` for API users.
- [Getting Started](getting-started.md) — a five-minute tour with copy-paste commands and PHP.

### Server owners

- [Commands & Permissions](commands-and-permissions.md) — every `/cinematic` sub-command and permission node.
- [Configuration](configuration.md) — every `config.yml` key and the data folder layout.
- [Web Tools](web-tools.md) — the website's tools and how to move files between the website and the server.

### Camera

- [The Cinematic Facade](the-cinematic-facade.md) — the `Cinematic` class: the entry point of the API.
- [Camera Basics](camera-basics.md) — `Camera` and `Shot`: moving, rotating, fading, shaking, zooming, HUD, targets.
- [Camera Presets](presets.md) — vanilla, built-in and custom presets, and how preset indexes work.
- [Easing Curves](easing.md) — every `Ease` curve and how names are parsed.
- [Camera Models](camera-models.md) — orbit, follow, dolly and the other server-driven models.
- [Model Factory & Custom Models](model-factory.md) — creating models by name (JSON, commands), entity references, your own types.

### Paths

- [Paths & Keyframes](paths-and-keyframes.md) — `CameraPath`, `Keyframe`, timing, interpolation, playback, storage and generators.
- [In-game Path Editor](path-editor.md) — hotbar tools, particles and `/cinematic editor` commands.

### Cutscenes & Replays

- [Cutscenes](cutscenes.md) — timelines in PHP and JSON, every event type, placeholders, skipping.
- [Replays](replays.md) — recording, playback, camera modes, controls and limitations.

### Reference

- [Events](events.md) — the PocketMine events fired by CinematicAPI.
- [JSON Formats](json-formats.md) — path, cutscene, replay and preset file formats.
- [API Reference](api-reference.md) — every public class, grouped by namespace.

### Guides

- [Recipes](recipes.md) — intro cutscenes, lobby cameras, boss reveals, kill-cams, map previews and more.
- [Migrating from 1.x](migration-from-1x.md) — old `CameraAPI` methods and waypoint files.
- [Troubleshooting & FAQ](troubleshooting-faq.md) — common problems and their fixes.

## A taste of the API

```php
use cinematic\Cinematic;

Cinematic::camera($player)->fade()->orbit($statue, radius: 8)->duration(10); // camera + models
Cinematic::playPath("castle_flyover", $player);                              // saved camera paths
Cinematic::playCutscene("intro", ...$players);                               // timelines
$recorder = Cinematic::record("final", $world)->start();                     // replays
Cinematic::watchReplay("final", $player)->follow("Steve");
```

And the same without PHP:

```
/cinematic model orbit center=here radius=8 duration=10
/cinematic path play castle_flyover
/cinematic cutscene play intro @a
/cinematic replay record final 80
/cinematic replay play final
```

## Links

- Website and web tools: <https://hydrogames-dev.github.io/CinematicAPI/>
- License: MIT — made by HydroGames.
