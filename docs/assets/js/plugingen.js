/**
 * Plugin generator: turns camera paths, cutscenes and triggers (a command, or joining the server) into the files of a
 * PocketMine-MP 5 plugin that depends on CinematicAPI.
 *
 *   const result = generatePlugin(config);   // {files: [{path, content}], problems: [{level, message}], info}
 *
 * The generated Main.php loads resources/paths/<name>.json with CameraPath::fromJson() and
 * resources/cutscenes/<name>.json with Cutscene::fromJson(), registers them (the file name is the name, like the
 * plugin's own data folder), and plays them with Cinematic::playCutscene() / Camera::playPath().
 */
import { CameraPath, PlaybackMode, isValidName } from './cinematic.js';
import { Cutscene } from './catalog.js';
import { phpString, yamlScalar } from './codegen.js';

export const SITE_URL = 'https://hydrogames-dev.github.io/CinematicAPI/';

/** PluginDescription: /^[A-Za-z0-9 _.-]+$/ (spaces become _). We keep it to characters that are safe in file names. */
export const PLUGIN_NAME_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const NAMESPACE_SEGMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const COMMAND_RE = /^[a-z0-9_-]{1,32}$/;
const PHP_RESERVED = new Set(('abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty '
	+ 'enddeclare endfor endforeach endif endswitch endwhile enum eval exit extends final finally fn for foreach function global goto if implements '
	+ 'include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require '
	+ 'require_once return static switch throw trait try unset use var while xor yield self parent true false null int float bool string void '
	+ 'iterable object mixed never').split(' '));
/** Commands that already exist on most servers (PocketMine-MP and CinematicAPI). */
const TAKEN_COMMANDS = new Set(('ban ban-ip banlist clear defaultgamemode deop difficulty dumpmemory effect enchant gamemode gc give help kick kill list me op '
	+ 'pardon pardon-ip particle plugins save-all save-off save-on say seed setworldspawn spawnpoint status stop tell time timings title tp transferserver '
	+ 'version whitelist xp cinematic cam cine ver pl about').split(' '));

export const PERMISSION_DEFAULTS = ['true', 'op', 'notop', 'false'];

/** "Hydro Games" -> "hydrogames" (a namespace / permission segment). */
export function slug(text) {
	let out = String(text ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '');
	if (out !== '' && /^[0-9]/.test(out)) out = `_${out}`;
	if (PHP_RESERVED.has(out)) out = `${out}_`;
	return out;
}

export function defaultNamespace(config) {
	return `${slug(config.author) || 'myserver'}\\${slug(config.name) || 'plugin'}`;
}

export function resolveNamespace(config) {
	const ns = String(config.namespace ?? '').trim().replace(/^\\+|\\+$/g, '');
	return ns === '' ? defaultNamespace(config) : ns;
}

export function permissionPrefix(config) {
	return slug(config.name) || 'plugin';
}

export function assetKey(asset) {
	return `${asset.kind}:${asset.name.toLowerCase()}`;
}

/** Normalized JSON text of an asset (throws when the data is invalid). */
export function assetJson(asset) {
	if (asset.kind === 'path') {
		const path = CameraPath.fromArray(asset.data, asset.name);
		path.name = asset.name;
		return path.toJson();
	}
	const cutscene = Cutscene.fromArray(asset.data, asset.name);
	cutscene.name = asset.name;
	return JSON.stringify(cutscene.toArray(), null, 4);
}

/** Names of saved paths a cutscene asset plays by name. */
export function referencedPaths(asset) {
	if (asset.kind !== 'cutscene') return [];
	try {
		return Cutscene.fromArray(asset.data, asset.name).getReferencedPaths();
	} catch {
		return [];
	}
}

function describeTrigger(trigger) {
	return trigger.type === 'command' ? `/${trigger.command || '?'}` : `join${trigger.firstJoinOnly ? ' (first join)' : ''}`;
}

