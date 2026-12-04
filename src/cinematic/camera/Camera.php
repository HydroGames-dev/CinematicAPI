<?php

declare(strict_types=1);

namespace cinematic\camera;

use cinematic\camera\preset\Preset;
use cinematic\camera\preset\PresetRegistry;
use cinematic\math\Rotation;
use cinematic\model\CameraModel;
use cinematic\model\FollowModel;
use cinematic\model\Invalidatable;
use cinematic\model\OrbitModel;
use cinematic\model\PovModel;
use cinematic\model\StopReason;
use cinematic\model\TargetModel;
use cinematic\path\CameraPath;
use cinematic\path\PathPlayback;
use cinematic\path\PlaybackMode;
use cinematic\util\Colors;
use pocketmine\block\utils\DyeColor;
use pocketmine\color\Color;
use pocketmine\entity\Entity;
use pocketmine\math\Vector3;
use pocketmine\network\mcpe\protocol\CameraInstructionPacket;
use pocketmine\network\mcpe\protocol\CameraShakePacket;
use pocketmine\network\mcpe\protocol\CameraSplinePacket;
use pocketmine\network\mcpe\protocol\ClientboundPacket;
use pocketmine\network\mcpe\protocol\SetHudPacket;
use pocketmine\network\mcpe\protocol\types\camera\CameraFadeInstruction;
use pocketmine\network\mcpe\protocol\types\camera\CameraFadeInstructionTime;
use pocketmine\network\mcpe\protocol\types\camera\CameraFovInstruction;
use pocketmine\network\mcpe\protocol\types\camera\CameraSetInstruction;
use pocketmine\network\mcpe\protocol\types\camera\CameraSplineDefinition;
use pocketmine\network\mcpe\protocol\types\camera\CameraSplineInstruction;
use pocketmine\network\mcpe\protocol\types\camera\CameraTargetInstruction;
use pocketmine\network\mcpe\protocol\types\hud\HudElement;
use pocketmine\network\mcpe\protocol\types\hud\HudVisibility;
use pocketmine\player\Player;
use pocketmine\Server;
use function array_values;
use function count;

/**
 * Controls the camera of one player. Get it with `Cinematic::camera($player)`.
 *
 * Every method is fluent, so effects can be chained:
 *
 * ```php
 * Cinematic::camera($player)
 *     ->hideHud()
 *     ->fade("black", 0.5, 1.0, 0.5)
 *     ->moveTo(new Vector3(0, 90, 0), lookAt: new Vector3(20, 64, 20), duration: 4.0, ease: Ease::IN_OUT_SINE);
 * ```
 *
 * Long-running behaviours (orbit, follow, paths...) are {@see CameraModel}s started with {@see Camera::play()}.
 */
final class Camera{

	private ?CameraModel $model = null;
	private ?Vector3 $lastPosition = null;
	private ?Rotation $lastRotation = null;
	private bool $active = false;
	private bool $hudHidden = false;
	private bool $fovChanged = false;
	private bool $targeting = false;
	private ?int $attachedEntity = null;

	public function __construct(
		private Player $player,
		private PresetRegistry $presets
	){}

	public function getPlayer() : Player{
		return $this->player;
	}

	public function isOnline() : bool{
		return $this->player->isConnected();
	}

	public function getPresets() : PresetRegistry{
		return $this->presets;
	}

	/**
	 * Whether the camera currently shows something other than the player's normal view.
	 */
	public function isActive() : bool{
		return $this->active;
	}

	/**
	 * Last position the camera was sent to, or the player's eye position when the camera is not active.
	 */
	public function getPosition() : Vector3{
		return $this->active && $this->lastPosition !== null ? $this->lastPosition : $this->player->getEyePos();
	}

	public function getRotation() : Rotation{
		if($this->active && $this->lastRotation !== null){
			return $this->lastRotation;
		}
		$location = $this->player->getLocation();
		return new Rotation($location->yaw, $location->pitch);
	}

	// ------------------------------------------------------------------------------------------------------------
	// Low level

	public function sendPacket(ClientboundPacket $packet) : void{
		if($this->player->isConnected()){
			$this->player->getNetworkSession()->sendDataPacket($packet);
		}
	}

