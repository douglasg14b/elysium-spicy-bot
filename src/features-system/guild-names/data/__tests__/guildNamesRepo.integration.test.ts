import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { database } from '../../../data-persistence/database';
import { migrateTestDatabase } from '../../../data-persistence/__tests__/support/migrateTestDatabase';
import { GuildNamesRepo, type SeenChannel } from '../guildNamesRepo';

/**
 * The guild-names repo against real SQL: the production client and plugin stack, on an
 * in-memory SQLite built by the real migrations. What a mock cannot answer: whether the
 * dates come back as Dates, whether the upserts really replace a row's facts and clear a
 * delete, and whether the missing-channel diff marks only what it should.
 */

const GUILD = 'guild-1';
const OTHER_GUILD = 'guild-2';

const repo = new GuildNamesRepo(database);

function channel(overrides: Partial<SeenChannel> = {}): SeenChannel {
    return { channelId: '500000000000000001', name: 'general', type: 0, parentId: null, ...overrides };
}

async function channelRow(channelId: string) {
    return database.selectFrom('channel_names').selectAll().where('channelId', '=', channelId).executeTakeFirst();
}

async function guildRow(guildId: string) {
    return database.selectFrom('guild_names').selectAll().where('guildId', '=', guildId).executeTakeFirst();
}

beforeAll(async () => {
    await migrateTestDatabase();
});

beforeEach(async () => {
    await database.deleteFrom('channel_names').execute();
    await database.deleteFrom('guild_names').execute();
});

describe('GuildNamesRepo guilds', () => {
    it('records a server, takes a rename, and keeps one row', async () => {
        await repo.recordGuild(GUILD, 'Old Name');
        const first = await guildRow(GUILD);
        await repo.recordGuild(GUILD, 'New Name');

        const rows = await database.selectFrom('guild_names').selectAll().execute();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ guildId: GUILD, name: 'New Name', leftAt: null });
        expect(rows[0]?.firstSeenAt).toBeInstanceOf(Date);
        expect(rows[0]?.firstSeenAt).toEqual(first?.firstSeenAt);
    });

    it('marks a server left, keeps its name, and clears it when the bot comes back', async () => {
        await repo.recordGuild(GUILD, 'Home');
        await repo.recordGuildLeft(GUILD, new Date('2026-12-01T00:00:00Z'));

        expect(await guildRow(GUILD)).toMatchObject({ name: 'Home', leftAt: new Date('2026-12-01T00:00:00Z') });

        await repo.recordGuild(GUILD, 'Home');
        expect((await guildRow(GUILD))?.leftAt).toBeNull();
    });

    it('does not invent a row for a server it never recorded', async () => {
        await repo.recordGuildLeft(GUILD, new Date());

        expect(await guildRow(GUILD)).toBeUndefined();
    });
});

describe('GuildNamesRepo channels', () => {
    it('records a channel and takes a rename and a move into a category', async () => {
        await repo.recordChannels(GUILD, [channel()]);
        await repo.recordChannels(GUILD, [channel({ name: 'chat', parentId: '600000000000000001' })]);

        const rows = await database.selectFrom('channel_names').selectAll().execute();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            guildId: GUILD,
            channelId: '500000000000000001',
            name: 'chat',
            type: 0,
            parentId: '600000000000000001',
            deletedAt: null,
        });
        expect(rows[0]?.updatedAt).toBeInstanceOf(Date);
    });

    it('takes one row per channel when a batch names it twice', async () => {
        await repo.recordChannels(GUILD, [channel({ name: 'first' }), channel({ name: 'second' })]);

        expect(await channelRow('500000000000000001')).toMatchObject({ name: 'second' });
    });

    it('marks a delete, keeps the name, and clears it if the channel is recorded again', async () => {
        await repo.recordChannels(GUILD, [channel()]);
        await repo.recordChannelDeleted('500000000000000001', new Date('2026-12-02T00:00:00Z'));

        expect(await channelRow('500000000000000001')).toMatchObject({
            name: 'general',
            deletedAt: new Date('2026-12-02T00:00:00Z'),
        });

        await repo.recordChannels(GUILD, [channel()]);
        expect((await channelRow('500000000000000001'))?.deletedAt).toBeNull();
    });

    it('keeps the first delete date when a delete is heard twice', async () => {
        await repo.recordChannels(GUILD, [channel()]);
        await repo.recordChannelDeleted('500000000000000001', new Date('2026-12-02T00:00:00Z'));
        await repo.recordChannelDeleted('500000000000000001', new Date('2026-12-09T00:00:00Z'));

        expect((await channelRow('500000000000000001'))?.deletedAt).toEqual(new Date('2026-12-02T00:00:00Z'));
    });

    it('marks as deleted only this server’s live channels the sync did not find', async () => {
        await repo.recordChannels(GUILD, [
            channel({ channelId: 'kept' }),
            channel({ channelId: 'gone' }),
            channel({ channelId: 'already-deleted' }),
        ]);
        await repo.recordChannelDeleted('already-deleted', new Date('2026-12-02T00:00:00Z'));
        await repo.recordChannels(OTHER_GUILD, [channel({ channelId: 'elsewhere' })]);

        const marked = await repo.markMissingChannelsDeleted(GUILD, new Set(['kept']), new Date('2026-12-10T00:00:00Z'));

        expect(marked).toBe(1);
        expect((await channelRow('kept'))?.deletedAt).toBeNull();
        expect((await channelRow('gone'))?.deletedAt).toEqual(new Date('2026-12-10T00:00:00Z'));
        expect((await channelRow('already-deleted'))?.deletedAt).toEqual(new Date('2026-12-02T00:00:00Z'));
        expect((await channelRow('elsewhere'))?.deletedAt).toBeNull();
    });
});
