import type { ColumnType, Generated, Selectable } from 'kysely';

/**
 * What a server is called: one row per server, kept after the bot leaves it, so a query over
 * `activity_events` (or any table holding a `guild_id`) can be joined to a name.
 *
 * `leftAt` is set when the bot heard it was removed from the server and cleared if it comes
 * back; null means the bot is in it. Dates only — no boolean or JSON columns, so the table
 * is absent from both sqlite-only plugins in `database.ts`.
 */
export interface GuildNamesTable {
    id: Generated<number>;
    guildId: string;
    name: string;
    leftAt: ColumnType<Date | null, string | null, string | null>;
    firstSeenAt: ColumnType<Date, string, string>;
    /** The last time the name or presence was written. */
    updatedAt: ColumnType<Date, string, string>;
}

export type GuildNameRow = Selectable<GuildNamesTable>;

/**
 * What a channel is called: one row per channel, kept after it is deleted, so old activity
 * still joins to the name it was posted under.
 *
 * Categories, text, voice, announcement, forum and stage channels are recorded; **threads
 * are not** — they are many and short-lived, and `activity_events.parent_channel_id` already
 * names the channel a thread sits under. `type` is Discord's `ChannelType` number.
 *
 * `deletedAt` is set from a delete the bot heard, or — for one it did not hear — the
 * startup sync that found the channel gone, so it is "known gone by then", not "gone at".
 * Only the name as last seen is kept, not its history.
 */
export interface ChannelNamesTable {
    id: Generated<number>;
    guildId: string;
    channelId: string;
    name: string;
    type: number;
    /** The category the channel sits in; null at the top level, and for a category. */
    parentId: string | null;
    deletedAt: ColumnType<Date | null, string | null, string | null>;
    firstSeenAt: ColumnType<Date, string, string>;
    updatedAt: ColumnType<Date, string, string>;
}

export type ChannelNameRow = Selectable<ChannelNamesTable>;
