// Runs the Android Gradle wrapper with a JDK that has jlink (Android Studio's
// bundled one when JAVA_HOME points elsewhere) and the default SDK location.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const env = { ...process.env };
const studio = '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
if (
  (!env.JAVA_HOME || !existsSync(join(env.JAVA_HOME, 'bin', 'jlink'))) &&
  existsSync(studio)
)
  env.JAVA_HOME = studio;
env.ANDROID_HOME ??= join(homedir(), 'Library', 'Android', 'sdk');

const { status } = spawnSync('./gradlew', process.argv.slice(2), {
  cwd: fileURLToPath(new URL('../android', import.meta.url)),
  env,
  stdio: 'inherit',
});
process.exit(status ?? 1);
