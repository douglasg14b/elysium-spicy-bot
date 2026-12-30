import { database, type DatabaseClient } from '../../data-persistence/database';

/** A channel as Discord describes it now. */
export interface SeenChannel {
    readonly channelId: string;
    readonly name: string;
    /** Discord's `ChannelType` number. */
    readonly type: number;
    /** The category it sits in; null at the top level and for a category. */
    readonly parentId: string | null;
}

/** Rows per statement — seven values a row keeps a batch well inside both dialects' bound-value limits. */
const WRITE_BATCH_SIZE = 100;

function batchesOf<Item>(items: readonly Item[]): Item[][] {
    const batches: Item[][] = [];
    for (let offset = 0; offset < items.length; offset += WRITE_BATCH_SIZE) {
        batches.push(items.slice(offset, offset + WRITE_BATCH_SIZE));
    }
    return batches;
}

/**
 * Persistence for what each server and channel is called. SQL lives here and nowhere else.
 *
 * Every write is a single-statement upsert that replaces the row's facts from Discord, so
 * unlike member names nothing is read, merged and written back: no per-guild queue is needed.
 */
export class GuildNamesRepo {
    constructor(private readonly db: DatabaseClient = database) {}

    /** The bot is in this server, called this now: recorded, any `leftAt` cleared. */
    async recordGuild(guildId: string, name: string): Promise<void> {
        const now = new Date().toISOString();
        await this.db
            .insertInto('guild_names')
            .values({ guildId, name, leftAt: null, firstSeenAt: now, updatedAt: now })
            .onConflict((conflict) =>
                conflict.column('guildId').doUpdateSet({ name, leftAt: null, updatedAt: now })
            )
            .execute();
    }

    /** The bot was removed from this server: its name stays, `leftAt` set. A server never recorded is left alone. */
    async recordGuildLeft(guildId: string, leftAt: Date): Promise<void> {
        const at = leftAt.toISOString();
        await this.db
            .updateTable('guild_names')
            .set({ leftAt: at, updatedAt: at })
            .where('guildId', '=', guildId)
            .execute();
    }

    /** Record channels as existing in the server now: name, kind and category taken, any `deletedAt` cleared. */
    async recordChannels(guildId: string, channels: readonly SeenChannel[]): Promise<void> {
        // A multi-row upsert naming one row twice fails on Postgres where sqlite keeps the last.
        const lastPerChannel = [...new Map(channels.map((channel) => [channel.channelId, channel])).values()];
        const now = new Date().toISOString();
        for (const batch of batchesOf(lastPerChannel)) {
            await this.db
                .insertInto('channel_names')
                .values(
                    batch.map((channel) => ({
                        guildId,
                        channelId: channel.channelId,
                        name: channel.name,
                        type: channel.type,
                        parentId: channel.parentId,
                        deletedAt: null,
                        firstSeenAt: now,
                        updatedAt: now,
                    }))
                )
                .onConflict((conflict) =>
                    conflict.column('channelId').doUpdateSet((eb) => ({
                        guildId: eb.ref('excluded.guildId'),
                        name: eb.ref('excluded.name'),
                        type: eb.ref('excluded.type'),
                        parentId: eb.ref('excluded.parentId'),
                        deletedAt: eb.ref('excluded.deletedAt'),
                        updatedAt: eb.ref('excluded.updatedAt'),
                    }))
                )
                .execute();
        }
    }

    /** A delete the bot heard: the channel keeps its name, `deletedAt` set. A channel never recorded is left alone. */
    async recordChannelDeleted(channelId: string, deletedAt: Date): Promise<void> {
        const at = deletedAt.toISOString();
        await this.db
            .updateTable('channel_names')
            .set({ deletedAt: at, updatedAt: at })
            .where('channelId', '=', channelId)
            .where('deletedAt', 'is', null)
            .execute();
    }

    /**
     * After a startup sync: every channel recorded as live in the server that the sync did not
     * find is marked deleted at `deletedAt`. Diffed in JS rather than with `NOT IN (…)`, which
     * on a large server would pass sqlite's limit on bound values. Returns how many it marked.
     */
    async markMissingChannelsDeleted(guildId: string, foundIds: ReadonlySet<string>, deletedAt: Date): Promise<number> {
        const live = await this.db
            .selectFrom('channel_names')
            .select('channelId')
            .where('guildId', '=', guildId)
            .where('deletedAt', 'is', null)
            .execute();
        const missing = live.map((row) => row.channelId).filter((channelId) => !foundIds.has(channelId));

        const at = deletedAt.toISOString();
        for (const batch of batchesOf(missing)) {
            await this.db
                .updateTable('channel_names')
                .set({ deletedAt: at, updatedAt: at })
                .where('channelId', 'in', batch)
                .execute();
        }
        return missing.length;
    }
}

export const guildNamesRepo = new GuildNamesRepo();