/** Checks the configuration. Returns [{level: 'error'|'warning', message}]. */
export function validate(config) {
	const problems = [];
	const error = (message) => problems.push({ level: 'error', message });
	const warning = (message) => problems.push({ level: 'warning', message });

	if (!PLUGIN_NAME_RE.test(config.name ?? '')) error('Plugin name: start with a letter, then letters, digits, _ . - (up to 64 characters).');
	if (String(config.name ?? '').toLowerCase() === 'cinematicapi') error('The plugin cannot be called CinematicAPI.');
	if (!String(config.version ?? '').trim()) error('Give the plugin a version (for example 1.0.0).');
	const ns = resolveNamespace(config);
	const segments = ns.split('\\');
	if (segments.some((s) => !NAMESPACE_SEGMENT_RE.test(s) || PHP_RESERVED.has(s.toLowerCase()))) {
		error(`Namespace "${ns}": use parts made of letters, digits and _ separated by \\ (no PHP keywords).`);
	} else if (/^(pocketmine|cinematic)$/i.test(segments[0])) {
		error(`Namespace "${ns}" belongs to ${segments[0].toLowerCase() === 'cinematic' ? 'CinematicAPI' : 'PocketMine-MP'}: choose your own (for example yourname\\${slug(config.name) || 'plugin'}).`);
	}

	const seen = new Set();
	for (const asset of config.assets) {
		const label = `${asset.kind === 'path' ? 'Path' : 'Cutscene'} "${asset.name}"`;
		if (!isValidName(asset.name)) error(`${label}: names may only contain letters, digits, _ - . (1-64 characters).`);
		if (seen.has(assetKey(asset))) error(`${label} is included twice.`);
		seen.add(assetKey(asset));
		try {
			assetJson(asset);
			// Camera::playPath() throws "Path ... has no keyframes": the command would fail with an internal error
			if (asset.kind === 'path' && CameraPath.fromArray(asset.data, asset.name).keyframes.length === 0) error(`${label} has no keyframes.`);
			if (asset.kind === 'cutscene' && Cutscene.fromArray(asset.data, asset.name).events.length === 0) warning(`${label} has no events: playing it does nothing.`);
		} catch (e) {
			error(`${label} is not valid: ${e.message}`);
		}
	}
	if (!config.assets.length) error('Add at least one camera path or cutscene.');

	const pathNames = new Set(config.assets.filter((a) => a.kind === 'path').map((a) => a.name.toLowerCase()));
	for (const asset of config.assets) {
		for (const name of referencedPaths(asset)) {
			if (!pathNames.has(name.toLowerCase())) {
				warning(`Cutscene "${asset.name}" plays the path "${name}", which is not in this plugin. Add it, or make sure the server has it in plugin_data/CinematicAPI/paths.`);
			}
		}
	}

	if (!config.triggers.length) warning('No trigger: the plugin only registers the paths and cutscenes (play them with /cinematic or from your own code).');
	const commands = new Set();
	config.triggers.forEach((trigger, index) => {
		const label = `Trigger ${index + 1} (${describeTrigger(trigger)})`;
		if (!config.assets.some((a) => assetKey(a) === trigger.asset)) error(`${label}: choose what it plays.`);
		if (trigger.type === 'command') {
			const command = String(trigger.command ?? '');
			if (!COMMAND_RE.test(command)) error(`${label}: command names use lower-case letters, digits, _ and - (up to 32 characters, no /).`);
			// plugin.yml command names are array keys: PHP turns "123" into the number 123 and PocketMine-MP rejects the plugin
			else if (/^-?[0-9]+$/.test(command)) error(`${label}: a command name cannot be only a number.`);
			else if (commands.has(command)) error(`${label}: /${command} is used by another trigger.`);
			else if (TAKEN_COMMANDS.has(command)) warning(`${label}: /${command} already exists on most servers; PocketMine-MP will rename yours to /${(config.name || 'plugin').toLowerCase()}:${command}.`);
			commands.add(command);
			if (!PERMISSION_DEFAULTS.includes(trigger.permission)) error(`${label}: unknown permission default "${trigger.permission}".`);
			if (trigger.others && !PERMISSION_DEFAULTS.includes(trigger.othersPermission)) error(`${label}: unknown permission default "${trigger.othersPermission}".`);
		} else if (trigger.type === 'join') {
			const delay = Number(trigger.delay);
			if (!Number.isInteger(delay) || delay < 1 || delay > 72000) error(`${label}: the delay must be a whole number of ticks between 1 and 72000.`);
			else if (delay < 20) warning(`${label}: a delay under 20 ticks (1 s) may start before the player's client has finished loading the world.`);
		} else {
			error(`${label}: unknown trigger type.`);
		}
	});
	const joinCount = config.triggers.filter((t) => t.type === 'join').length;
	if (joinCount > 1) warning(`${joinCount} join triggers: each one replaces the camera of the previous one when they overlap.`);
	return problems;
}

