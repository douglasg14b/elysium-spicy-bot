// The container's health check (docker-compose*.yml), run by plain `node` every 10s.
// Plain JavaScript on purpose: going through `pnpm tsx` cost ~1.2s of CPU a check, nearly
// all of it pnpm and the tsx loader starting up. Keep it free of imports from the project,
// so it never needs a loader.
//
// The paths are the ones `healthCheckConstants.ts` names, which the bot's heartbeat
// (`botHearthbeat.ts`) writes; change both together.
import { readFileSync, statSync } from 'node:fs';

const PID_FILE = '/tmp/bot.pid';
const HEARTBEAT_FILE = '/tmp/bot.heartbeat';
const READY_FILE = '/tmp/bot.ready';

try {
    // 1) Bot reached "ready" at least once
    statSync(READY_FILE);

    // 2) Process exists
    const pid = Number(readFileSync(PID_FILE, 'utf8').trim());
    if (!Number.isInteger(pid)) process.exit(1);
    process.kill(pid, 0); // throws if pid is gone

    // 3) Heartbeat is fresh (<= 30s old)
    const ageMs = Date.now() - statSync(HEARTBEAT_FILE).mtimeMs;
    if (ageMs > 30_000) process.exit(1);

    process.exit(0);
} catch {
    process.exit(1);
}
