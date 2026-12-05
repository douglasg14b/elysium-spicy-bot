import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * The processes the container runs (`src/scripts/dockerEntrypoint.sh`). ESM evaluates imports
 * in order, so anything imported before the installer prints plain text if it logs or throws.
 */
const ENTRY_POINTS = {
    'src/bot.ts': ['../../../bot.ts', './features-system/logging/installStructuredLogging'],
    'src/features-system/data-persistence/migrate.ts': [
        '../../data-persistence/migrate.ts',
        '../logging/installStructuredLogging',
    ],
} as const;

function firstImport(source: string): string | undefined {
    return /^import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/m.exec(source)?.[1];
}

describe('container entry points', () => {
    it.each(Object.entries(ENTRY_POINTS))('%s imports the structured logging installer first', (_name, paths) => {
        const [relativeFile, installer] = paths;
        const source = readFileSync(fileURLToPath(new URL(relativeFile, import.meta.url)), 'utf8');

        expect(firstImport(source)).toBe(installer);
    });
});