	/**
	 * Sends a raw camera instruction. All parameters are optional; several can be combined in one packet.
	 */
	public function sendInstruction(
		?CameraSetInstruction $set = null,
		?bool $clear = null,
		?CameraFadeInstruction $fade = null,
		?CameraTargetInstruction $target = null,
		?bool $removeTarget = null,
		?CameraFovInstruction $fieldOfView = null,
		?CameraSplineInstruction $spline = null,
		?int $attachToEntity = null,
		?bool $detachFromEntity = null
	) : self{
		$this->sendPacket(CameraInstructionPacket::create($set, $clear, $fade, $target, $removeTarget, $fieldOfView, $spline, $attachToEntity, $detachFromEntity));
		return $this;
	}

	/** Resends the camera preset list to this player. */
	public function sendPresets() : self{
		$this->sendPacket($this->presets->createPacket());
		return $this;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Shots

	/**
	 * Moves the camera according to a {@see Shot}.
	 */
	public function set(Shot $shot) : self{
		$this->sendInstruction(set: $shot->toInstruction($this->presets));
		$this->active = $shot->getPreset() !== Preset::FIRST_PERSON || $shot->getPosition() !== null;
		if($shot->getPosition() !== null){
			$this->lastPosition = $shot->getPosition();
		}
		if($shot->getRotation() !== null){
			$this->lastRotation = $shot->getRotation();
		}elseif($shot->getFacing() !== null && $this->lastPosition !== null){
			$this->lastRotation = Rotation::lookAt($this->lastPosition, $shot->getFacing());
		}
		return $this;
	}

	/**
	 * Moves the (free) camera to a position.
	 *
	 * @param Vector3|null $lookAt   point to look at; when null the rotation (or current rotation) is kept
	 * @param Rotation|null $rotation explicit rotation, ignored when $lookAt is given
	 * @param float $duration        transition time in seconds, 0 = instant
	 */
	public function moveTo(Vector3 $position, ?Vector3 $lookAt = null, ?Rotation $rotation = null, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		$shot = Shot::at($position);
		if($lookAt !== null){
			$shot = $shot->aimAt($lookAt);
		}else{
			$shot = $shot->withRotation($rotation ?? $this->getRotation());
		}
		return $this->set($duration > 0 ? $shot->ease($ease, $duration) : $shot);
	}

	/**
	 * Rotates the camera in place to look at a point.
	 */
	public function lookAt(Vector3 $target, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		return $this->moveTo($this->getPosition(), lookAt: $target, duration: $duration, ease: $ease);
	}

	/**
	 * Rotates the camera in place.
	 */
	public function rotate(float $yaw, float $pitch, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		return $this->moveTo($this->getPosition(), rotation: new Rotation($yaw, $pitch), duration: $duration, ease: $ease);
	}

	/** Switches to any registered preset ("minecraft:third_person", "myserver:drone"...). */
	public function usePreset(string $preset, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		$shot = Shot::preset($preset);
		return $this->set($duration > 0 ? $shot->ease($ease, $duration) : $shot);
	}

	public function firstPerson() : self{
		$this->usePreset(Preset::FIRST_PERSON);
		$this->active = false;
		return $this;
	}

	public function thirdPerson() : self{
		return $this->usePreset(Preset::THIRD_PERSON);
	}

	public function thirdPersonFront() : self{
		return $this->usePreset(Preset::THIRD_PERSON_FRONT);
	}

	/**
	 * Clears the camera instruction: the player sees through their own eyes again.
	 * Running models are not stopped — use {@see Camera::stop()} or {@see Camera::reset()} for that.
	 */
	public function clear() : self{
		$this->sendInstruction(
			clear: true,
			removeTarget: $this->targeting ? true : null,
			detachFromEntity: $this->attachedEntity !== null ? true : null
		);
		$this->active = false;
		$this->targeting = false;
		$this->attachedEntity = null;
		$this->lastPosition = null;
		$this->lastRotation = null;
		return $this;
	}

	/**
	 * Restores everything: stops the active model, clears the camera, resets FOV, stops shaking and shows the HUD.
	 */
	public function reset() : self{
		$this->stop(false);
		$this->clear();
		if($this->fovChanged){
			$this->resetFov();
		}
		$this->stopShake();
		if($this->hudHidden){
			$this->showHud();
		}
		return $this;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Effects

	/**
	 * Fades the screen to a colour and back.
	 *
	 * @param Color|DyeColor|string|null $color Color, DyeColor, "#rrggbb" or a dye name. null = black
	 */
	public function fade(Color|DyeColor|string|null $color = null, float $fadeIn = 0.5, float $stay = 0.5, float $fadeOut = 0.5) : self{
		return $this->sendInstruction(fade: new CameraFadeInstruction(
			new CameraFadeInstructionTime($fadeIn, $stay, $fadeOut),
			Colors::toFade(Colors::parse($color))
		));
	}

	/**
	 * Shakes the camera. Shakes stack on the client; use {@see Camera::stopShake()} to stop all of them.
	 *
	 * @param float $intensity 0..4, values above 1 are very strong
	 */
	public function shake(float $intensity = 0.5, float $duration = 1.0, ShakeType $type = ShakeType::ROTATIONAL) : self{
		$this->sendPacket(CameraShakePacket::create($intensity, $duration, $type->value, CameraShakePacket::ACTION_ADD));
		return $this;
	}

	public function stopShake() : self{
		$this->sendPacket(CameraShakePacket::create(0.0, 0.0, CameraShakePacket::TYPE_ROTATIONAL, CameraShakePacket::ACTION_STOP));
		return $this;
	}

	/**
	 * Changes the field of view (zoom). Lower values zoom in.
	 *
	 * @param float $fov degrees, the client default is about 70
	 */
	public function fov(float $fov, float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		$this->fovChanged = true;
		return $this->sendInstruction(fieldOfView: new CameraFovInstruction($fov, $duration, $ease->toProtocol(), false));
	}

	/** Restores the player's own field of view. */
	public function resetFov(float $duration = 0.0, Ease $ease = Ease::LINEAR) : self{
		$this->fovChanged = false;
		return $this->sendInstruction(fieldOfView: new CameraFovInstruction(0.0, $duration, $ease->toProtocol(), true));
	}

	/**
	 * Makes the camera track an entity (works with follow/orbit style presets).
	 * Equivalent to vanilla `/camera @s target_entity`.
	 */
	public function targetEntity(Entity $entity, ?Vector3 $centerOffset = null) : self{
		$this->targeting = true;
		return $this->sendInstruction(target: new CameraTargetInstruction($centerOffset, $entity->getId()));
	}

	/** Equivalent to vanilla `/camera @s remove_target`. */
	public function removeTarget() : self{
		$this->targeting = false;
		return $this->sendInstruction(removeTarget: true);
	}

	/**
	 * Attaches the camera to another entity, so presets like third_person or follow_orbit follow it instead of the player.
	 * Equivalent to vanilla `/camera @s attach_to_entity`.
	 */
	public function attachToEntity(Entity $entity) : self{
		$this->attachedEntity = $entity->getId();
		$this->active = true;
		return $this->sendInstruction(attachToEntity: $entity->getId());
	}

	public function detachFromEntity() : self{
		$this->attachedEntity = null;
		return $this->sendInstruction(detachFromEntity: true);
	}

	public function isAttached() : bool{
		return $this->attachedEntity !== null;
	}

	/**
	 * Sends spline definitions that can later be played by identifier (experimental client feature).
	 */
	public function sendSplineDefinitions(CameraSplineDefinition ...$definitions) : self{
		$this->sendPacket(CameraSplinePacket::create(array_values($definitions)));
		return $this;
	}

	/**
	 * Plays a client-side spline (experimental client feature). Prefer {@see Camera::playPath()} for reliable results.
	 */
	public function spline(CameraSplineInstruction $spline) : self{
		$this->active = true;
		return $this->sendInstruction(spline: $spline);
	}

	// ------------------------------------------------------------------------------------------------------------
	// HUD

	/**
	 * Hides HUD elements. Without arguments everything except touch controls is hidden.
	 */
	public function hideHud(HudElement ...$elements) : self{
		$this->hudHidden = true;
		$this->sendPacket(SetHudPacket::create(count($elements) === 0 ? Hud::cinematic() : array_values($elements), HudVisibility::HIDE));
		return $this;
	}

	/**
	 * Shows HUD elements again. Without arguments every element is restored.
	 */
	public function showHud(HudElement ...$elements) : self{
		if(count($elements) === 0){
			$this->hudHidden = false;
		}
		$this->sendPacket(SetHudPacket::create(count($elements) === 0 ? Hud::all() : array_values($elements), HudVisibility::RESET));
		return $this;
	}

	public function isHudHidden() : bool{
		return $this->hudHidden;
	}

	// ------------------------------------------------------------------------------------------------------------
	// Models

	/**
	 * Starts a camera model, replacing the current one.
	 *
	 * @template T of CameraModel
	 * @phpstan-param T $model
	 * @phpstan-return T
	 */
	public function play(CameraModel $model) : CameraModel{
		if($this->model !== null){
			$this->finishModel(StopReason::REPLACED);
		}
		$this->model = $model;
		$this->active = true;
		$model->start($this);
		return $model;
	}

	/**
	 * Stops the active model.
	 *
	 * @param bool $clear also return the view to the player
	 */
	public function stop(bool $clear = true, StopReason $reason = StopReason::STOPPED) : self{
		if($this->model !== null){
			$this->finishModel($reason);
		}
		if($clear && $this->model === null){
			$this->clear();
		}
		return $this;
	}

	public function getModel() : ?CameraModel{
		return $this->model;
	}

	public function isPlaying() : bool{
		return $this->model !== null;
	}

	/**
	 * Circles around a point or an entity.
	 */
	public function orbit(Vector3|Entity $center, float $radius = 6.0, float $height = 3.0, float $speed = 20.0) : OrbitModel{
		return $this->play(OrbitModel::around($center)->radius($radius)->height($height)->speed($speed));
	}

	/**
	 * Chase camera behind an entity.
	 */
	public function follow(Entity $entity, float $distance = 5.0, float $height = 2.0) : FollowModel{
		return $this->play(FollowModel::behind($entity)->distance($distance)->height($height));
	}

	/**
	 * Camera standing at a fixed position, turning to keep an entity (or point) in view.
	 */
	public function track(Vector3 $position, Entity|Vector3 $target) : TargetModel{
		return $this->play(TargetModel::from($position)->target($target));
	}

	/**
	 * Sees through the eyes of another entity.
	 */
	public function spectate(Entity $entity) : PovModel{
		return $this->play(PovModel::of($entity));
	}

	/**
	 * Plays a camera path.
	 *
	 * @param CameraPath|string $path a path object or the name of a saved path
	 */
	public function playPath(CameraPath|string $path, PlaybackMode $mode = PlaybackMode::SMOOTH) : PathPlayback{
		if($path instanceof CameraPath){
			$resolved = $path;
		}else{
			$resolved = \cinematic\Cinematic::paths()->get($path);
			if($resolved === null){
				throw new \InvalidArgumentException("Unknown camera path \"$path\"");
			}
		}
		return $this->play(new PathPlayback($resolved, $mode));
	}

	/**
	 * @internal called every server tick by the CameraManager
	 */
	public function tick(float $deltaSeconds) : void{
		$model = $this->model;
		if($model === null){
			return;
		}
		$failed = false;
		try{
			$alive = $model->tick($this, $deltaSeconds);
		}catch(\Throwable $e){
			Server::getInstance()->getLogger()->logException($e);
			$alive = false;
			$failed = true;
		}
		if(!$alive && $this->model === $model){
			$invalid = $failed || ($model instanceof Invalidatable && $model->isInvalidated());
			$this->finishModel($invalid ? StopReason::INVALID : StopReason::FINISHED);
		}
	}

	/**
	 * @internal
	 */
	public function close() : void{
		if($this->model !== null){
			$this->finishModel(StopReason::DISCONNECTED);
		}
	}

	private function finishModel(StopReason $reason) : void{
		$model = $this->model;
		if($model === null){
			return;
		}
		$this->model = null;
		$model->stop($this, $reason);
		//a stop listener may have started another model
		if(($reason === StopReason::FINISHED || $reason === StopReason::INVALID) && $this->model === null && $model->shouldClearOnFinish()){
			$this->clear();
		}
	}
}
