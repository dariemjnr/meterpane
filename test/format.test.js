import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	formatBytes, formatPercent, formatDuration, level, sparklinePoints, platformName,
} from '../public/format.js';

test('formatBytes uses binary units', () => {
	assert.equal(formatBytes(0), '0 B');
	assert.equal(formatBytes(1023), '1023 B');
	assert.equal(formatBytes(1536), '1.5 KiB');
	assert.equal(formatBytes(16 * 1024 ** 3), '16.0 GiB');
	assert.equal(formatBytes(512 * 1024 ** 3), '512 GiB');
	assert.equal(formatBytes(2 * 1024 ** 4), '2.0 TiB');
	assert.equal(formatBytes(-1), '–');
	assert.equal(formatBytes(NaN), '–');
});

test('formatPercent keeps a decimal only for small values', () => {
	assert.equal(formatPercent(0), '0%');
	assert.equal(formatPercent(3.46), '3.5%');
	assert.equal(formatPercent(42.6), '43%');
	assert.equal(formatPercent(100), '100%');
	assert.equal(formatPercent(undefined), '–');
});

test('formatDuration shows the two largest units', () => {
	assert.equal(formatDuration(59), '0m');
	assert.equal(formatDuration(12 * 60), '12m');
	assert.equal(formatDuration(4 * 3600 + 12 * 60), '4h 12m');
	assert.equal(formatDuration(3 * 86400 + 4 * 3600 + 5), '3d 4h');
});

test('level marks busy values', () => {
	assert.equal(level(10), 'ok');
	assert.equal(level(69.9), 'ok');
	assert.equal(level(70), 'warn');
	assert.equal(level(90), 'high');
});

test('sparklinePoints scales percentages into the box, newest on the right', () => {
	assert.equal(sparklinePoints([], 100, 50), '');
	assert.equal(sparklinePoints([0, 50, 100], 100, 50), '0,50 50,25 100,0');
	// Two values in a five-slot line start at slot 3.
	assert.equal(sparklinePoints([100, 0], 100, 40, 5), '75,0 100,40');
	// Out-of-range values are clamped.
	assert.equal(sparklinePoints([-5, 150], 10, 10), '0,10 10,0');
});

test('platformName gives friendly names', () => {
	assert.equal(platformName('darwin'), 'macOS');
	assert.equal(platformName('aix'), 'aix');
});
