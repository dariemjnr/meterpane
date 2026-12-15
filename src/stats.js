// Reading CPU, memory and disk use from the operating system.
//
// Everything here uses Node's own modules, so meterpane needs no
// dependencies. CPU use is worked out from the difference between two
// readings of os.cpus(), so a Sampler keeps the previous reading.

import os from 'node:os';
import fs from 'node:fs';
import { readFile, statfs } from 'node:fs/promises';

// File system types that hold real data. Everything else in /proc/mounts
// (proc, sysfs, tmpfs, overlay, squashfs for snaps, ...) is left out of the
// default disk list.
const REAL_FS_TYPES = new Set([
	'ext2', 'ext3', 'ext4', 'xfs', 'btrfs', 'zfs', 'f2fs', 'jfs', 'reiserfs',
	'vfat', 'exfat', 'ntfs', 'ntfs3', 'fuseblk', 'hfsplus', 'apfs', 'bcachefs',
]);

// CPU use, as a percentage, between two readings of os.cpus().
// Each reading is an array with one { times } object per core.
// Returns { percent, cores } where cores holds one percentage per core.
export function cpuUsage(before, after) {
	let busyTotal = 0;
	let allTotal = 0;
	const cores = after.map((core, i) => {
		const prev = before[i];
		if (!prev)
			return 0;
		const all = sumTimes(core.times) - sumTimes(prev.times);
		const idle = core.times.idle - prev.times.idle;
		if (all <= 0)
			return 0;
		busyTotal += all - idle;
		allTotal += all;
		return clampPercent(((all - idle) / all) * 100);
	});
	const percent = allTotal > 0 ? clampPercent((busyTotal / allTotal) * 100) : 0;
	return { percent, cores };
}

function sumTimes(t) {
	return t.user + t.nice + t.sys + t.idle + t.irq;
}

function clampPercent(n) {
	if (!Number.isFinite(n))
		return 0;
	return Math.min(100, Math.max(0, Math.round(n * 10) / 10));
}

// Parse the text of /proc/meminfo into { total, available, swapTotal,
// swapFree } in bytes. Missing fields are null.
export function parseMeminfo(text) {
	const kb = {};
	for (const line of text.split('\n')) {
		const m = /^(\w+):\s+(\d+)\s*kB/.exec(line);
		if (m)
			kb[m[1]] = Number(m[2]) * 1024;
	}
	const pick = (key) => (key in kb ? kb[key] : null);
	let available = pick('MemAvailable');
	// Kernels before 3.14 have no MemAvailable; free + cache is close enough.
	if (available === null && pick('MemFree') !== null)
		available = pick('MemFree') + (pick('Buffers') ?? 0) + (pick('Cached') ?? 0);
	return {
		total: pick('MemTotal'),
		available,
		swapTotal: pick('SwapTotal'),
		swapFree: pick('SwapFree'),
	};
}

// Parse the text of /proc/mounts (or /proc/self/mounts) and return the mount
// points of real file systems, one per device, in the order listed.
export function parseMounts(text) {
	const seen = new Set();
	const points = [];
	for (const line of text.split('\n')) {
		const [device, rawPoint, type] = line.split(' ');
		if (!rawPoint || !REAL_FS_TYPES.has(type))
			continue;
		if (seen.has(device))
			continue;
		seen.add(device);
		points.push(unescapeMount(rawPoint));
	}
	return points;
}

// /proc/mounts writes spaces, tabs, newlines and backslashes as octal escapes.
function unescapeMount(s) {
	return s.replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

// The disks to show when none are given on the command line.
export async function defaultDisks(platform = process.platform) {
	if (platform === 'linux') {
		try {
			const points = parseMounts(await readFile('/proc/self/mounts', 'utf8'));
			if (points.length > 0)
				return points;
		} catch {
			// Fall through to the root file system.
		}
		return ['/'];
	}
	if (platform === 'win32')
		return [`${process.env.SystemDrive || 'C:'}\\`];
	if (platform === 'darwin') {
		// On macOS, "/" is a small read-only system volume; user files live on
		// the Data volume, which is what Finder and df report as the disk.
		const data = '/System/Volumes/Data';
		return fs.existsSync(data) ? [data] : ['/'];
	}
	return ['/'];
}

// Use of one file system, worked out like df: "used" counts blocks that are
// not free, and the percentage leaves out blocks reserved for root.
export function diskUsage(path, st) {
	const size = Number(st.bsize);
	const total = Number(st.blocks) * size;
	const used = (Number(st.blocks) - Number(st.bfree)) * size;
	const free = Number(st.bavail) * size;
	const usable = used + free;
	return {
		path,
		total,
		used,
		free,
		percent: usable > 0 ? clampPercent((used / usable) * 100) : 0,
	};
}

async function readDisk(path) {
	try {
		return diskUsage(path, await statfs(path));
	} catch (err) {
		return { path, error: err.code || err.message };
	}
}

async function readMemory() {
	if (process.platform === 'linux') {
		try {
			const m = parseMeminfo(await readFile('/proc/meminfo', 'utf8'));
			if (m.total !== null && m.available !== null) {
				const used = m.total - m.available;
				let swap = null;
				if (m.swapTotal !== null && m.swapFree !== null && m.swapTotal > 0) {
					const swapUsed = m.swapTotal - m.swapFree;
					swap = {
						total: m.swapTotal,
						used: swapUsed,
						percent: clampPercent((swapUsed / m.swapTotal) * 100),
					};
				}
				return {
					total: m.total,
					used,
					available: m.available,
					percent: clampPercent((used / m.total) * 100),
					swap,
				};
			}
		} catch {
			// Fall back to what os reports.
		}
	}
	const total = os.totalmem();
	const available = os.freemem();
	const used = total - available;
	return {
		total,
		used,
		available,
		percent: clampPercent((used / total) * 100),
		swap: null,
	};
}

// Keeps the previous CPU reading so each sample covers the time since the
// one before it.
export class Sampler {
	constructor({ disks }) {
		this.disks = disks;
		this.prevCpus = os.cpus();
	}

	async sample() {
		const cpus = os.cpus();
		const cpu = cpuUsage(this.prevCpus, cpus);
		this.prevCpus = cpus;
		const [memory, disks] = await Promise.all([
			readMemory(),
			Promise.all(this.disks.map(readDisk)),
		]);
		return {
			time: Date.now(),
			host: {
				hostname: os.hostname(),
				platform: process.platform,
				release: os.release(),
				arch: process.arch,
				uptime: Math.round(os.uptime()),
				// Windows has no load average; os.loadavg() returns zeros there.
				loadavg: process.platform === 'win32' ? null : os.loadavg().map((n) => Math.round(n * 100) / 100),
			},
			cpu: {
				model: cpus[0] ? cpus[0].model.trim() : '',
				count: cpus.length,
				percent: cpu.percent,
				cores: cpu.cores,
			},
			memory,
			disks,
		};
	}
}