// ---------------------------------------------------------------------------------------------------------------
// File generators

function assetOf(config, key) {
	return config.assets.find((a) => assetKey(a) === key) ?? null;
}

function playStatement(config, trigger, indent) {
	const asset = assetOf(config, trigger.asset);
	if (!asset) return `${indent}//nothing to play`;
	if (asset.kind === 'cutscene') return `${indent}$this->playCutscene(${phpString(asset.name)}, $player);`;
	const mode = PlaybackMode.fromString(trigger.mode ?? 'smooth').toUpperCase();
	return `${indent}$this->playPath(${phpString(asset.name)}, $player, PlaybackMode::${mode});`;
}

function assetLabel(asset) {
	return asset ? `the ${asset.kind === 'path' ? 'camera path' : 'cutscene'} ${asset.name}` : 'nothing';
}

export function pluginYml(config) {
	const prefix = permissionPrefix(config);
	const ns = resolveNamespace(config);
	// names such as "Yes", "On" or "Null" (and commands such as /on or /y) are quoted, or YAML reads them as true/null
	const lines = [
		`name: ${yamlScalar(config.name)}`,
		`main: ${ns}\\Main`,
		`version: ${JSON.stringify(String(config.version).trim())}`,
		'api: 5.0.0',
	];
	if (String(config.author ?? '').trim()) lines.push(`author: ${yamlScalar(config.author.trim())}`);
	lines.push(`description: ${yamlScalar(String(config.description ?? '').trim() || 'Camera paths and cutscenes made with CinematicAPI')}`);
	lines.push(`website: ${SITE_URL}`);
	lines.push('depend: [CinematicAPI]');

	const commands = config.triggers.filter((t) => t.type === 'command');
	if (commands.length) {
		lines.push('', 'commands:');
		for (const trigger of commands) {
			const asset = assetOf(config, trigger.asset);
			lines.push(`  ${yamlScalar(trigger.command)}:`);
			lines.push(`    description: ${JSON.stringify(String(trigger.description ?? '').trim() || `Plays ${assetLabel(asset)}`)}`);
			lines.push(`    usage: ${JSON.stringify(`/${trigger.command}${trigger.others ? ' [player]' : ''}`)}`);
			lines.push(`    permission: ${prefix}.command.${trigger.command}`);
		}
		lines.push('', 'permissions:');
		for (const trigger of commands) {
			lines.push(`  ${prefix}.command.${trigger.command}:`);
			lines.push(`    default: ${trigger.permission}`);
			lines.push(`    description: ${JSON.stringify(`Use /${trigger.command}`)}`);
			if (trigger.others) {
				lines.push(`  ${prefix}.command.${trigger.command}.others:`);
				lines.push(`    default: ${trigger.othersPermission}`);
				lines.push(`    description: ${JSON.stringify(`Use /${trigger.command} on other players`)}`);
			}
		}
	}
	return lines.join('\n') + '\n';
}

