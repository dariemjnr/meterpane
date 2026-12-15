// Formatting helpers for the page. They have no browser dependencies, so
// the tests import this file directly.

const UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];

// 1536 -> "1.5 KiB". One decimal below 100, none above.
export function formatBytes(bytes) {
	if (!Number.isFinite(bytes) || bytes < 0)
		return '–';
	let n = bytes;
	let unit = 0;
	while (n >= 1024 && unit < UNITS.length - 1) {
		n /= 1024;
		unit++;
	}
	const digits = unit === 0 || n >= 100 ? 0 : 1;
	return `${n.toFixed(digits)} ${UNITS[unit]}`;
}

// 42.04 -> "42%". Values under 10 keep one decimal: 3.5 -> "3.5%".
export function formatPercent(p) {
	if (!Number.isFinite(p))
		return '–';
	return p < 10 && p !== 0 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`;
}

// Seconds -> "3d 4h", "4h 12m" or "12m". Shows the two largest units.
export function formatDuration(seconds) {
	if (!Number.isFinite(seconds) || seconds < 0)
		return '–';
	const d = Math.floor(seconds / 86400);
	const h = Math.floor((seconds % 86400) / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	if (d > 0)
		return `${d}d ${h}h`;
	if (h > 0)
		return `${h}h ${m}m`;
	return `${m}m`;
}

// "ok" below 70%, "warn" from 70%, "high" from 90%.
export function level(percent) {
	if (percent >= 90)
		return 'high';
	if (percent >= 70)
		return 'warn';
	return 'ok';
}

// Points for an SVG polyline of percentages, newest on the right. The
// line always spans `slots` positions, so a short history starts partway in.
export function sparklinePoints(values, width, height, slots = values.length) {
	if (values.length === 0)
		return '';
	const step = slots > 1 ? width / (slots - 1) : 0;
	const offset = slots - values.length;
	return values.map((v, i) => {
		const x = (offset + i) * step;
		const clamped = Math.min(100, Math.max(0, v));
		const y = height - (clamped / 100) * height;
		return `${round(x)},${round(y)}`;
	}).join(' ');
}

function round(n) {
	return Math.round(n * 10) / 10;
}

const PLATFORM_NAMES = {
	linux: 'Linux',
	darwin: 'macOS',
	win32: 'Windows',
	freebsd: 'FreeBSD',
	openbsd: 'OpenBSD',
};

export function platformName(platform) {
	return PLATFORM_NAMES[platform] ?? platform;
}
