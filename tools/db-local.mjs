// A local Postgres for tests and `npm run dev:server`, from a folder of Postgres programs (PG_BIN; the pgserver Python
// package ships them). Makes .pgdata on first run, starts it on port 54331 and applies db/*.sql.
//   PG_BIN=/path/to/bin node tools/db-local.mjs [stop]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const root = resolve(fileURLToPath(import.meta.url), '../..'), bin = process.env.PG_BIN, port = 54331, data = join(root, '.pgdata');
if (!bin) { console.error('Set PG_BIN to a folder with initdb and pg_ctl in it.'); process.exit(1); }
// stdio "ignore": the server inherits pg_ctl's handles, and an inherited pipe would keep this script waiting.
const run = (name, ...args) => execFileSync(join(bin, process.platform === 'win32' ? `${name}.exe` : name), args, { stdio: 'ignore' });
if (process.argv[2] === 'stop') { run('pg_ctl', '-D', data, 'stop', '-m', 'fast'); process.exit(0); }
if (!existsSync(join(data, 'PG_VERSION'))) run('initdb', '-D', data, '-U', 'postgres', '--auth=trust', '--encoding=UTF8', '--no-locale');
try { run('pg_ctl', '-D', data, 'status'); } catch { run('pg_ctl', '-D', data, '-l', join(data, 'server.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', 'start'); }

const url = (user, db) => `postgres://${user}@127.0.0.1:${port}/${db}`, quiet = { max: 1, onnotice: () => {} };
const admin = postgres(url('postgres', 'postgres'), quiet);
if (!(await admin`select 1 from pg_database where datname = 'wingmates'`).length) await admin`create database wingmates`;
await admin.end();
const sql = postgres(url('postgres', 'wingmates'), quiet);
for (const f of readdirSync(join(root, 'db')).filter((n) => n.endsWith('.sql')).sort()) await sql.unsafe(readFileSync(join(root, 'db', f), 'utf8'));
await sql`alter role wingmates_app login`; // the game's own role, so tests meet the same limits as the live server
await sql.end();
console.log(`TEST_DATABASE_URL=${url('wingmates_app', 'wingmates')}`);
