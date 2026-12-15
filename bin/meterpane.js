#!/usr/bin/env node
// meterpane command line: parse options and start the dashboard server.

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createDashboard, isLoopback } from '../src/server.js';
import { defaultDisks } from '../src/stats.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = `Usage: meterpane [OPTION]...
Serve a live dashboard of this machine's CPU, memory and disk use.

  -p, --port=PORT         port to listen on (default 7650; 0 picks a free one)
  -H, --host=HOST         address to listen on (default 127.0.0.1)
  -i, --interval=SECONDS  how often to read the stats (default 2, 0.5 to 60)
  -d, --disk=PATH         show the disk that holds PATH; may be repeated
                          (default: every mounted disk on Linux, the main
                          disk elsewhere)
  -h, --help              show this help and exit
  -V, --version           show the version and exit

Then open the address it prints in a browser. The same data is at
/api/stats as JSON.
`;

function usageError(message) {
	process.stderr.write(`meterpane: ${message}\nTry 'meterpane --help' for more information.\n`);
	process.exit(2);
}

let values;
try {
	({ values } = parseArgs({
		options: {
			port: { type: 'string', short: 'p', default: '7650' },
			host: { type: 'string', short: 'H', default: '127.0.0.1' },
			interval: { type: 'string', short: 'i', default: '2' },
			disk: { type: 'string', short: 'd', multiple: true },
			help: { type: 'boolean', short: 'h' },
			version: { type: 'boolean', short: 'V' },
		},
		strict: true,
		allowPositionals: false,
	}));
} catch (err) {
	usageError(err.message);
}

if (values.help) {
	process.stdout.write(HELP);
	process.exit(0);
}
if (values.version) {
	process.stdout.write(`meterpane ${version}\n`);
	process.exit(0);
}

const port = Number(values.port);
if (!/^\d+$/.test(values.port) || port > 65535)
	usageError(`invalid port '${values.port}'`);

const interval = Number(values.interval);
if (!Number.isFinite(interval) || interval < 0.5 || interval > 60)
	usageError(`invalid interval '${values.interval}' (use 0.5 to 60 seconds)`);

const host = values.host;
const disks = values.disk ?? await defaultDisks();

const dashboard = createDashboard({ host, interval, disks });
dashboard.server.on('error', (err) => {
	if (err.code === 'EADDRINUSE')
		process.stderr.write(`meterpane: port ${port} is already in use; try --port\n`);
	else
		process.stderr.write(`meterpane: ${err.message}\n`);
	process.exit(1);
});

dashboard.server.listen(port, host, () => {
	const addr = dashboard.server.address();
	const shown = addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
	process.stdout.write(`meterpane ${version} is running at http://${shown}:${addr.port}/\n`);
	if (!isLoopback(host)) {
		process.stderr.write(
			`meterpane: warning: listening on ${host}, so anyone who can reach this ` +
			`machine on port ${addr.port} can see its stats.\n`);
	}
});

function shutdown() {
	dashboard.close().then(() => process.exit(0));
	// Don't wait forever for open connections.
	setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
