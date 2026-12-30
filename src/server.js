// The HTTP server: serves the page, a JSON API and a stream of live updates.
//
// A browser page can't read a machine's CPU, memory or disk use by itself,
// so this small server reads them and sends them to the page with
// Server-Sent Events.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { Sampler } from './stats.js';
import { formatPrometheusMetrics } from './metrics.js';

const PUBLIC = new URL('../public/', import.meta.url);

// The only files the server will send. Requests are matched against this
// list, so no request path ever reaches the file system.
const STATIC_FILES = {
	'/': ['index.html', 'text/html; charset=utf-8'],
	'/index.html': ['index.html', 'text/html; charset=utf-8'],
	'/app.js': ['app.js', 'text/javascript; charset=utf-8'],
	'/format.js': ['format.js', 'text/javascript; charset=utf-8'],
	'/style.css': ['style.css', 'text/css; charset=utf-8'],
	'/favicon.svg': ['favicon.svg', 'image/svg+xml'],
};

const SECURITY_HEADERS = {
	'Content-Security-Policy':
		"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
		"connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'no-referrer',
};

// How many minutes of CPU and memory history the page shows.
export const HISTORY_MINUTES = 5;

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLoopback(host) {
	return LOOPBACK_NAMES.has(host) || /^127\.\d+\.\d+\.\d+$/.test(host);
}

// The host name part of a Host header, without the port.
export function hostHeaderName(value) {
	if (!value)
		return '';
	if (value.startsWith('['))
		return value.slice(0, value.indexOf(']') + 1).toLowerCase();
	return value.split(':')[0].toLowerCase();
}

// Creates the server and starts sampling. Call listen() on the returned
// server, and close() on the returned object to stop everything.
export function createDashboard({ host = '127.0.0.1', interval = 2, disks }) {
	const sampler = new Sampler({ disks });
	const historySize = Math.max(2, Math.ceil((HISTORY_MINUTES * 60) / interval));
	const history = [];
	const clients = new Set();
	let latest = null;
	let pending = null;

	async function tick() {
		if (pending)
			return pending;
		pending = sampler.sample().then((snap) => {
			latest = snap;
			history.push({ time: snap.time, cpu: snap.cpu.percent, memory: snap.memory.percent });
			if (history.length > historySize)
				history.shift();
			const message = `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`;
			for (const res of clients)
				res.write(message);
			return snap;
		}).finally(() => {
			pending = null;
		});
		return pending;
	}

	const timer = setInterval(() => {
		tick().catch((err) => console.error(`meterpane: could not read stats: ${err.message}`));
	}, interval * 1000);
	timer.unref();

	// When the server only listens on this machine, refuse requests whose
	// Host header names another site. This stops a web page on another
	// domain from reading the stats through DNS rebinding.
	const checkHost = isLoopback(host);

	const server = http.createServer(async (req, res) => {
		try {
			await handle(req, res);
		} catch (err) {
			if (!res.headersSent)
				send(res, req, 500, 'text/plain; charset=utf-8', 'Internal error\n');
			else
				res.end();
			console.error(`meterpane: ${err.message}`);
		}
	});

	async function handle(req, res) {
		if (checkHost && !isLoopback(hostHeaderName(req.headers.host))) {
			send(res, req, 403, 'text/plain; charset=utf-8', 'Forbidden host\n');
			return;
		}
		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.setHeader('Allow', 'GET, HEAD');
			send(res, req, 405, 'text/plain; charset=utf-8', 'Method not allowed\n');
			return;
		}
		const path = new URL(req.url, 'http://localhost').pathname;

		if (path in STATIC_FILES) {
			const [file, type] = STATIC_FILES[path];
			const body = await readFile(new URL(file, PUBLIC));
			send(res, req, 200, type, body, { 'Cache-Control': 'no-cache' });
			return;
		}
		if (path === '/api/stats') {
			const snap = latest ?? await tick();
			sendJson(res, req, snap);
			return;
		}
		if (path === '/metrics') {
			const snap = latest ?? await tick();
			send(res, req, 200, 'text/plain; version=0.0.4; charset=utf-8', formatPrometheusMetrics(snap),
				{ 'Cache-Control': 'no-store' });
			return;
		}
		if (path === '/api/history') {
			sendJson(res, req, { interval, minutes: HISTORY_MINUTES, samples: history });
			return;
		}
		if (path === '/api/events') {
			res.writeHead(200, {
				...SECURITY_HEADERS,
				'Content-Type': 'text/event-stream; charset=utf-8',
				'Cache-Control': 'no-store',
				Connection: 'keep-alive',
			});
			if (req.method === 'HEAD') {
				res.end();
				return;
			}
			res.write('retry: 3000\n\n');
			if (latest)
				res.write(`event: snapshot\ndata: ${JSON.stringify(latest)}\n\n`);
			clients.add(res);
			req.on('close', () => clients.delete(res));
			return;
		}
		send(res, req, 404, 'text/plain; charset=utf-8', 'Not found\n');
	}

	return {
		server,
		tick,
		get clientCount() {
			return clients.size;
		},
		close() {
			clearInterval(timer);
			for (const res of clients)
				res.end();
			clients.clear();
			return new Promise((resolve) => server.close(() => resolve()));
		},
	};
}

function send(res, req, status, type, body, extra = {}) {
	const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
	res.writeHead(status, {
		...SECURITY_HEADERS,
		'Content-Type': type,
		'Content-Length': buf.length,
		...extra,
	});
	res.end(req.method === 'HEAD' ? undefined : buf);
}

function sendJson(res, req, value) {
	send(res, req, 200, 'application/json; charset=utf-8', JSON.stringify(value) + '\n',
		{ 'Cache-Control': 'no-store' });
}
