import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/meterpane.js', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function run(...args) {
	return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', timeout: 10000 });
}

test('--version prints the version', () => {
	const r = run('--version');
	assert.equal(r.status, 0);
	assert.equal(r.stdout, `meterpane ${version}\n`);
});

test('--help prints usage', () => {
	const r = run('-h');
	assert.equal(r.status, 0);
	assert.match(r.stdout, /^Usage: meterpane/);
	assert.match(r.stdout, /--interval/);
});

test('bad options exit with status 2', () => {
	for (const args of [['--nope'], ['--port', 'abc'], ['--port', '70000'], ['-i', '0.1'], ['-i', 'x'], ['extra']]) {
		const r = run(...args);
		assert.equal(r.status, 2, args.join(' '));
		assert.match(r.stderr, /^meterpane: /, args.join(' '));
	}
});

test('starts, serves stats, and stops cleanly on SIGTERM', async () => {
	const child = spawn(process.execPath, [BIN, '--port', '0', '--disk', process.cwd()], {
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let out = '';
	child.stdout.setEncoding('utf8');
	const url = await new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('server did not start')), 10000);
		child.stdout.on('data', (chunk) => {
			out += chunk;
			const m = /running at (http:\/\/\S+)/.exec(out);
			if (m) {
				clearTimeout(timer);
				resolve(m[1]);
			}
		});
		child.on('exit', () => reject(new Error(`exited early: ${out}`)));
	});
	assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
	const snap = await (await fetch(`${url}api/stats`)).json();
	assert.equal(snap.disks[0].path, process.cwd());

	if (process.platform !== 'win32') {
		const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
		child.kill('SIGTERM');
		assert.equal(await exited, 0);
	} else {
		child.kill();
	}
});

test('warns when listening on all addresses', async () => {
	const child = spawn(process.execPath, [BIN, '--port', '0', '--host', '0.0.0.0'], {
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let err = '';
	child.stderr.setEncoding('utf8');
	await new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`no warning: ${err}`)), 10000);
		child.stderr.on('data', (chunk) => {
			err += chunk;
			if (/warning: listening on 0\.0\.0\.0/.test(err)) {
				clearTimeout(timer);
				resolve();
			}
		});
	});
	child.kill();
});
