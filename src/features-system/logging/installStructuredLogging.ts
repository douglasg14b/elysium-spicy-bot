/**
 * Makes every line this process prints one JSON object with a `level` field, for Fluent Bit
 * to ship from the container's stdout to OpenObserve. Import it for its side effect as the
 * **first** import of each process the container runs (`src/bot.ts`, `migrate.ts`): ESM
 * evaluates imports in order, and anything that logs or throws before this has run prints
 * plain text.
 *
 * It replaces the `console` methods rather than asking code to use a logger, so library
 * output is caught too and call sites keep their `console.*` (which the tests spy on).
 *
 * `LOG_FORMAT=text` leaves the console alone, for a person reading a terminal
 * (`pnpm dev:bot` sets it). Read here, not in `environment.ts`, because that module throws
 * on a missing variable and must not be evaluated before this one.
 */
import env from 'env-var';

import { formatLogLine } from './formatLogLine';
import type { LogLevel } from './formatLogLine';

const LOG_FORMAT = env.get('LOG_FORMAT').default('json').asEnum(['json', 'text']);

function writeLine(level: LogLevel, args: readonly unknown[]): void {
    process.stdout.write(`${formatLogLine(level, args, new Date())}\n`);
}

if (LOG_FORMAT === 'json') {
    console.debug = (...args: unknown[]) => writeLine('debug', args);
    console.log = (...args: unknown[]) => writeLine('info', args);
    console.info = (...args: unknown[]) => writeLine('info', args);
    console.warn = (...args: unknown[]) => writeLine('warn', args);
    console.error = (...args: unknown[]) => writeLine('error', args);

    // Node's own crash report is a multi-line stack on stderr, which Fluent Bit would ship
    // as one record per line. Same outcome (exit 1), one line. An unhandled rejection with
    // no handler of its own (migrate.ts has none) arrives here too.
    process.on('uncaughtException', (error: Error) => {
        writeLine('fatal', ['Uncaught exception, exiting', error]);
        process.exit(1);
    });

    // The image sets NODE_NO_WARNINGS so Node does not also print these as plain text.
    process.on('warning', (warning: Error) => writeLine('warn', ['Node warning', warning]));
}
