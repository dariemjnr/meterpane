// The dashboard page: loads recent history, then listens for live updates
// from the server and draws them.

import {
	formatBytes, formatDuration, formatPercent, level, platformName, sparklinePoints,
} from './format.js';

const SPARK_WIDTH = 300;
const SPARK_HEIGHT = 60;

const $ = (id) => document.getElementById(id);

const state = {
	slots: 150,
	lastTime: 0,
	cpu: [],
	memory: [],
};

function push(list, value) {
	list.push(value);
	while (list.length > state.slots)
		list.shift();
}

function setStatus(kind, text) {
	const el = $('status');
	el.dataset.state = kind;
	el.textContent = text;
}

function setBar(bar, percent) {
	bar.firstElementChild.style.width = `${Math.min(100, Math.max(0, percent))}%`;
	bar.dataset.level = level(percent);
	bar.setAttribute('aria-valuenow', String(Math.round(percent)));
}

function makeBar(label) {
	const bar = document.createElement('div');
	bar.className = 'bar';
	bar.setAttribute('role', 'progressbar');
	bar.setAttribute('aria-label', label);
	bar.setAttribute('aria-valuemin', '0');
	bar.setAttribute('aria-valuemax', '100');
	bar.append(document.createElement('div'));
	return bar;
}

function drawSpark(id, values) {
	const svg = $(id);
	svg.querySelector('polyline').setAttribute('points',
		sparklinePoints(values, SPARK_WIDTH, SPARK_HEIGHT, state.slots));
	const last = values[values.length - 1];
	if (last !== undefined)
		svg.dataset.level = level(last);
}

function drawHost(host, cpu) {
	$('hostname').textContent = host.hostname;
	const parts = [
		`${platformName(host.platform)} ${host.release}`,
		host.arch,
		`up ${formatDuration(host.uptime)}`,
	];
	if (host.loadavg)
		parts.push(`load ${host.loadavg.map((n) => n.toFixed(2)).join(' ')}`);
	$('system').textContent = parts.join(' · ');
	document.title = `CPU ${formatPercent(cpu.percent)} · ${host.hostname} – meterpane`;
}

function drawCpu(cpu) {
	$('cpu-percent').textContent = formatPercent(cpu.percent);
	$('cpu-percent').dataset.level = level(cpu.percent);
	$('cpu-detail').textContent = `${cpu.count} cores · ${cpu.model}`;
	drawSpark('cpu-spark', state.cpu);

	const box = $('cores');
	while (box.children.length < cpu.cores.length)
		box.append(makeBar(`Core ${box.children.length + 1}`));
	while (box.children.length > cpu.cores.length)
		box.lastElementChild.remove();
	cpu.cores.forEach((p, i) => {
		const bar = box.children[i];
		setBar(bar, p);
		bar.title = `Core ${i + 1}: ${formatPercent(p)}`;
	});
}

function drawMemory(mem) {
	$('mem-percent').textContent = formatPercent(mem.percent);
	$('mem-percent').dataset.level = level(mem.percent);
	$('mem-detail').textContent = `${formatBytes(mem.used)} used of ${formatBytes(mem.total)}`;
	drawSpark('mem-spark', state.memory);

	const row = $('swap-row');
	row.hidden = !mem.swap;
	if (mem.swap) {
		$('swap-detail').textContent =
			`${formatBytes(mem.swap.used)} of ${formatBytes(mem.swap.total)}`;
		setBar($('swap-bar'), mem.swap.percent);
	}
}

function drawDisks(disks) {
	const box = $('disks');
	const rows = disks.map((d) => {
		const row = document.createElement('div');
		row.className = 'row';
		const head = document.createElement('div');
		head.className = 'row-head';
		const name = document.createElement('span');
		name.className = 'path';
		name.textContent = d.path;
		const detail = document.createElement('span');
		head.append(name, detail);
		row.append(head);
		if (d.error) {
			detail.textContent = `Can't read (${d.error})`;
			detail.className = 'error';
		} else {
			detail.textContent =
				`${formatPercent(d.percent)} · ${formatBytes(d.used)} of ${formatBytes(d.total)} · ` +
				`${formatBytes(d.free)} free`;
			const bar = makeBar(`Disk ${d.path}`);
			setBar(bar, d.percent);
			row.append(bar);
		}
		return row;
	});
	box.replaceChildren(...rows);
}

function onSnapshot(snap) {
	// The server sends its latest snapshot again when the page connects, and
	// it may already be in the history; draw it but don't add it twice.
	if (snap.time > state.lastTime) {
		state.lastTime = snap.time;
		push(state.cpu, snap.cpu.percent);
		push(state.memory, snap.memory.percent);
	}
	drawHost(snap.host, snap.cpu);
	drawCpu(snap.cpu);
	drawMemory(snap.memory);
	drawDisks(snap.disks);
}

async function loadHistory() {
	try {
		const res = await fetch('/api/history');
		if (!res.ok)
			return;
		const hist = await res.json();
		state.slots = Math.max(2, Math.ceil((hist.minutes * 60) / hist.interval));
		state.cpu = hist.samples.map((s) => s.cpu);
		state.memory = hist.samples.map((s) => s.memory);
		if (hist.samples.length > 0)
			state.lastTime = hist.samples[hist.samples.length - 1].time;
		$('cpu-caption').textContent = `Last ${hist.minutes} minutes`;
	} catch {
		// The live stream still works without history.
	}
}

async function start() {
	await loadHistory();
	const events = new EventSource('/api/events');
	events.addEventListener('open', () => setStatus('live', 'Live'));
	events.addEventListener('error', () => setStatus('offline', 'Reconnecting…'));
	events.addEventListener('snapshot', (e) => {
		const snap = JSON.parse(e.data);
		setStatus('live', 'Live');
		onSnapshot(snap);
	});
}

start();
