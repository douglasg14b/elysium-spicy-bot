import { describe, expect, it } from 'vitest';

import { formatLogLine } from '../formatLogLine';

const NOW = new Date('2026-12-04T10:00:00.000Z');

function parse(line: string): Record<string, unknown> {
    expect(line).not.toContain('\n');
    return JSON.parse(line) as Record<string, unknown>;
}

describe('formatLogLine', () => {
    it('writes level, time and the formatted message', () => {
        const record = parse(formatLogLine('info', ['[flow-runs] Found %d due run(s)', 3, { guildId: '1' }], NOW));

        expect(record).toEqual({
            level: 'info',
            time: '2026-12-04T10:00:00.000Z',
            message: "[flow-runs] Found 3 due run(s) { guildId: '1' }",
        });
    });

    it('writes an Error whole under `error` and only its name and message in `message`', () => {
        const failure = Object.assign(new Error('Missing Access', { cause: new Error('socket closed') }), {
            code: 50001,
        });

        const record = parse(formatLogLine('error', ['[flows] Could not fetch partial reaction:', failure], NOW));

        expect(record.message).toBe('[flows] Could not fetch partial reaction: Error: Missing Access');
        expect(record.error).toMatchObject({
            name: 'Error',
            message: 'Missing Access',
            code: 50001,
            stack: expect.stringContaining('formatLogLine.test.ts'),
            cause: { name: 'Error', message: 'socket closed' },
        });
    });

    it('keeps a multi-line message on one line', () => {
        expect(parse(formatLogLine('warn', ['first\nsecond'], NOW)).message).toBe('first\nsecond');
    });

    it('keeps a line under the 16 KiB Docker splits it at, however big the message and errors', () => {
        const huge = 'x'.repeat(50_000);
        const failure = Object.assign(new Error(huge, { cause: new Error(huge, { cause: new Error(huge) }) }), {
            stack: huge,
        });

        const line = formatLogLine('error', [huge, failure], NOW);

        expect(Buffer.byteLength(line)).toBeLessThan(16_384);
        expect(parse(line).message).toMatch(/… \[truncated\]$/);
    });
});
