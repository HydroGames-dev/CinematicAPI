# Installation

## Requirements

| Requirement | Version |
| --- | --- |
| Server software | [Axolotl](https://github.com/axolotl-pm/PocketMine-MP) (axolotl-pm/PocketMine-MP) **5.51.x**, or another PocketMine-MP 5 build with the same protocol library |
| Minecraft Bedrock clients | **1.26.60** (the version supported by Axolotl 5.51.x) |
| PHP | **8.1** or newer (`composer.json`: `"php": "^8.1"`) |
| Plugin API | `api: 5.0.0` in `plugin.yml` |

CinematicAPI talks to the client with the camera packets of the Bedrock protocol (`CameraPresetsPacket`, `CameraInstructionPacket`, `CameraShakePacket`, `CameraSplinePacket`, `SetHudPacket`…). These classes change between protocol versions, so the plugin is developed against the version listed above (`axolotl-pm/pocketmine-mp: ^5.51` in `composer.json`). On an older server you may see errors such as "class not found" or wrong argument counts — update the server first (see [Troubleshooting](troubleshooting-faq.md)).

The plugin has no runtime dependencies besides the server itself.

## Installing the plugin

### From a phar (recommended)

1. Download `CinematicAPI.phar` (or [build it from source](#building-from-source)).
2. Put it into the `plugins/` folder of your server.
3. Restart the server.

### From source (folder plugin)

If your server can load plugins from folders (for example with the DevTools plugin), copy the repository into `plugins/CinematicAPI/` so that `plugins/CinematicAPI/plugin.yml`, `plugins/CinematicAPI/src/` and `plugins/CinematicAPI/resources/` exist, then restart.

### What happens on the first start

The plugin creates its data folder `plugin_data/CinematicAPI/`:

```
plugin_data/CinematicAPI/
├── config.yml            # see the Configuration page
├── paths/                # camera paths, <name>.json
│   └── README.txt        # short reminder of how to create paths
├── cutscenes/            # cutscenes, <name>.json
│   └── welcome.json      # an example cutscene
└── replays/              # recordings, <name>.replay
```

`welcome.json` is only copied when the `cutscenes/` folder does not exist yet, and `README.txt` only when `paths/` does not exist yet, so deleting them is permanent.

Check that everything works:

```
/cinematic version
/cinematic cutscene play welcome
```

The `/cinematic` command has the aliases `/cin` and `/cm`. See [Commands & Permissions](commands-and-permissions.md).

## Using the API from your plugin

Add CinematicAPI as a dependency in your `plugin.yml`, so it is enabled before your plugin:

```yaml
name: MyPlugin
main: myplugin\Main
version: 1.0.0
api: 5.0.0
depend: [CinematicAPI]
```

Use `softdepend: [CinematicAPI]` instead if your plugin should also work without it, and check `Cinematic::isEnabled()` before using the API.

Then call the API through the `cinematic\Cinematic` class — but only after your plugin is enabled (in or after `onEnable()`):

```php
<?php

declare(strict_types=1);

namespace myplugin;

use cinematic\Cinematic;
use pocketmine\plugin\PluginBase;

final class Main extends PluginBase{

	protected function onEnable() : void{
		$this->getLogger()->info("Using CinematicAPI " . Cinematic::VERSION);
	}
}
```

Using the API before CinematicAPI is enabled throws a `LogicException` with the message *"CinematicAPI is not enabled. Add "depend: [CinematicAPI]" to your plugin.yml and only use the API after your plugin is enabled."*

### IDE autocompletion and static analysis

CinematicAPI's classes live in the `cinematic\` namespace (PSR-4, `src/cinematic/`). For autocompletion and PHPStan in your own project, make the source visible to your tools, for example with PHPStan's `scanDirectories`:

```yaml
# phpstan.neon of your plugin
parameters:
  scanDirectories:
    - ../CinematicAPI/src
```

## Building from source

```bash
git clone https://github.com/HydroGames-dev/CinematicAPI.git
cd CinematicAPI
composer install          # installs the dev tools (Axolotl, PHPStan, PHPUnit)
composer analyse          # phpstan analyse --memory-limit=1G (level 8, see phpstan.neon.dist)
composer test             # phpunit
composer build-phar       # php -dphar.readonly=0 build/build-phar.php
```

## Updating from 1.x

CinematicAPI 2.0 is a complete rewrite. Plugins using the old `CameraAPI` class keep working through a deprecated compatibility class, and old waypoint files can be imported. See [Migrating from 1.x](migration-from-1x.md).

## Next steps

- [Getting Started](getting-started.md) — a five-minute tour.
- [Configuration](configuration.md) — `config.yml` explained.
