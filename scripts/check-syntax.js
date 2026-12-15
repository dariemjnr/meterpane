// Checks that every JavaScript file parses, without running it.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const dirs = ['bin', 'src', 'public', 'test', 'scripts'];
let failed = false;
for (const dir of dirs) {
	for (const name of readdirSync(dir)) {
		if (!name.endsWith('.js'))
			continue;
		const file = join(dir, name);
		const r = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
		if (r.status !== 0)
			failed = true;
	}
}
process.exit(failed ? 1 : 0);
