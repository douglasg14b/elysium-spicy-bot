import { formatWithOptions } from 'node:util';

/** The levels a line can carry; `fatal` is only the crash handler's. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

type SerializedError = {
    readonly name: string;
    readonly message: string;
    readonly code?: string | number;
    readonly stack?: string;
    readonly cause?: SerializedError | string;
};

type LogRecord = {
    readonly level: LogLevel;
    readonly time: string;
    readonly message: string;
    readonly error?: SerializedError;
};

/**
 * Docker splits a log line longer than 16 KiB into several records. These caps bound a whole
 * line (message, an error and one cause) at about 12,000 characters, under it for anything
 * but text made mostly of multi-byte characters.
 */
const MAX_MESSAGE_LENGTH = 4_000;
const MAX_ERROR_MESSAGE_LENGTH = 1_000;
const MAX_STACK_LENGTH = 3_000;
const MAX_CAUSE_DEPTH = 1;

function truncate(text: string, maxLength: number): string {
    return text.length <= maxLength ? text : `${text.slice(0, maxLength)}… [truncated]`;
}

function errorCode(error: Error): string | number | undefined {
    const code: unknown = (error as { code?: unknown }).code;
    return typeof code === 'string' || typeof code === 'number' ? code : undefined;
}

function serializeError(error: Error, depth: number): SerializedError {
    const cause: unknown = error.cause;
    const code = errorCode(error);
    return {
        name: error.name,
        message: truncate(error.message, MAX_ERROR_MESSAGE_LENGTH),
        ...(code === undefined ? {} : { code }),
        ...(error.stack ? { stack: truncate(error.stack, MAX_STACK_LENGTH) } : {}),
        ...(cause === undefined || depth >= MAX_CAUSE_DEPTH
            ? {}
            : {
                  cause:
                      cause instanceof Error
                          ? serializeError(cause, depth + 1)
                          : truncate(String(cause), MAX_ERROR_MESSAGE_LENGTH),
              }),
    };
}

/**
 * One console call as one JSON line (no trailing newline), in the field names cloudflared
 * uses: `level`, `time`, `message`. The first Error among the arguments is written whole
 * under `error`; in `message` every Error is only its name and message, so a stack is
 * never printed twice.
 */
export function formatLogLine(level: LogLevel, args: readonly unknown[], now: Date): string {
    const firstError = args.find((arg): arg is Error => arg instanceof Error);
    const messageArgs = args.map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : arg));
    const record: LogRecord = {
        level,
        time: now.toISOString(),
        message: truncate(formatWithOptions({ breakLength: Infinity, colors: false }, ...messageArgs), MAX_MESSAGE_LENGTH),
        ...(firstError ? { error: serializeError(firstError, 0) } : {}),
    };
    return JSON.stringify(record);
}
