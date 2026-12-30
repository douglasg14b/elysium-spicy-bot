import { Kysely } from 'kysely';
import { DB_TYPE } from '../../../environment';

export async function up(db: Kysely<any>): Promise<void> {
    await migration[DB_TYPE].up(db);
}

export async function down(db: Kysely<any>): Promise<void> {
    await migration[DB_TYPE].down(db);
}

/**
 * Creates `guild_names` and `channel_names`: what each server and channel is called, kept
 * after the bot leaves or the channel is deleted, so queries over any table holding a
 * `guild_id` or `channel_id` can join to a name. See `guildNamesSchema.ts` for what a row means.
 *
 * Both are unique on the Discord id — `guild_id`, and `channel_id` (snowflakes are global) —
 * which is what every upsert's `ON CONFLICT` names. `channel_names_guild_idx` is for the
 * startup sync, which reads every channel one server holds.
 *
 * Nothing is backfilled here: the sync at startup fills in every current server and channel.
 * A channel deleted before this ran has no name to recover.
 */
const migration = {
    postgres: {
        up: async (db: Kysely<any>) => {
            await db.schema
                .createTable('guild_names')
                .addColumn('id', 'serial', (col) => col.primaryKey())
                .addColumn('guild_id', 'text', (col) => col.notNull())
                .addColumn('name', 'text', (col) => col.notNull())
                .addColumn('left_at', 'timestamptz')
                .addColumn('first_seen_at', 'timestamptz', (col) => col.notNull())
                .addColumn('updated_at', 'timestamptz', (col) => col.notNull())
                .execute();
            await db.schema.createIndex('guild_names_guild_unique_idx').on('guild_names').column('guild_id').unique().execute();

            await db.schema
                .createTable('channel_names')
                .addColumn('id', 'serial', (col) => col.primaryKey())
                .addColumn('guild_id', 'text', (col) => col.notNull())
                .addColumn('channel_id', 'text', (col) => col.notNull())
                .addColumn('name', 'text', (col) => col.notNull())
                .addColumn('type', 'integer', (col) => col.notNull())
                .addColumn('parent_id', 'text')
                .addColumn('deleted_at', 'timestamptz')
                .addColumn('first_seen_at', 'timestamptz', (col) => col.notNull())
                .addColumn('updated_at', 'timestamptz', (col) => col.notNull())
                .execute();
            await db.schema
                .createIndex('channel_names_channel_unique_idx')
                .on('channel_names')
                .column('channel_id')
                .unique()
                .execute();
            await db.schema.createIndex('channel_names_guild_idx').on('channel_names').column('guild_id').execute();
        },
        down: async (db: Kysely<any>) => {
            await db.schema.dropTable('channel_names').ifExists().execute();
            await db.schema.dropTable('guild_names').ifExists().execute();
        },
    },
    sqlite: {
        up: async (db: Kysely<any>) => {
            await db.schema
                .createTable('guild_names')
                .addColumn('id', 'integer', (col) => col.primaryKey().autoIncrement())
                .addColumn('guild_id', 'text', (col) => col.notNull())
                .addColumn('name', 'text', (col) => col.notNull())
                // ISO-8601 with an explicit `Z`, as the repo writes every time here.
                .addColumn('left_at', 'text')
                .addColumn('first_seen_at', 'text', (col) => col.notNull())
                .addColumn('updated_at', 'text', (col) => col.notNull())
                .execute();
            await db.schema.createIndex('guild_names_guild_unique_idx').on('guild_names').column('guild_id').unique().execute();

            await db.schema
                .createTable('channel_names')
                .addColumn('id', 'integer', (col) => col.primaryKey().autoIncrement())
                .addColumn('guild_id', 'text', (col) => col.notNull())
                .addColumn('channel_id', 'text', (col) => col.notNull())
                .addColumn('name', 'text', (col) => col.notNull())
                .addColumn('type', 'integer', (col) => col.notNull())
                .addColumn('parent_id', 'text')
                .addColumn('deleted_at', 'text')
                .addColumn('first_seen_at', 'text', (col) => col.notNull())
                .addColumn('updated_at', 'text', (col) => col.notNull())
                .execute();
            await db.schema
                .createIndex('channel_names_channel_unique_idx')
                .on('channel_names')
                .column('channel_id')
                .unique()
                .execute();
            await db.schema.createIndex('channel_names_guild_idx').on('channel_names').column('guild_id').execute();
        },
        down: async (db: Kysely<any>) => {
            await db.schema.dropTable('channel_names').ifExists().execute();
            await db.schema.dropTable('guild_names').ifExists().execute();
        },
    },
};
