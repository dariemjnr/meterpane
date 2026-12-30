// Format a meterpane snapshot in the Prometheus text exposition format (0.0.4).

export function escapeLabelValue(value) {
	return String(value)
		.replace(/\\/g, '\\\\')
		.replace(/"/g, '\\"')
		.replace(/\n/g, '\\n');
}

function addGauge(lines, name, help, samples) {
	if (samples.length === 0)
		return;
	lines.push(`# HELP ${name} ${help}`);
	lines.push(`# TYPE ${name} gauge`);
	for (const { labels, value } of samples) {
		if (labels) {
			const pairs = Object.entries(labels)
				.map(([k, v]) => `${k}="${escapeLabelValue(v)}"`)
				.join(',');
			lines.push(`${name}{${pairs}} ${value}`);
		} else {
			lines.push(`${name} ${value}`);
		}
	}
}

export function formatPrometheusMetrics(snap) {
	const lines = [];

	if (snap.cpu && Number.isFinite(snap.cpu.percent)) {
		addGauge(lines, 'meterpane_cpu_percent', 'Overall CPU usage percentage.', [
			{ value: snap.cpu.percent },
		]);
	}

	if (snap.cpu && Array.isArray(snap.cpu.cores) && snap.cpu.cores.length > 0) {
		const coreSamples = snap.cpu.cores
			.map((value, i) => ({ labels: { core: String(i) }, value }))
			.filter((s) => Number.isFinite(s.value));
		addGauge(lines, 'meterpane_cpu_core_percent', 'Per-core CPU usage percentage.', coreSamples);
	}

	if (snap.memory) {
		if (Number.isFinite(snap.memory.total)) {
			addGauge(lines, 'meterpane_memory_total_bytes', 'Total system memory in bytes.', [
				{ value: snap.memory.total },
			]);
		}
		if (Number.isFinite(snap.memory.used)) {
			addGauge(lines, 'meterpane_memory_used_bytes', 'Used system memory in bytes.', [
				{ value: snap.memory.used },
			]);
		}
		if (snap.memory.swap && Number.isFinite(snap.memory.swap.used)) {
			addGauge(lines, 'meterpane_swap_used_bytes', 'Used swap space in bytes.', [
				{ value: snap.memory.swap.used },
			]);
		}
	}

	if (Array.isArray(snap.disks)) {
		const validDisks = snap.disks.filter(
			(d) => d && !d.error && Number.isFinite(d.total) && Number.isFinite(d.used),
		);
		addGauge(
			lines,
			'meterpane_disk_total_bytes',
			'Total filesystem size in bytes.',
			validDisks.map((d) => ({ labels: { path: d.path }, value: d.total })),
		);
		addGauge(
			lines,
			'meterpane_disk_used_bytes',
			'Used filesystem space in bytes.',
			validDisks.map((d) => ({ labels: { path: d.path }, value: d.used })),
		);
	}

	if (snap.host && Array.isArray(snap.host.loadavg) && snap.host.loadavg.length >= 3) {
		const [l1, l5, l15] = snap.host.loadavg;
		if (Number.isFinite(l1)) {
			addGauge(lines, 'meterpane_load1', '1-minute load average.', [{ value: l1 }]);
		}
		if (Number.isFinite(l5)) {
			addGauge(lines, 'meterpane_load5', '5-minute load average.', [{ value: l5 }]);
		}
		if (Number.isFinite(l15)) {
			addGauge(lines, 'meterpane_load15', '15-minute load average.', [{ value: l15 }]);
		}
	}

	if (snap.host && Number.isFinite(snap.host.uptime)) {
		addGauge(lines, 'meterpane_uptime_seconds', 'System uptime in seconds.', [
			{ value: snap.host.uptime },
		]);
	}

	return lines.length > 0 ? lines.join('\n') + '\n' : '';
}
