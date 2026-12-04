<?php

/**
 * Builds the plugin phar: php -dphar.readonly=0 build/build-phar.php [output file]
 *
 * The phar contains plugin.yml, src/, resources/ and the license, which is everything the server needs.
 */

declare(strict_types=1);

const INCLUDE_PATHS = ["plugin.yml", "src", "resources", "LICENSE"];

if(ini_get("phar.readonly") === "1"){
	fwrite(STDERR, "phar.readonly is enabled. Run: php -dphar.readonly=0 " . $argv[0] . PHP_EOL);
	exit(1);
}

$root = dirname(__DIR__);
$manifest = file_get_contents($root . "/plugin.yml");
if($manifest === false){
	fwrite(STDERR, "plugin.yml not found" . PHP_EOL);
	exit(1);
}
$read = static function(string $key) use ($manifest) : string{
	return preg_match('/^' . preg_quote($key, '/') . ':\s*["\']?([^"\'\r\n#]+?)["\']?\s*(?:#.*)?$/m', $manifest, $match) === 1 ? trim($match[1]) : "";
};
$name = $read("name") !== "" ? $read("name") : "CinematicAPI";
$version = $read("version") !== "" ? $read("version") : "dev";

$output = $argv[1] ?? $root . "/build/out/{$name}_v{$version}.phar";
$outputDir = dirname($output);
if(!is_dir($outputDir) && !mkdir($outputDir, 0777, true) && !is_dir($outputDir)){
	fwrite(STDERR, "Cannot create $outputDir" . PHP_EOL);
	exit(1);
}
if(file_exists($output)){
	unlink($output);
}

$files = [];
foreach(INCLUDE_PATHS as $path){
	$full = $root . "/" . $path;
	if(is_file($full)){
		$files[$path] = $full;
	}elseif(is_dir($full)){
		$iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($full, FilesystemIterator::SKIP_DOTS));
		/** @var SplFileInfo $file */
		foreach($iterator as $file){
			if($file->isFile()){
				$relative = str_replace("\\", "/", substr($file->getPathname(), strlen($root) + 1));
				$files[$relative] = $file->getPathname();
			}
		}
	}
}
ksort($files);

$phar = new Phar($output);
$phar->setMetadata([
	"name" => $name,
	"version" => $version,
	"main" => $read("main"),
	"api" => $read("api"),
	"creationDate" => time()
]);
$phar->setStub('<?php echo "' . $name . ' v' . $version . ' is a PocketMine-MP / Axolotl-PM plugin. Put it in the plugins folder." . PHP_EOL; __HALT_COMPILER();');
$phar->setSignatureAlgorithm(Phar::SHA256);
$phar->startBuffering();
foreach($files as $relative => $path){
	$phar->addFile($path, $relative);
}
$phar->compressFiles(Phar::GZ);
$phar->stopBuffering();

echo "Built $output (" . count($files) . " files, " . round(filesize($output) / 1024, 1) . " KiB)" . PHP_EOL;
