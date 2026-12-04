<?php

declare(strict_types=1);

namespace cinematic\tests;

use cinematic\path\CameraPath;
use cinematic\path\PathManager;
use pocketmine\math\Vector3;
use PHPUnit\Framework\TestCase;

final class PathManagerTest extends TestCase{

	private string $directory;
	private TestLogger $logger;

	protected function setUp() : void{
		$this->directory = sys_get_temp_dir() . "/cinematic-paths-" . bin2hex(random_bytes(4));
		$this->logger = new TestLogger();
	}

	protected function tearDown() : void{
		foreach(glob($this->directory . "/*") ?: [] as $file){
			unlink($file);
		}
		if(is_dir($this->directory)){
			rmdir($this->directory);
		}
	}

	private function manager() : PathManager{
		return new PathManager($this->directory, $this->logger);
	}

	public function testNames() : void{
		self::assertTrue(PathManager::isValidName("castle_intro-2.v1"));
		self::assertFalse(PathManager::isValidName("../escape"));
		self::assertFalse(PathManager::isValidName("with space"));
		self::assertFalse(PathManager::isValidName(""));
		self::assertFalse(PathManager::isValidName(str_repeat("a", 65)));
	}

	public function testSaveReloadDelete() : void{
		$manager = $this->manager();
		self::assertDirectoryExists($this->directory);
		$path = CameraPath::create("Intro")->point(new Vector3(0, 70, 0))->point(new Vector3(5, 70, 5), 90, 0, 3.0);
		$manager->save($path);
		self::assertFileExists($this->directory . "/Intro.json");
		self::assertTrue($manager->has("intro"), "names are case-insensitive");

		$fresh = $this->manager();
		self::assertSame(1, $fresh->reload());
		self::assertSame(["Intro"], $fresh->getNames());
		self::assertSame($path->toArray(), $fresh->get("INTRO")?->toArray());

		self::assertTrue($fresh->delete("Intro"));
		self::assertFileDoesNotExist($this->directory . "/Intro.json");
		self::assertFalse($fresh->has("Intro"));
		self::assertFalse($fresh->delete("Intro"));
	}

	public function testReloadForgetsDeletedFilesButKeepsCodePaths() : void{
		$manager = $this->manager();
		$manager->save(CameraPath::create("Saved")->point(Vector3::zero()));
		$manager->register(CameraPath::create("code")->point(Vector3::zero()));
		unlink($this->directory . "/Saved.json");
		self::assertSame(0, $manager->reload());
		self::assertSame(["code"], $manager->getNames());
	}

	public function testDeleteIgnoresLetterCase() : void{
		$manager = $this->manager();
		$manager->save(CameraPath::create("Intro")->point(Vector3::zero()));
		self::assertTrue($manager->delete("INTRO"));
		self::assertFileDoesNotExist($this->directory . "/Intro.json");
	}

	public function testRegisteredPathsAreNotSaved() : void{
		$manager = $this->manager();
		$manager->register(CameraPath::create("memory")->point(Vector3::zero()));
		self::assertTrue($manager->has("memory"));
		self::assertSame(1, $manager->count());
		self::assertFileDoesNotExist($this->directory . "/memory.json");
	}

	public function testInvalidNameCannotBeSaved() : void{
		$this->expectException(\InvalidArgumentException::class);
		$this->manager()->save(CameraPath::create("../../evil"));
	}

	public function testFileNameWinsAndBrokenFilesAreSkipped() : void{
		$manager = $this->manager();
		file_put_contents($this->directory . "/renamed.json", CameraPath::create("original")->point(Vector3::zero())->toJson());
		file_put_contents($this->directory . "/broken.json", "{oops");
		file_put_contents($this->directory . "/legacy.json", '[{"position":[0,64,0],"easeTime":1,"easeType":0}]');
		self::assertSame(2, $manager->reload());
		self::assertSame(["legacy", "renamed"], $manager->getNames());
		self::assertCount(1, $this->logger->messages);
		self::assertStringContainsString("broken.json", $this->logger->messages[0]);
		self::assertTrue($manager->delete("renamed"));
		self::assertFileDoesNotExist($this->directory . "/renamed.json");
	}
}
