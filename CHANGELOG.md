# Changelog

## 2.0.0

A full rewrite for [Axolotl-PM](https://github.com/axolotl-pm/PocketMine-MP) 5.51+ (Minecraft Bedrock 1.26.60).

### Added
- `Cinematic` facade: one entry point to every part of the API (`Cinematic::camera($player)`, `Cinematic::paths()`, `Cinematic::replays()`…) and shortcuts such as `playPath()`, `playModel()`, `record()` and `watchReplay()`.
- Camera:
  - fluent `Shot` builder;
  - every protocol ease curve, also evaluated on the server (`Ease::apply()`);
  - fades, shakes, FOV, HUD and entity attach.
- Presets: a `PresetRegistry` with 8 extra presets (close/wide orbit, over-the-shoulder, chase, boom…). You can also add presets in `config.yml`.
- 15 camera models:
  - fixed, target, orbit, spiral, follow and shoulder;
  - fixed angle, top-down, isometric and side-scroller;
  - POV, dolly, crane, entity attach and path;
  - `SequenceModel` for chaining models.

  Every model can be created from a type name and parameters with `ModelFactory`, in code, in JSON and with `/cinematic model`.
- Camera paths:
  - keyframes with holds, ease, look-at targets, FOV and labels;
  - linear, Catmull-Rom and step interpolation;
  - looping, constant-speed timing and reversing;
  - generators: orbit, spiral, line, figure-eight and crane;
  - three playback modes: smooth (server-driven), keyframe (client-eased) and spline (native client spline).
- Cutscenes: timelines of camera shots, models, paths, fades, titles, sounds, commands, teleports and callbacks. They can be written in PHP or as JSON files, and you can register your own action types.
- Replay API:
  - records players, mobs, blocks, chat and markers in an area;
  - plays recordings back to any number of viewers with pause, seek, speed, loop and free/follow/POV/orbit cameras;
  - saves recordings as compressed `.replay` files;
  - turns an actor's movement into a camera path.
- In-game path editor, with tool items to add, select, move, retime, ease, aim and preview keyframes, plus undo.
- `/cinematic` command (aliases `/cin`, `/cm`) with camera, path, editor, cutscene and replay sub-commands and fine-grained permissions.
- Events for path, cutscene and replay start and end.
- Website (GitHub Pages) with a 3D path editor (previews the smooth, keyframe and spline playback modes), a cutscene builder with a 3D game screen and resizable timeline events, a model builder, a replay viewer, easing/preset/command builders and a plugin generator that turns paths and cutscenes into a ready-to-load `.phar`, plus the full wiki.
- PHPUnit tests, PHPStan level 8, CI and a phar build script.

### Changed
- `cinematic\CameraAPI` is now a deprecated compatibility layer over the new `Camera`. Existing 1.x plugins keep working. Their waypoint JSON files can be loaded as paths.

### Removed
- `CameraSystem`, `CameraEntity`, `CameraListener`, `CameraTest` and `Waypoint`. Their features are covered by camera models, paths and the editor.
