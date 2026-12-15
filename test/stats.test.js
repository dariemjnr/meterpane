import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpuUsage, parseMeminfo, parseMounts, diskUsage, defaultDisks, Sampler } from '../src/stats.js';

const core = (user, sys, idle) => ({ times: { user, nice: 0, sys, idle, irq: 0 } });

test('cpuUsage works out busy time between two readings', () => {
	const before = [core(100, 50, 850), core(0, 0, 1000)];
	const after = [core(150, 100, 950), core(0, 0, 1200)];
	const { percent, cores } = cpuUsage(before, after);
	// Core 0: 100 busy of 200. Core 1: 0 busy of 200.
	assert.deepEqual(cores, [50, 0]);
	assert.equal(percent, 25);
});

test('cpuUsage gives 0 when no time has passed or a core is new', () => {
	const r = [core(10, 10, 10)];
	assert.deepEqual(cpuUsage(r, r), { percent: 0, cores: [0] });
	assert.deepEqual(cpuUsage([], r), { percent: 0, cores: [0] });
});

test('cpuUsage rounds to one decimal and stays within 0 to 100', () => {
	const { cores } = cpuUsage([core(0, 0, 0)], [core(1, 0, 2)]);
	assert.deepEqual(cores, [33.3]);
});

const MEMINFO = `MemTotal:       16000000 kB
MemFree:         2000000 kB
MemAvailable:    6000000 kB
Buffers:          500000 kB
Cached:          3000000 kB
SwapTotal:       2000000 kB
SwapFree:        1500000 kB
HugePages_Total:       0
`;

test('parseMeminfo reads totals in bytes', () => {
	assert.deepEqual(parseMeminfo(MEMINFO), {
		total: 16000000 * 1024,
		available: 6000000 * 1024,
		swapTotal: 2000000 * 1024,
		swapFree: 1500000 * 1024,
	});
});

test('parseMeminfo estimates available memory on old kernels', () => {
	const old = MEMINFO.replace(/^MemAvailable.*\n/m, '');
	assert.equal(parseMeminfo(old).available, (2000000 + 500000 + 3000000) * 1024);
});

test('parseMeminfo returns nulls for missing fields', () => {
	assert.deepEqual(parseMeminfo(''), { total: null, available: null, swapTotal: null, swapFree: null });
});

const MOUNTS = `sysfs /sys sysfs rw,nosuid 0 0
proc /proc proc rw 0 0
/dev/nvme0n1p2 / ext4 rw,relatime 0 0
tmpfs /run tmpfs rw 0 0
/dev/nvme0n1p1 /boot/efi vfat rw 0 0
/dev/loop3 /snap/core/123 squashfs ro 0 0
/dev/nvme0n1p2 /var/lib/docker ext4 rw 0 0
/dev/sdb1 /mnt/My\\040Disk xfs rw 0 0
overlay /var/lib/docker/overlay2/x/merged overlay rw 0 0
`;

test('parseMounts keeps real file systems, once per device', () => {
	assert.deepEqual(parseMounts(MOUNTS), ['/', '/boot/efi', '/mnt/My Disk']);
});

test('diskUsage works out use like df', () => {
	const st = { bsize: 4096, blocks: 1000, bfree: 300, bavail: 250 };
	const d = diskUsage('/', st);
	assert.equal(d.total, 4096000);
	assert.equal(d.used, 700 * 4096);
	assert.equal(d.free, 250 * 4096);
	// 700 used of 950 usable blocks.
	assert.equal(d.percent, 73.7);
});

test('diskUsage handles an empty file system', () => {
	assert.equal(diskUsage('/x', { bsize: 4096, blocks: 0, bfree: 0, bavail: 0 }).percent, 0);
});

test('defaultDisks picks the main disk on each platform', async () => {
	assert.deepEqual(await defaultDisks('freebsd'), ['/']);
	assert.match((await defaultDisks('win32'))[0], /^[A-Z]:\\$/);
	assert.ok((await defaultDisks(process.platform)).length >= 1);
});

test('Sampler returns a full snapshot of this machine', async () => {
	const sampler = new Sampler({ disks: [process.cwd(), '/no/such/path/for/meterpane'] });
	const snap = await sampler.sample();
	assert.equal(typeof snap.time, 'number');
	assert.equal(typeof snap.host.hostname, 'string');
	assert.ok(snap.cpu.count >= 1);
	assert.equal(snap.cpu.cores.length, snap.cpu.count);
	assert.ok(snap.cpu.percent >= 0 && snap.cpu.percent <= 100);
	assert.ok(snap.memory.total > 0);
	assert.ok(snap.memory.used >= 0 && snap.memory.used <= snap.memory.total);
	assert.ok(snap.memory.percent >= 0 && snap.memory.percent <= 100);
	assert.ok(snap.disks[0].total > 0);
	assert.ok(snap.disks[0].percent >= 0 && snap.disks[0].percent <= 100);
	assert.equal(snap.disks[1].path, '/no/such/path/for/meterpane');
	assert.equal(snap.disks[1].error, 'ENOENT');
});
