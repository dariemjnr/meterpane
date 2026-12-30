import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeLabelValue, formatPrometheusMetrics } from '../src/metrics.js';

test('escapeLabelValue escapes backslashes, double quotes and newlines', () => {
	assert.equal(escapeLabelValue('/mnt/a"b\\c\nd'), '/mnt/a\\"b\\\\c\\nd');
});

test('formatPrometheusMetrics formats a full snapshot with swap and escaped disk paths', () => {
	const snap = {
		time: 1797329209147,
		host: { hostname: 'vm', platform: 'linux', uptime: 304, loadavg: [0.5, 0.25, 0.1] },
		cpu: { model: 'Test CPU', count: 2, percent: 12.5, cores: [10, 15] },
		memory: {
			total: 16000000000,
			used: 4000000000,
			available: 12000000000,
			percent: 25,
			swap: { total: 2000000000, used: 100000000, percent: 5 },
		},
		disks: [
			{ path: '/', total: 100000, used: 40000, free: 60000, percent: 40 },
			{ path: '/mnt/data"1\\a\nb', total: 50000, used: 10000, free: 40000, percent: 20 },
			{ path: '/mnt/broken', error: 'ENOENT' },
		],
	};

	const out = formatPrometheusMetrics(snap);
	assert.ok(out.endsWith('\n'));
	assert.match(out, /^# HELP meterpane_cpu_percent .*\n# TYPE meterpane_cpu_percent gauge\nmeterpane_cpu_percent 12\.5$/m);
	assert.match(out, /meterpane_cpu_core_percent\{core="0"\} 10\nmeterpane_cpu_core_percent\{core="1"\} 15/);
	assert.match(out, /meterpane_memory_total_bytes 16000000000/);
	assert.match(out, /meterpane_memory_used_bytes 4000000000/);
	assert.match(out, /meterpane_swap_used_bytes 100000000/);
	assert.match(out, /meterpane_disk_total_bytes\{path="\/"\} 100000/);
	assert.match(out, /meterpane_disk_total_bytes\{path="\/mnt\/data\\"1\\\\a\\nb"\} 50000/);
	assert.match(out, /meterpane_disk_used_bytes\{path="\/mnt\/data\\"1\\\\a\\nb"\} 10000/);
	assert.doesNotMatch(out, /\/mnt\/broken/);
	assert.match(out, /meterpane_load1 0\.5/);
	assert.match(out, /meterpane_load5 0\.25/);
	assert.match(out, /meterpane_load15 0\.1/);
	assert.match(out, /meterpane_uptime_seconds 304/);
});

test('formatPrometheusMetrics omits swap and loadavg when absent', () => {
	const snap = {
		time: 1797329209147,
		host: { hostname: 'win', platform: 'win32', uptime: 60, loadavg: null },
		cpu: { model: 'Test CPU', count: 1, percent: 5, cores: [5] },
		memory: { total: 8000, used: 2000, available: 6000, percent: 25, swap: null },
		disks: [{ path: 'C:\\', total: 10000, used: 3000, free: 7000, percent: 30 }],
	};

	const out = formatPrometheusMetrics(snap);
	assert.doesNotMatch(out, /meterpane_swap_used_bytes/);
	assert.doesNotMatch(out, /meterpane_load/);
	assert.match(out, /meterpane_disk_total_bytes\{path="C:\\\\"\} 10000/);
	assert.match(out, /meterpane_uptime_seconds 60/);
});
