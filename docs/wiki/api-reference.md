# API Reference

Every public class of CinematicAPI 2.0, grouped by namespace, with its main methods. Signatures are simplified (default values are shown where they matter). Follow the links for explanations and examples.

Conventions used by the API:

- Builders (`Shot`, `Preset`, `CameraPath`, `Cutscene`, models…) return `self`/`static`, so calls can be chained. `Shot` is **immutable** (every builder method returns a copy); the others modify the object.
- Times are in **seconds** (`float`) unless the name says ticks.
- Methods that accept `Ease|string` parse names with [`Ease::fromString()`](easing.md#writing-ease-names).
- Invalid input throws `InvalidArgumentException`; using the API while the plugin is disabled throws `LogicException`.

## `cinematic`

### `Cinematic`

Static entry point. See [The Cinematic Facade](the-cinematic-facade.md).

| Member | Description |
| --- | --- |
| `VERSION` | `"2.0.0"` |
| `isEnabled() : bool` | Whether the plugin is enabled. |
| `plugin() : Loader` | The plugin instance (`LogicException` when disabled). |
| `camera(Player) : Camera` | The player's camera. |
| `cameras() : CameraManager`, `presets() : PresetRegistry`, `paths() : PathManager`, `cutscenes() : CutsceneManager`, `replays() : ReplayManager`, `models() : ModelFactory`, `editors() : EditorManager` | Services. |
| `playPath(CameraPath\|string $path, Player ...$players) : list<PathPlayback>` | Plays a path for each player. |
| `playModel(string $type, array $params, Player ...$players) : list<CameraModel>` | Creates and plays a model for each player. |
| `playCutscene(Cutscene\|string $cutscene, Player ...$players) : list<CutscenePlayer>` | Plays a cutscene. |
| `record(string $name, World $world) : ReplayRecorder` | Prepares a recording (call `start()`). |
| `watchReplay(Replay\|string $replay, Player ...$viewers) : ReplayPlayer` | Plays a replay. |
| `stop(Player) : void` | Stops cutscene, replay, editor and camera model of a player and gives the view back. |
| `setPlugin(?Loader)` | Internal. |

### `Loader`

The plugin main class (`PluginBase`). Getters: `getPresetRegistry()`, `getCameraManager()`, `getPathManager()`, `getModelFactory()`, `getCutsceneManager()`, `getReplayManager()`, `getEditorManager()`, `getCinematicCommand()`. Prefer the `Cinematic` accessors.

### `CinematicListener`

Internal listener (joins, quits, sneak-to-skip, editor tools, replay block/entity/chat recording). Not meant to be used directly.

### `CameraAPI` (deprecated)

1.x compatibility class: `new CameraAPI($player)` and the 1.x method names, forwarding to `Camera`. See [Migrating from 1.x](migration-from-1x.md).

## `cinematic\camera`

### `Camera`

One per player, from `Cinematic::camera($player)`. See [Camera Basics](camera-basics.md).

| Group | Methods |
| --- | --- |
| State | `getPlayer()`, `isOnline()`, `getPresets()`, `isActive()`, `getPosition() : Vector3`, `getRotation() : Rotation` |
| Movement | `set(Shot)`, `moveTo(Vector3 $position, ?Vector3 $lookAt = null, ?Rotation $rotation = null, float $duration = 0.0, Ease $ease = Ease::LINEAR)`, `lookAt(Vector3 $target, float $duration = 0.0, Ease $ease = LINEAR)`, `rotate(float $yaw, float $pitch, float $duration = 0.0, Ease $ease = LINEAR)` |
| Presets | `usePreset(string $preset, float $duration = 0.0, Ease $ease = LINEAR)`, `firstPerson()`, `thirdPerson()`, `thirdPersonFront()`, `sendPresets()` |
| Reset | `clear()`, `reset()`, `stop(bool $clear = true, StopReason $reason = STOPPED)` |
| Effects | `fade(Color\|DyeColor\|string\|null $color = null, float $fadeIn = 0.5, float $stay = 0.5, float $fadeOut = 0.5)`, `shake(float $intensity = 0.5, float $duration = 1.0, ShakeType $type = ROTATIONAL)`, `stopShake()`, `fov(float $fov, float $duration = 0.0, Ease $ease = LINEAR)`, `resetFov(float $duration = 0.0, Ease $ease = LINEAR)` |
| HUD | `hideHud(HudElement ...$elements)`, `showHud(HudElement ...$elements)`, `isHudHidden()` |
| Entities | `targetEntity(Entity, ?Vector3 $centerOffset = null)`, `removeTarget()`, `attachToEntity(Entity)`, `detachFromEntity()`, `isAttached()` |
| Splines | `sendSplineDefinitions(CameraSplineDefinition ...)`, `spline(CameraSplineInstruction)` |
| Models | `play(CameraModel) : CameraModel`, `getModel()`, `isPlaying()`, `orbit(Vector3\|Entity $center, float $radius = 6.0, float $height = 3.0, float $speed = 20.0) : OrbitModel`, `follow(Entity, float $distance = 5.0, float $height = 2.0) : FollowModel`, `track(Vector3 $position, Entity\|Vector3 $target) : TargetModel`, `spectate(Entity) : PovModel`, `playPath(CameraPath\|string $path, PlaybackMode $mode = SMOOTH) : PathPlayback` |
| Low level | `sendPacket(ClientboundPacket)`, `sendInstruction(...)` |
| Internal | `tick(float)`, `close()` |

### `CameraManager`

`get(Player) : Camera` (creates it), `has(Player)`, `remove(Player)`, `all() : array<int, Camera>`, `tick(float)` (internal).

### `Shot`

Immutable description of a camera instruction. Factories: `preset(string)`, `free()`, `at(Vector3)`, `firstPerson()`, `thirdPerson()`, `thirdPersonFront()`. Builders: `withPreset()`, `position(?Vector3)`, `rotation(float $yaw, float $pitch)`, `withRotation(?Rotation)`, `lookAt(?Vector3)`, `aimAt(Vector3)`, `ease(Ease|string, float $seconds)`, `cut()`, `viewOffset(float $x, float $y)`, `entityOffset(Vector3)`, `asDefault(bool = true)`, `ignoreStartingValues(bool = true)`. Getters: `getPreset()`, `getPosition()`, `getRotation()`, `getFacing()`, `getEase()`, `getEaseTime()`, `getViewOffset()`, `getEntityOffset()`. Conversion: `toInstruction(PresetRegistry)`, `toArray()`, `fromArray(array)`. See [Camera Basics](camera-basics.md#shots).

### `Ease` (enum, string-backed)

33 curves (`LINEAR`, `SPRING`, `IN_QUAD` … `INVERSE_LERP`). `fromString()`, `tryFromString()`, `fromOrdinal(int)`, `toProtocol()`, `fromProtocol()`, `getDisplayName()`, `apply(float $t) : float`. See [Easing Curves](easing.md).

### `ShakeType` (enum, int-backed)

`POSITIONAL`, `ROTATIONAL`; `fromString()` (`positional`/`position`/`pos`, `rotational`/`rotation`/`rot`), `getName()`.

### `Hud`

Helpers for PocketMine's `HudElement`: `all()`, `cinematic()` (every element except touch controls), `fromString(string)`, `names()`.

## `cinematic\camera\preset`

See [Camera Presets](presets.md).

| Class | Main members |
| --- | --- |
| `Preset` | Constants `FREE`, `FIRST_PERSON`, `THIRD_PERSON`, `THIRD_PERSON_FRONT`, `FOLLOW_ORBIT`, `FIXED_BOOM`. `create(string)`, `inherit()`, `position()`, `rotation(?float $yaw, ?float $pitch)`, `rotationSpeed()`, `snapToTarget()`, `horizontalRotationLimit()`, `verticalRotationLimit()`, `continueTargeting()`, `blockListeningRadius()`, `viewOffset()`, `entityOffset()`, `radius()`, `yawLimits(?float $min, ?float $max)`, `audioListener(?AudioListener)`, `playerEffects()`, `aimAssist()`, `disableAimAssist()`, `controlScheme()`, `startingRotation()`, getters, `fromArray()`, `toProtocol()` |
| `PresetRegistry` | `register(Preset, bool $broadcast = true)`, `unregister(string, bool $broadcast = true)`, `isVanilla(string)`, `resolveName()`, `has()`, `get()`, `getIndex(string) : int`, `getByIndex(int)`, `all()`, `getNames()`, `createPacket()`, `sendTo(Player ...)`, `sendToAll()` |
| `Presets` | The eight extra presets: constants `FREE_PLAYER_AUDIO`, `CLOSE_ORBIT`, `WIDE_ORBIT`, `OVER_SHOULDER`, `OVER_SHOULDER_LEFT`, `CHASE`, `BOOM_CLOSE`, `BOOM_FAR`; `all() : list<Preset>`, `registerAll(PresetRegistry, bool $broadcast = false)` |
| `AudioListener` (enum) | `CAMERA`, `PLAYER` |

## `cinematic\math`

| Class | Main members |
| --- | --- |
| `Rotation` | Immutable `yaw`/`pitch` (public readonly). `zero()`, `lookAt(Vector3 $from, Vector3 $to)`, `getYaw()`, `getPitch()`, `withYaw()`, `withPitch()`, `add(float $yaw, float $pitch)`, `toDirection()`, `lerp(Rotation, float $t)` (shortest way), `normalized()` |
| `CameraMath` | `lookAt()`, `direction()`, `horizontalDirection()`, `orbitPoint(Vector3 $center, float $radius, float $angleDegrees, float $height = 0.0)`, `wrapDegrees()`, `clampPitch()`, `angleDelta()`, `lerpAngle()`, `lerp()`, `lerpVector()`, `unwrapAngles()`, `catmullRom()`, `catmullRomVector()`, `catmullRomOnPoints()`, `smoothingFactor(float $sharpness, float $deltaSeconds)` |

## `cinematic\model`

See [Camera Models](camera-models.md) and [Model Factory](model-factory.md).

| Class | Factory and options |
| --- | --- |
| `CameraModel` (interface) | `getName()`, `start(Camera)`, `tick(Camera, float) : bool`, `stop(Camera, StopReason)`, `shouldClearOnFinish()` |
| `BaseModel` (abstract) | `TICK_SECONDS`; `duration(?float)`, `getDuration()`, `interval(int $ticks)`, `clearOnFinish(bool = true)`, `withPreset(string)`, `onStop(Closure)`, `onFinish(Closure)`, `getElapsed()`, `isRunning()`, `getProgress()` |
| `FixedModel` | `at(Vector3)`, `lookAt(Vector3)`, `rotation(float, float)` |
| `TargetModel` | `from(Vector3)`, `target(Vector3\|Entity\|Anchor)`, `position(Vector3)`, `smoothing(float)` |
| `OrbitModel` | `around(Vector3\|Entity\|Anchor)`, `radius()`, `height()`, `speed(float $degreesPerSecond)`, `clockwise(bool = true)`, `startAngle(?float)`, `lookOffset(float)`, `revolutions(float)` |
| `SpiralModel` | extends `OrbitModel`: `radiusRange(float, float)`, `heightRange(float, float)`, `ease(Ease)` |
| `FollowModel` | `behind(Entity)`, `distance()`, `height()`, `side()`, `lookHeight()`, `smoothing()`, `fixedYaw(?float)` |
| `ShoulderModel` | `of(Entity)`, `distance()`, `side()`, `height()`, `smoothing()` |
| `FixedAngleModel` | `following(Vector3\|Entity\|Anchor)`, `angle(float $yaw, float $pitch)`, `distance()`, `smoothing()`, `lockY(?float)` |
| `TopDownModel`, `IsometricModel`, `SideScrollerModel` | `FixedAngleModel` with preset angles (`following()`) |
| `PovModel` | `of(Entity)`, `behind(float)`, `offset(Vector3)`, `getEntity()` |
| `DollyModel` | `between(?Vector3 $from, Vector3 $to)`, `to(Vector3)`, `lookAt(Vector3\|Entity\|Anchor\|null)`, `rotations(?Rotation, Rotation)`, `ease(Ease)` |
| `CraneModel` | extends `DollyModel`: `rise(Vector3 $base, float $fromHeight, float $toHeight)` |
| `EntityAttachModel` | `to(Entity)`, `preset(string)`, `entityOffset(?Vector3)`, `lockOn(bool = true)` |
| `SequenceModel` | `of(CameraModel ...)`, `then()`, `loop()`, `clearOnFinish()`, `onStop()`, `getCurrent()`, `getIndex()` |
| `Anchor` | `of(Vector3\|Entity\|Anchor)`, `point(Vector3)`, `entity(Entity, ?Vector3 $offset = null, bool $eyeLevel = true)`, `withOffset()`, `getOffset()`, `getEntity()`, `isEntity()`, `isValid()`, `resolve() : Vector3`, `getYaw()`, `getPitch()` |
| `StopReason` (enum) | `FINISHED`, `STOPPED`, `REPLACED`, `SKIPPED`, `DISCONNECTED`, `INVALID` |
| `ModelFactory` | `__construct(?PathManager $paths = null)`, `create(string $type, array $params = [], ?Player $viewer = null)`, `register(string $type, Closure $factory, string $description = "", string ...$aliases)`, `unregister()`, `has()`, `getTypes()`, `getAliases()` |
| `ModelParams` | Typed access to factory parameters: `getViewer()`, `toArray()`, `has()`, `float()`, `floatOrNull()`, `int()`, `bool()`, `string()`, `stringOrNull()`, `withFloat()`, `withBool()`, `ease()`, `vector()`, `vectorOrNull()`, `rotationOrNull()`, `entity()`, `anchor()`, `anchorOrNull()`, `resolveEntity()` |

## `cinematic\path`

See [Paths & Keyframes](paths-and-keyframes.md).

| Class | Main members |
| --- | --- |
| `CameraPath` | `FORMAT`, `VERSION`, `DEFAULT_FOV`. `create(string $name = "path")`, `rename()`, `interpolation(Interpolation\|string)`, `loop(bool = true)`, `world(?string)`, `preset(string)`, `author()`, `description()`, getters (`getName()`, `getInterpolation()`, `isLooping()`, `getWorld()`, `getPreset()`, `getAuthor()`, `getDescription()`). Keyframes: `add(Keyframe ...)`, `point(Vector3, float $yaw = 0, float $pitch = 0, float $duration = 2.0, Ease\|string $ease = LINEAR, float $hold = 0)`, `lookingAt(Vector3 $position, Vector3 $lookAt, float $duration = 2.0, Ease\|string $ease = LINEAR, float $hold = 0)`, `insert()`, `remove()`, `move()`, `clear()`, `getKeyframe()`, `getLastKeyframe()`, `getKeyframes()`, `count()`, `isEmpty()`. Timing: `getSegmentDuration()`, `getDuration()`, `getKeyframeTimes()`, `setSpeed(float $blocksPerSecond)`, `setTotalDuration(float)`. Geometry: `sample(float $time) : PathSample`, `sampleProgress(float)`, `getSegmentLength()`, `getLength()`, `translate(Vector3)`, `reversed()`, `copy(?string $name = null)`. Export: `toSplineInstruction()`, `toSplineDefinition()`, `toArray()`, `fromArray()`, `toJson()`, `fromJson()` |
| `Keyframe` | `__construct(Vector3 $position, float $yaw = 0, float $pitch = 0, ?Vector3 $lookAt = null, float $duration = 2.0, float $hold = 0, Ease $ease = LINEAR, ?float $fov = null, string $label = "")`, `at(Vector3)`, `setPosition()`, `rotation()`, `lookAt()`, `duration()`, `hold()`, `ease()`, `fov()`, `label()`, getters, `getRotation()`, `translate()`, `copy()`, `toArray()`, `fromArray()` |
| `Interpolation` (enum) | `LINEAR`, `CATMULL_ROM`, `STEP`; `fromString()`, `next()` |
| `PlaybackMode` (enum) | `SMOOTH`, `KEYFRAME`, `SPLINE`; `fromString()` |
| `PathPlayback` | A `CameraModel`: `__construct(CameraPath $path, PlaybackMode $mode = SMOOTH)`, `getPath()`, `getMode()`, `getTime()`, `getProgress()`, `getLoopCount()`, `isRunning()`, `speed()`, `getSpeed()`, `loop(?bool = true)`, `interval()`, `clearOnFinish()`, `onStop()`, `onFinish()`, `onKeyframe()`, `pause()`, `resume()`, `isPaused()`, `seek(float)` |
| `PathSample` | Readonly `position`, `rotation`, `fov`, `keyframe`, `segmentProgress` |
| `PathManager` | `getDirectory()`, `isValidName()`, `reload() : int`, `register()`, `has()`, `get()`, `save()`, `delete()`, `getFile()`, `getNames()`, `all()`, `count()` |
| `PathGenerator` | `orbit()`, `spiral()`, `line()`, `figureEight()`, `crane()` — see [Generators](paths-and-keyframes.md#generators) |

## `cinematic\editor`

See [In-game Path Editor](path-editor.md#php-api).

| Class | Main members |
| --- | --- |
| `EditorManager` | `open(Player, CameraPath\|string) : PathEditor`, `get()`, `isEditing()`, `getAll()`, `close(Player, bool $save = false)`, `closeAll(bool $save = false)`, `handleItemUse()` (internal), `tick()` (internal) |
| `PathEditor` | `getPlayer()`, `getPath()`, `getSelected()`, `getSelectedKeyframe()`, `hasUnsavedChanges()`, `isOpen()`, `isPreviewing()`, `open()`, `close(bool $save)`, `save()`, `undo()`, `addKeyframe(bool $afterSelected = false)`, `select()`, `selectNearest()`, `selectNext()`, `moveSelected(bool $rotationOnly = false)`, `deleteSelected()`, `setDuration()`, `adjustDuration()`, `setHold()`, `setEase()`, `cycleEase()`, `setLookAt(?Vector3)`, `setInterpolation()`, `setLooping()`, `setSpeed()`, `setTotalDuration()`, `preview(bool $fromSelected = false)`, `stopPreview()`, `useTool()`, `getStatusLine()` |
| `EditorTool` (enum) | `ADD`, `SELECT`, `MOVE`, `DELETE`, `TIMING`, `EASE`, `LOOK_AT`, `PREVIEW`, `SAVE`; `NBT_TAG`, `getSlot()`, `getLabel()`, `getUsage()`, `createItem()`, `fromItem()` |

## `cinematic\cutscene`

See [Cutscenes](cutscenes.md).

| Class | Main members |
| --- | --- |
| `Cutscene` | `FORMAT`, `VERSION`. `create(string)`, settings (`description()`, `skippable()`, `skipHint(?string)`, `hideHud()`, `freeze()`, `invisible()`, `restorePosition()`, `end(?float)`) and their getters, `getDuration()`, `at(float $time, CutsceneAction)`, `getEvents()`, timeline helpers (`shot()`, `model()`, `modelType()`, `path()`, `fade()`, `shake()`, `fov()`, `resetFov()`, `hud()`, `clearCamera()`, `title()`, `message()`, `actionbar()`, `tip()`, `popup()`, `sound()`, `stopSound()`, `command()`, `teleport()`, `call()`), `play(Player ...) : list<CutscenePlayer>`, `toArray()`, `fromArray()`, `toJson()`, `fromJson()` |
| `CutsceneEvent` | Readonly `time`, `action` |
| `CutscenePlayer` | `getCutscene()`, `getViewer()`, `getCamera()`, `getElapsed()`, `getProgress()`, `isRunning()`, `onEnd(Closure)`, `start()`, `tick()`, `skip()`, `stop(StopReason $reason = STOPPED)` |
| `CutsceneManager` | `getDirectory()`, `isValidName()`, `reload()`, `register()`, `get()`, `has()`, `getNames()`, `save()`, `delete()`, `play(Cutscene\|string, Player ...)`, `getPlayback()`, `isWatching()`, `stop(Player, StopReason = STOPPED)`, `skip()`, `getActive()`, `stopAll()`, `tick()` (internal) |

## `cinematic\cutscene\action`

| Class | Main members |
| --- | --- |
| `CutsceneAction` (interface) | `getType()`, `execute(CutscenePlayer)`, `getDuration() : float`, `toArray()` |
| `ActionFactory` | `register(string $type, Closure $factory)`, `fromArray(array)`, `getTypes()` |
| `CameraAction` | `camera` — wraps a `Shot`: `getShot()` |
| `ModelAction` | `model` — `fromFactory(Closure, float $duration = 0.0)`, `fromType(string, array $params = [])` |
| `PathAction` | `path` — `__construct(CameraPath\|string $path, PlaybackMode $mode = SMOOTH, float $speed = 1.0)` |
| `EffectAction` | `fade()`, `shake()`, `stopShake()`, `fov()`, `resetFov()`, `hud()`, `clear()` |
| `TextAction` | `TITLE`, `MESSAGE`, `ACTIONBAR`, `TIP`, `POPUP`; `title()`, `message()`, `actionbar()`, `tip()`, `popup()` |
| `SoundAction` | `play(string, float $volume = 1.0, float $pitch = 1.0)`, `stop(string $sound = "")` |
| `CommandAction` | `command` |
| `TeleportAction` | `teleport` |
| `CallbackAction` | `call` — runs a closure (`function(CutscenePlayer $playback) : void`); not saved to JSON |
| `Placeholders` | `apply(string $text, Player $player) : string` |

## `cinematic\event`

`CutsceneStartEvent`, `CutsceneEndEvent`, `PathStartEvent`, `PathEndEvent`, `ReplayRecordStartEvent`, `ReplayRecordStopEvent`, `ReplayPlaybackStartEvent`, `ReplayPlaybackEndEvent`. See [Events](events.md).

## `cinematic\replay`

See [Replays](replays.md) and [JSON Formats](json-formats.md#replays).

| Class | Main members |
| --- | --- |
| `Replay` | `FORMAT_VERSION`, `TICKS_PER_SECOND`. `getName()`, `rename()`, `getWorld()`, `getOrigin()`, `getRecordedAt()`, `getAuthor()`, `getDescription()`, `describe()`, `getDurationTicks()`, `getDuration()`, `getActor()`, `getActors()`, `findActor(int\|string)`, `getFrame()`, `getFrames()`, `getFrameTicks()`, `getMarkers()`, `toCameraPath(int\|string $actor, ?string $pathName = null, float $everySeconds = 0.5, ?float $eyeHeight = null)`, `toArray()`, `fromArray()`, `toJson()`, `fromJson()`, `encode()`, `decode()`; palette and frame methods used by the recorder (`frame()`, `addActor()`, `blockIndex()`, `itemIndex()`, `getItem()`, `setInitialBlock()`…) |
| `ReplayActor` | `KIND_PLAYER`, `KIND_HUMAN`, `KIND_ENTITY`; readonly `id`, `kind`, `entityType`, `name`, `width`, `height`; `isHuman()`, `createSkin()`, `encodeSkin()`, `defaultSkin()`, `toArray()`, `fromArray()` |
| `ReplayFrame` | `EVENT_SWING`, `EVENT_HURT`, `EVENT_DEATH`, `EVENT_RESPAWN`, `EVENT_CHAT`, `EVENT_MARKER`; readonly `tick`; `getMoves()`, `getStates()`, `getSpawns()`, `getDespawns()`, `getBlocks()`, `getEvents()`, setters, `toArray()`, `fromArray()` |
| `ReplayRecorder` | Options: `area(?AxisAlignedBB)`, `around(Vector3, float $radius)`, `origin()`, `players(Player ...)`, `entities()`, `blocks()`, `chat()`, `spectators()`, `maxDuration(?float)`, `filter(?Closure)`, `author()`, `description()`, `onStop(Closure)`. Control: `start()`, `pause()`, `resume()`, `mark(string $label, array $data = [])`, `stop() : Replay`, `discard()`. State: `getName()`, `getWorld()`, `isRecording()`, `isPaused()`, `getTick()`, `getElapsed()`, `getReplay()`, `covers()`, `isRecorded()` |
| `ReplayPlayer` | `MIN_SPEED` (0.1), `MAX_SPEED` (10). Options: `speed()`, `loop()`, `spectatorMode()`, `showChat()`, `showHud()`, `restorePosition()`, `onEnd()`, `onMarker()`. Camera: `freeCamera()`, `follow(int\|string $actor, float $distance = 4.0, float $height = 2.0)`, `pov()`, `orbit(int\|string $actor, float $radius = 6.0, float $speed = 20.0)`, `playPath(CameraPath)`, `getCameraMode()`. Viewers: `getViewers()`, `isViewer()`, `addViewer()`, `removeViewer()`. Control: `start()`, `pause()`, `resume()`, `togglePause()`, `seek(float)`, `skip(float)`, `seekTick(int)`, `restart()`, `stop(StopReason = STOPPED)`, `resyncBlocks()`. State: `getReplay()`, `getWorld()`, `isRunning()`, `isPaused()`, `getSpeed()`, `getTick()`, `getTime()`, `getDuration()`, `getProgress()`, `getEntity(int\|string)`, `getVisibleActors()`, `formatTime(float)` |
| `ReplayManager` | `FILE_EXTENSION` (`.replay`). `getDirectory()`, `isValidName()`, `setAutoSave()`, `isAutoSaving()`, `record()`, `getRecorder()`, `isRecording()`, `getRecorders()`, `stopAllRecordings()`, `getFile()`, `save()`, `has()`, `load()`, `delete()`, `clearCache()`, `getNames()`, `play()`, `getPlayback()`, `isWatching()`, `stopWatching()`, `getPlaybacks()`, `stopAllPlaybacks()`, `notifyBlockChange()`, `notifyEntityEvent()`, `notifyChat()`, `shutdown()` |
| `ReplaySerializer` | `encodeBlock()`, `decodeBlock()`, `encodeItem()`, `decodeItem()` (little-endian NBT, base64) |

## `cinematic\replay\entity`

Ghost entities shown during playback. They are never saved with chunks and are only visible to the viewers of their playback.

| Class | Description |
| --- | --- |
| `ReplayEntity` (interface) | `getReplayActor()`, `allowViewer()`, `disallowViewer()`, `replayMove()`, `applyReplayState()`, `playReplayEvent()` |
| `ReplayEntityTrait` | Shared implementation (no damage, no collisions, no AI). |
| `ReplayHuman` | Ghost of a player or human (`Human`). |
| `ReplayMob` | Ghost of any other entity (`Living`), sent with the recorded network type id and size. |

## `cinematic\command`

See [Commands & Permissions](commands-and-permissions.md#adding-your-own-sub-commands-php).

| Class | Main members |
| --- | --- |
| `CinematicCommand` | `/cinematic`: `addSubCommand(SubCommand ...)`, `getSubCommand(string)` |
| `SubCommand` | Readonly `name`, `usage`, `description`, `permission`, `handler`, `aliases` |
| `Args` | Argument helpers: `sender()`, `player()`, `players()`, `float()`, `int()`, `bool()`, `required()`, `keyValues()` |
| `GeneralCommands`, `CameraCommands`, `PathCommands`, `EditorCommands`, `CutsceneCommands`, `ReplayCommands` | Built-in sub-commands; `PERMISSION` constants (`cinematic.command.camera`, `.path`, `.editor`, `.cutscene`, `.replay`), plus `CutsceneCommands::SKIP_PERMISSION`, `ReplayCommands::WATCH_PERMISSION`, `GeneralCommands::RELOAD_PERMISSION` |

## `cinematic\util`

| Class | Main members |
| --- | --- |
| `Colors` | `parse(Color\|DyeColor\|string\|null) : Color` (`"black"`, `"white"`, `#rgb`, `#rrggbb`, dye names), `toFade(Color)`, `toHex(Color)` |
| `Json` | Lenient readers used by every format: `toVector3()`, `toVector3OrNull()`, `toVector2()`, `float()`, `floatOrNull()`, `int()`, `string()`, `bool()`, `array()`; writers `fromVector3()`, `fromVector2()` |