export function mainPhp(config) {
	const ns = resolveNamespace(config);
	const prefix = permissionPrefix(config);
	const paths = config.assets.filter((a) => a.kind === 'path').map((a) => a.name);
	const cutscenes = config.assets.filter((a) => a.kind === 'cutscene').map((a) => a.name);
	const commands = config.triggers.filter((t) => t.type === 'command');
	const joins = config.triggers.filter((t) => t.type === 'join');
	const playsKind = (kind) => config.triggers.some((t) => assetOf(config, t.asset)?.kind === kind);
	const usesPaths = playsKind('path');
	const usesCutscenes = playsKind('cutscene');
	const anyOthers = commands.some((t) => t.others);

	const uses = new Set(['cinematic\\Cinematic', 'pocketmine\\plugin\\PluginBase']);
	if (paths.length) uses.add('cinematic\\path\\CameraPath');
	if (cutscenes.length) uses.add('cinematic\\cutscene\\Cutscene');
	if (usesPaths) uses.add('cinematic\\path\\PlaybackMode');
	if (usesPaths || usesCutscenes) uses.add('pocketmine\\player\\Player');
	if (commands.length) {
		uses.add('pocketmine\\command\\Command');
		uses.add('pocketmine\\command\\CommandSender');
		uses.add('pocketmine\\utils\\TextFormat');
	}
	if (joins.length) {
		uses.add('pocketmine\\event\\Listener');
		uses.add('pocketmine\\event\\player\\PlayerJoinEvent');
		uses.add('pocketmine\\scheduler\\ClosureTask');
	}
	const list = (names) => `[${names.map((n) => phpString(n)).join(', ')}]`;

	const out = [];
	out.push('<?php', '', 'declare(strict_types=1);', '', `namespace ${ns};`, '');
	out.push(...[...uses].sort((a, b) => a.localeCompare(b)).map((u) => `use ${u};`), '');
	out.push('/**');
	out.push(` * ${config.name}: generated with the CinematicAPI Plugin Generator (${SITE_URL}plugin.html).`);
	out.push(' *');
	out.push(' * The camera paths and cutscenes are in resources/paths and resources/cutscenes; the file name is the name.');
	out.push(' * Edit them with the web tools, then replace the files (or generate the plugin again).');
	out.push(' */');
	out.push(`final class Main extends PluginBase${joins.length ? ' implements Listener' : ''}{`, '');
	if (paths.length) out.push('\t/** Camera paths in resources/paths/<name>.json */', `\tprivate const PATHS = ${list(paths)};`, '');
	if (cutscenes.length) out.push('\t/** Cutscenes in resources/cutscenes/<name>.json */', `\tprivate const CUTSCENES = ${list(cutscenes)};`, '');

	// onEnable
	out.push('\tprotected function onEnable() : void{');
	if (paths.length) {
		out.push(
			'\t\tforeach(self::PATHS as $name){',
			'\t\t\ttry{',
			'\t\t\t\tCinematic::paths()->register(CameraPath::fromJson($this->readResource("paths/$name.json"), $name)->rename($name));',
			'\t\t\t}catch(\\Throwable $e){',
			'\t\t\t\t$this->getLogger()->error("Could not load the camera path \\"$name\\": " . $e->getMessage());',
			'\t\t\t}',
			'\t\t}',
		);
	}
	if (cutscenes.length) {
		out.push(
			'\t\tforeach(self::CUTSCENES as $name){',
			'\t\t\ttry{',
			'\t\t\t\tCinematic::cutscenes()->register(Cutscene::fromJson($this->readResource("cutscenes/$name.json"), $name)->rename($name));',
			'\t\t\t}catch(\\Throwable $e){',
			'\t\t\t\t$this->getLogger()->error("Could not load the cutscene \\"$name\\": " . $e->getMessage());',
			'\t\t\t}',
			'\t\t}',
		);
	}
	if (joins.length) out.push('\t\t$this->getServer()->getPluginManager()->registerEvents($this, $this);');
	out.push('\t}', '');

	out.push(
		'\tprivate function readResource(string $file) : string{',
		'\t\t$contents = @file_get_contents($this->getResourcePath($file));',
		'\t\tif($contents === false){',
		'\t\t\tthrow new \\RuntimeException("missing file resources/$file");',
		'\t\t}',
		'\t\treturn $contents;',
		'\t}',
	);

	// commands
	if (commands.length) {
		out.push('', '\t/**', '\t * @param string[] $args', '\t */');
		out.push('\tpublic function onCommand(CommandSender $sender, Command $command, string $label, array $args) : bool{');
		out.push('\t\tswitch($command->getName()){');
		for (const trigger of commands) {
			const others = trigger.others ? phpString(`${prefix}.command.${trigger.command}.others`) : 'null';
			out.push(`\t\t\tcase ${phpString(trigger.command)}:`);
			out.push(`\t\t\t\t$player = $this->findTarget($sender, $args, ${others});`);
			out.push('\t\t\t\tif($player !== null){');
			out.push(playStatement(config, trigger, '\t\t\t\t\t'));
			out.push('\t\t\t\t}');
			out.push('\t\t\t\treturn true;');
		}
		out.push('\t\t\tdefault:', '\t\t\t\treturn false;', '\t\t}', '\t}', '');
		out.push(
			'\t/**',
			'\t * The player a command plays for: the sender, or the player named in the first argument.',
			'\t *',
			'\t * @param string[] $args',
			'\t */',
			'\tprivate function findTarget(CommandSender $sender, array $args, ?string $othersPermission) : ?Player{',
		);
		if (anyOthers) {
			out.push(
				'\t\tif(isset($args[0]) && $othersPermission !== null){',
				'\t\t\tif(!$sender->hasPermission($othersPermission)){',
				'\t\t\t\t$sender->sendMessage(TextFormat::RED . "You don\'t have permission to use this on other players.");',
				'\t\t\t\treturn null;',
				'\t\t\t}',
				'\t\t\t$player = $this->getServer()->getPlayerByPrefix($args[0]);',
				'\t\t\tif($player === null){',
				'\t\t\t\t$sender->sendMessage(TextFormat::RED . "No online player matches \\"" . $args[0] . "\\".");',
				'\t\t\t}',
				'\t\t\treturn $player;',
				'\t\t}',
			);
		}
		out.push(
			'\t\tif($sender instanceof Player){',
			'\t\t\treturn $sender;',
			'\t\t}',
			anyOthers
				? '\t\t$sender->sendMessage(TextFormat::RED . ($othersPermission !== null ? "Give a player name to use this from the console." : "Use this command in-game."));'
				: '\t\t$sender->sendMessage(TextFormat::RED . "Use this command in-game.");',
			'\t\treturn null;',
			'\t}',
		);
	}

	// join triggers
	if (joins.length) {
		out.push('', '\tpublic function onJoin(PlayerJoinEvent $event) : void{', '\t\t$player = $event->getPlayer();');
		joins.forEach((trigger, index) => {
			const asset = assetOf(config, trigger.asset);
			let indent = '\t\t';
			if (index > 0) out.push('');
			out.push(`\t\t//${assetLabel(asset)}, ${trigger.delay} ticks after joining${trigger.firstJoinOnly ? ', on the first join only' : ''}`);
			if (trigger.firstJoinOnly) {
				out.push('\t\tif(!$player->hasPlayedBefore()){');
				indent = '\t\t\t';
			}
			out.push(
				`${indent}$this->getScheduler()->scheduleDelayedTask(new ClosureTask(function() use ($player) : void{`,
				`${indent}\tif($player->isOnline()){`,
				playStatement(config, trigger, `${indent}\t\t`),
				`${indent}\t}`,
				`${indent}}), ${Math.max(1, Math.trunc(Number(trigger.delay) || 1))});`,
			);
			if (trigger.firstJoinOnly) out.push('\t\t}');
		});
		out.push('\t}');
	}

	// players
	if (usesCutscenes) {
		out.push(
			'',
			'\tprivate function playCutscene(string $name, Player $player) : void{',
			'\t\t$cutscene = Cinematic::cutscenes()->get($name);',
			'\t\tif($cutscene === null){',
			'\t\t\t$this->getLogger()->warning("The cutscene \\"$name\\" is not loaded");',
			'\t\t\treturn;',
			'\t\t}',
			'\t\tCinematic::playCutscene($cutscene, $player);',
			'\t}',
		);
	}
	if (usesPaths) {
		out.push(
			'',
			'\tprivate function playPath(string $name, Player $player, PlaybackMode $mode) : void{',
			'\t\t$path = Cinematic::paths()->get($name);',
			'\t\tif($path === null){',
			'\t\t\t$this->getLogger()->warning("The camera path \\"$name\\" is not loaded");',
			'\t\t\treturn;',
			'\t\t}',
			'\t\tCinematic::camera($player)->playPath($path, $mode);',
			'\t}',
		);
	}
	out.push('}', '');
	return out.join('\n');
}

