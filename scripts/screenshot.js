// Takes a screenshot of a running meterpane for the README, using headless
// Chrome or Chromium driven over the DevTools protocol. CI runs this and
// uploads the picture.
//
//   node scripts/screenshot.js docs/screenshot.png
//
// Needs Node.js 22 or newer (for the built-in WebSocket) and Chrome or
// Chromium; set CHROME to its path if it isn't found.

import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = process.argv[2] || 'docs/screenshot.png';
const port = Number(process.env.PORT || 7651);
const WIDTH = 1200;
const HEIGHT = 860;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
	if (process.env.CHROME)
		return process.env.CHROME;
	for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
		if (spawnSync('which', [name]).status === 0)
			return name;
	}
	throw new Error('no Chrome or Chromium found; set CHROME');
}

// Busy-loops for a few seconds in another process so the CPU graph shows
// some activity.
function burst(seconds) {
	const code = `const end = Date.now() + ${seconds * 1000}; while (Date.now() < end) {}`;
	return Promise.all([0, 1].map(() => new Promise((resolve) => {
		spawn(process.execPath, ['-e', code], { stdio: 'ignore' }).on('exit', resolve);
	})));
}

// Starts Chrome and resolves with the DevTools browser address it prints.
function startChrome(profile) {
	const args = [
		'--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
		'--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
		`--window-size=${WIDTH},${HEIGHT}`, 'about:blank',
	];
	// CI runners often can't start Chrome's sandbox; the page is our own.
	if (process.env.CI)
		args.unshift('--no-sandbox');
	const chrome = spawn(findChrome(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
	return new Promise((resolve, reject) => {
		let err = '';
		const timer = setTimeout(() => reject(new Error(`Chrome did not start:\n${err}`)), 30000);
		chrome.stderr.setEncoding('utf8');
		chrome.stderr.on('data', (chunk) => {
			err += chunk;
			const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
			if (m) {
				clearTimeout(timer);
				resolve({ chrome, browserUrl: m[1] });
			}
		});
		chrome.on('exit', (code) => reject(new Error(`Chrome exited (${code}):\n${err}`)));
	});
}

// A tiny DevTools protocol client: send(method, params) resolves with the
// result, and waitFor(event) resolves when that event arrives.
async function connect(wsUrl) {
	const ws = new WebSocket(wsUrl);
	await new Promise((resolve, reject) => {
		ws.addEventListener('open', resolve, { once: true });
		ws.addEventListener('error', () => reject(new Error('could not connect to Chrome')), { once: true });
	});
	let nextId = 1;
	const pending = new Map();
	const waiters = new Map();
	ws.addEventListener('message', (e) => {
		const msg = JSON.parse(e.data);
		if (msg.id && pending.has(msg.id)) {
			const { resolve, reject } = pending.get(msg.id);
			pending.delete(msg.id);
			if (msg.error)
				reject(new Error(`${msg.error.message}`));
			else
				resolve(msg.result);
		} else if (msg.method && waiters.has(msg.method)) {
			waiters.get(msg.method)();
			waiters.delete(msg.method);
		}
	});
	return {
		send(method, params = {}) {
			const id = nextId++;
			ws.send(JSON.stringify({ id, method, params }));
			return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
		},
		waitFor(method) {
			return new Promise((resolve) => waiters.set(method, resolve));
		},
		close() {
			ws.close();
		},
	};
}

async function main() {
	const bin = fileURLToPath(new URL('../bin/meterpane.js', import.meta.url));
	const server = spawn(process.execPath, [bin, '--port', String(port), '--interval', '1'],
		{ stdio: 'inherit' });
	const profile = mkdtempSync(join(tmpdir(), 'meterpane-shot-'));
	let chrome;
	try {
		// Give the graphs some history, with a few bursts of CPU work so
		// they aren't flat lines.
		for (let i = 0; i < 3; i++) {
			await sleep(8000);
			await burst(4);
		}
		await sleep(10000);

		let browserUrl;
		({ chrome, browserUrl } = await startChrome(profile));
		const page = await connect(await pageUrl(browserUrl));
		await page.send('Page.enable');
		await page.send('Emulation.setDeviceMetricsOverride',
			{ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
		const loaded = page.waitFor('Page.loadEventFired');
		await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
		await loaded;
		// Let the page load its history and receive a few live updates.
		await sleep(4000);
		const { result } = await page.send('Runtime.evaluate',
			{ expression: 'document.documentElement.scrollHeight' });
		const height = Math.max(HEIGHT, Math.ceil(result.value));
		await page.send('Emulation.setDeviceMetricsOverride',
			{ width: WIDTH, height, deviceScaleFactor: 1, mobile: false });
		await sleep(500);
		const shot = await page.send('Page.captureScreenshot', { format: 'png' });
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(out, Buffer.from(shot.data, 'base64'));
		page.close();
		console.log(`wrote ${out} (${WIDTH}x${height})`);
	} finally {
		if (chrome && chrome.exitCode === null) {
			// Wait for Chrome to exit, so it stops writing to its profile.
			const exited = new Promise((resolve) => chrome.on('exit', resolve));
			chrome.kill();
			await Promise.race([exited, sleep(5000)]);
		}
		server.kill();
		try {
			rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
		} catch (err) {
			console.error(`screenshot: could not remove ${profile}: ${err.message}`);
		}
	}
}

// The WebSocket address of the first page Chrome has open, found from the
// browser's own DevTools address.
async function pageUrl(browserUrl) {
	const { host } = new URL(browserUrl);
	const list = await (await fetch(`http://${host}/json/list`)).json();
	const target = list.find((t) => t.type === 'page');
	if (!target)
		throw new Error('Chrome has no page open');
	return target.webSocketDebuggerUrl;
}

main().catch((err) => {
	console.error(`screenshot: ${err.message}`);
	process.exit(1);
});
