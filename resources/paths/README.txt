Camera paths are stored here as <name>.json.

Create them:
  - in game:    /cinematic editor <name>     (hotbar tools, particle preview)
  - generated:  /cinematic path generate orbit <name> center=here radius=12 height=6 duration=12
  - on the web: https://hydrogames-dev.github.io/CinematicAPI/editor.html  (export the JSON into this folder)
  - in PHP:     Cinematic::paths()->save(CameraPath::create("name")->point(...)->point(...));

Play them with /cinematic path play <name> or Cinematic::camera($player)->playPath("name").
After copying files here run /cinematic reload.