export function readme(config) {
	const prefix = permissionPrefix(config);
	const lines = [];
	const title = `${config.name} ${String(config.version).trim()}`;
	lines.push(title, '='.repeat(title.length), '');
	if (String(config.description ?? '').trim()) lines.push(config.description.trim(), '');
	lines.push(
		'A PocketMine-MP 5 plugin generated with the CinematicAPI Plugin Generator:',
		`${SITE_URL}plugin.html`,
		'',
		'INSTALL',
		'-------',
		`1. Put ${config.name}.phar in your server's plugins folder.`,
		'2. CinematicAPI must be installed too (this plugin depends on it):',
		'   https://github.com/HydroGames-dev/CinematicAPI',
		'3. Restart the server.',
		'',
		'The source zip contains the same files as a folder. Folder plugins only load with the DevTools plugin;',
		'otherwise build a .phar from the folder (or use the .phar from the generator).',
		'',
	);
	const commands = config.triggers.filter((t) => t.type === 'command');
	const joins = config.triggers.filter((t) => t.type === 'join');
	if (commands.length) {
		lines.push('COMMANDS', '--------');
		for (const trigger of commands) {
			const asset = assetOf(config, trigger.asset);
			lines.push(`/${trigger.command}${trigger.others ? ' [player]' : ''}  -  plays ${assetLabel(asset)}`);
			lines.push(`    permission ${prefix}.command.${trigger.command} (default: ${trigger.permission})`);
			if (trigger.others) lines.push(`    permission ${prefix}.command.${trigger.command}.others for other players (default: ${trigger.othersPermission})`);
		}
		lines.push('');
	}
	if (joins.length) {
		lines.push('ON JOIN', '-------');
		for (const trigger of joins) {
			lines.push(`Plays ${assetLabel(assetOf(config, trigger.asset))} ${trigger.delay} ticks (${Number(trigger.delay) / 20} s) after a player joins${trigger.firstJoinOnly ? ', on their first join only' : ''}.`);
		}
		lines.push('');
	}
	lines.push('FILES', '-----');
	for (const file of pluginFiles(config, { readme: false })) lines.push(file.path);
	lines.push(
		'',
		'The paths and cutscenes are also available to /cinematic path play <name> and /cinematic cutscene play <name>.',
		'To change one, open its JSON file in the web tools (Path Editor / Cutscene Builder), then replace the file',
		'in resources/ (the file name is the name) or generate the plugin again.',
		'',
		'If plugin_data/CinematicAPI has a path or cutscene with the same name, "/cinematic reload" replaces the one',
		'registered by this plugin until the next restart. Give yours unique names to avoid that.',
		'',
	);
	return lines.join('\n');
}

/** Every file of the plugin, relative to the plugin root. */
export function pluginFiles(config, { readme: withReadme = true } = {}) {
	const ns = resolveNamespace(config);
	const files = [
		{ path: 'plugin.yml', content: () => pluginYml(config), lang: 'yaml' },
		{ path: `src/${ns.replace(/\\/g, '/')}/Main.php`, content: () => mainPhp(config), lang: 'php' },
	];
	for (const asset of config.assets) {
		files.push({ path: `resources/${asset.kind === 'path' ? 'paths' : 'cutscenes'}/${asset.name}.json`, content: () => assetJson(asset), lang: 'json', asset });
	}
	if (withReadme) files.push({ path: 'README.txt', content: () => readme(config), lang: null });
	return files;
}
