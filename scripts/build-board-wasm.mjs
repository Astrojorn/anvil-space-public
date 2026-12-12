import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = resolve(process.argv[2] || join(root, 'target', 'board-wasm'));
const target = 'wasm32-unknown-unknown';
const executable = process.platform === 'win32' ? 'wasm-bindgen.exe' : 'wasm-bindgen';
const local = join(root, 'target', 'wasm-tools', 'bin', executable);
const bindgen = process.env.TELA_WASM_BINDGEN || (existsSync(local) ? local : executable);

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

mkdirSync(out, { recursive: true });
// Keep target_features for wasm-bindgen. The web output is stripped by the generator.
run('cargo', ['build', '--release', '--locked', '--config', 'profile.release.strip="none"',
  '-p', 'tela-format', '--target', target, '--features', 'wasm']);
const targetDir = resolve(root, process.env.CARGO_TARGET_DIR || 'target');
run(bindgen, ['--target', 'web', '--out-dir', out, join(targetDir, target, 'release', 'tela_format.wasm')]);
