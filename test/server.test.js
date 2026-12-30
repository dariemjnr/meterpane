import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createDashboard, hostHeaderName, isLoopback } from '../src/server.js';

let dash;
let base;
let port;

before(async () => {
	dash = createDashboard({ host: '127.0.0.1', interval: 0.5, disks: [process.cwd()] });
	dash.server.listen(0, '127.0.0.1');
	await once(dash.server, 'listening');
	port = dash.server.address().port;
	base = `http://127.0.0.1:${port}`;
});

after(() => dash.close());

// A raw request, so tests can set any Host header or method.
function request(path, { method = 'GET', host } = {}) {
	return new Promise((resolve, reject) => {
		const req = http.request({
			host: '127.0.0.1', port, path, method,
			headers: host ? { Host: host } : {},
		}, (res) => {
			let body = '';
			res.setEncoding('utf8');
			res.on('data', (c) => { body += c; });
			res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
		});
		req.on('error', reject);
		req.end();
	});
}

test('serves the page with security headers', async () => {
	const res = await fetch(`${base}/`);
	assert.equal(res.status, 200);
	assert.match(res.headers.get('content-type'), /^text\/html/);
	assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
	assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
	assert.match(await res.text(), /<script type="module" src="\/app\.js">/);
});

test('serves each static file with its type', async () => {
	for (const [path, type] of [
		['/app.js', 'text/javascript'],
		['/format.js', 'text/javascript'],
		['/style.css', 'text/css'],
		['/favicon.svg', 'image/svg+xml'],
	]) {
		const res = await fetch(base + path);
		assert.equal(res.status, 200, path);
		assert.ok(res.headers.get('content-type').startsWith(type), path);
		await res.arrayBuffer();
	}
});

test('/api/stats returns a snapshot as JSON', async () => {
	const res = await fetch(`${base}/api/stats`);
	assert.equal(res.status, 200);
	assert.equal(res.headers.get('cache-control'), 'no-store');
	const snap = await res.json();
	assert.ok(snap.cpu.count >= 1);
	assert.ok(snap.memory.total > 0);
	assert.equal(snap.disks.length, 1);
});

test('/metrics returns Prometheus text format', async () => {
	const res = await fetch(`${base}/metrics`);
	assert.equal(res.status, 200);
	assert.equal(res.headers.get('cache-control'), 'no-store');
	assert.match(res.headers.get('content-type'), /^text\/plain; version=0\.0\.4/);
	const body = await res.text();
	assert.match(body, /# TYPE meterpane_cpu_percent gauge/);
	assert.match(body, /meterpane_memory_total_bytes \d+/);
	assert.match(body, /meterpane_uptime_seconds \d+/);
});

test('/api/history fills up as samples are taken', async () => {
	await dash.tick();
	await dash.tick();
	const hist = await (await fetch(`${base}/api/history`)).json();
	assert.equal(hist.interval, 0.5);
	assert.equal(hist.minutes, 5);
	assert.ok(hist.samples.length >= 2);
	for (const s of hist.samples) {
		assert.equal(typeof s.time, 'number');
		assert.ok(s.cpu >= 0 && s.cpu <= 100);
		assert.ok(s.memory >= 0 && s.memory <= 100);
	}
});

test('/api/events streams snapshots', async () => {
	const controller = new AbortController();
	const res = await fetch(`${base}/api/events`, { signal: controller.signal });
	assert.equal(res.status, 200);
	assert.match(res.headers.get('content-type'), /^text\/event-stream/);
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let text = '';
	const deadline = Date.now() + 5000;
	while (!text.includes('event: snapshot\ndata: ') && Date.now() < deadline) {
		const { value } = await reader.read();
		text += decoder.decode(value);
	}
	assert.match(text, /^retry: 3000\n\n/);
	const data = text.split('event: snapshot\ndata: ')[1].split('\n')[0];
	assert.ok(JSON.parse(data).cpu);
	assert.equal(dash.clientCount, 1);
	controller.abort();
	await reader.cancel().catch(() => {});
});

test('HEAD returns headers without a body', async () => {
	const res = await request('/api/stats', { method: 'HEAD' });
	assert.equal(res.status, 200);
	assert.equal(res.body, '');
	assert.ok(Number(res.headers['content-length']) > 0);
});

test('other methods are refused', async () => {
	const res = await request('/api/stats', { method: 'POST' });
	assert.equal(res.status, 405);
	assert.equal(res.headers.allow, 'GET, HEAD');
});

test('unknown paths, including attempts to leave the public folder, get 404', async () => {
	for (const path of ['/nope', '/../package.json', '/%2e%2e/package.json', '/public/app.js', '/src/server.js']) {
		const res = await request(path);
		assert.equal(res.status, 404, path);
	}
});

test('requests for another host name are refused when listening locally', async () => {
	assert.equal((await request('/api/stats', { host: 'evil.example:7650' })).status, 403);
	assert.equal((await request('/api/stats', { host: `localhost:${port}` })).status, 200);
	assert.equal((await request('/api/stats', { host: `[::1]:${port}` })).status, 200);
});

test('host helpers', () => {
	assert.equal(hostHeaderName('Example.com:80'), 'example.com');
	assert.equal(hostHeaderName('[::1]:7650'), '[::1]');
	assert.equal(hostHeaderName(undefined), '');
	assert.ok(isLoopback('127.0.0.2'));
	assert.ok(isLoopback('localhost'));
	assert.ok(!isLoopback('0.0.0.0'));
	assert.ok(!isLoopback('127.example.com'));
});
