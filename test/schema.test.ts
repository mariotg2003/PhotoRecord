import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";

const script = (name: string) => readFileSync(new URL(`../supabase/${name}`, import.meta.url), "utf8");
const user = "11111111-1111-4111-8111-111111111111";
const photo = "22222222-2222-4222-8222-222222222222";
const collage = "33333333-3333-4333-8333-333333333333";
let db: PGlite;

async function setup() {
  db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text);
    alter table storage.objects enable row level security;
    insert into auth.users values ('${user}', 'member@example.invalid');
  `);
  await db.exec(script("schema.sql"));
  await db.exec(`insert into public.members (user_id) values ('${user}');`);
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
}

afterEach(async () => { if (db) await db.close(); });

describe("migraciones de Supabase", () => {
  it("puntúa las fotos retro una sola vez sin modificar recuerdos anteriores ni collages", async () => {
    await setup();
    await db.exec(`insert into public.memories (id, date, location, note, photo_path) values ('${photo}', '2025-01-01', 'Sitio', 'Nota', 'foto.webp');`);
    await db.exec("reset role; alter table public.memories drop column is_retro;");
    await db.exec(script("migracion-fotos-retro.sql"));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    const retro = "44444444-4444-4444-8444-444444444444";
    await db.query("insert into public.memories (id,date,location,note,photo_path,is_retro) values ($1,'2025-02-01','Sitio','Nota','retro.webp',true)", [retro]);
    await expect(db.query("insert into public.memories (id,date,location,note,photo_path,is_retro) values ($1,'2025-02-01','Sitio','Nota','retro.webp',true)", [retro])).rejects.toThrow();
    await db.query("insert into public.memories (id,date,location,note,photo_path,collage) values ($1,'2025-02-01','Collage','Nota','collage.png',$2::jsonb)", [collage, JSON.stringify({ photoIds: [photo] })]);
    await expect(db.query("insert into public.memories (id,date,location,note,photo_path,collage,is_retro) values ($1,'2025-02-01','Collage','Nota','collage.png',$2::jsonb,true)", ["55555555-5555-4555-8555-555555555555", JSON.stringify({ photoIds: [photo] })])).rejects.toThrow();
    expect((await db.query<{ total_points: number }>("select total_points from public.shared_points")).rows[0].total_points).toBe(45);
    expect((await db.query<{ amount: number; reason: string }>("select amount, reason from public.point_transactions where source_memory_id = $1", [retro])).rows)
      .toEqual([{ amount: 20, reason: "Recuerdo con cámara retro" }]);
    expect((await db.query<{ is_retro: boolean }>("select is_retro from public.memories where id = $1", [photo])).rows[0].is_retro).toBe(false);
    await db.exec("reset role");
    await db.exec(script("migracion-fotos-retro.sql"));
    await db.exec(script("migracion-puntos.sql"));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    expect((await db.query<{ total_points: number }>("select total_points from public.shared_points")).rows[0].total_points).toBe(45);
    await db.query("insert into public.memories (id,date,location,note,photo_url,is_retro) values ($1,'2025-03-01','Sitio','Nota','https://example.invalid/foto',true)", ["66666666-6666-4666-8666-666666666666"]);
    expect((await db.query<{ total_points: number }>("select total_points from public.shared_points")).rows[0].total_points).toBe(65);
  }, 30000);

  it("otorga puntos una sola vez por inserción y bloquea canjes inactivos", async () => {
    await setup();
    await db.exec("reset role");
    await db.exec(script("migracion-puntos.sql"));
    await db.exec(script("migracion-recompensas.sql"));
    await db.exec(script("migracion-borrado.sql"));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    await db.exec(`insert into public.memories (id, date, location, note, photo_path) values ('${photo}', '2025-01-01', 'Sitio', 'Nota', 'foto.webp');`);
    await expect(db.exec(`insert into public.memories (id, date, location, note, photo_path) values ('${photo}', '2025-01-01', 'Sitio', 'Nota', 'foto.webp');`)).rejects.toThrow();
    const balance = await db.query<{ total_points: number }>("select total_points from public.shared_points");
    expect(balance.rows[0].total_points).toBe(10);
    const transactions = await db.query<{ amount: number }>(`select amount from public.point_transactions where source_memory_id = '${photo}'`);
    expect(transactions.rows).toEqual([{ amount: 10 }]);
    await db.query("insert into public.memories (id,date,location,note,photo_path,collage) values ($1,'2025-02-01','Collage','Nota','collage.png',$2::jsonb)", [collage, JSON.stringify({ photoIds: [photo] })]);
    const updatedBalance = await db.query<{ total_points: number }>("select total_points from public.shared_points");
    expect(updatedBalance.rows[0].total_points).toBe(25);
    await expect(db.query("insert into public.memories (id,date,location,note,collage) values ($1,'2025-02-01','Collage','Nota',$2::jsonb)", ["44444444-4444-4444-8444-444444444444", JSON.stringify({ photoIds: [photo] })])).rejects.toThrow("copia de imagen");
    const reward = await db.query<{ id: string }>("select id from public.rewards limit 1");
    await db.query("update public.rewards set active = false where id = $1", [reward.rows[0].id]);
    await expect(db.query("select public.redeem_reward($1)", [reward.rows[0].id])).rejects.toThrow("ya no está disponible");
    await db.exec("reset role");
    for (const migration of ["migracion-puntos.sql", "migracion-recompensas.sql", "migracion-textos.sql", "migracion-borrado.sql"]) await db.exec(script(migration));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    expect((await db.query<{ total_points: number }>("select total_points from public.shared_points")).rows[0].total_points).toBe(25);
    await expect(db.query("select public.redeem_reward($1)", [reward.rows[0].id])).rejects.toThrow("ya no está disponible");
  }, 30000);

  it("impide borrar fotos usadas por collages antiguos hasta guardar una copia", async () => {
    await setup();
    await db.exec(`insert into public.albums (id, name, color) values ('2025-01', 'Enero', 'rose');`);
    await db.exec(`insert into public.memories (id, date, location, note, photo_path) values ('${photo}', '2025-01-01', 'Sitio', 'Nota', 'foto.webp');`);
    await db.query("insert into public.memories (id,date,location,note,collage) values ($1,'2025-02-01','Collage','Nota',$2::jsonb)", [collage, JSON.stringify({ photoIds: [photo] })]);
    await db.exec("reset role");
    await db.exec(script("migracion-borrado.sql"));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    await expect(db.query("select public.delete_memories(array[$1]::uuid[], $2)", [photo, "2025-01"])).rejects.toThrow("collages sin copia");
    await db.query("update public.memories set photo_path = 'collage.png' where id = $1", [collage]);
    await db.query("select public.delete_memories(array[$1]::uuid[], $2)", [photo, "2025-01"]);
    const remaining = await db.query<{ id: string; photo_path: string }>("select id, photo_path from public.memories");
    expect(remaining.rows).toEqual([{ id: collage, photo_path: "collage.png" }]);
    const cleanup = await db.query<{ path: string }>("select path from public.photo_cleanup");
    expect(cleanup.rows).toEqual([{ path: "foto.webp" }]);
    await expect(db.query("delete from public.memories where id = $1", [collage])).rejects.toThrow();
    await db.exec("select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', false)");
    expect((await db.query("select id from public.memories")).rows).toHaveLength(0);
    await expect(db.query("select public.delete_memories(array[$1]::uuid[], null)", [collage])).rejects.toThrow("No autorizado");
  }, 30000);

  it("mantiene los textos al repetir la migración y detecta revisiones antiguas", async () => {
    await setup();
    await db.exec("reset role");
    await db.exec(script("migracion-textos.sql"));
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
    const changed = await db.query<{ revision: number }>("update public.appearance set brand = 'Personalizado' where id = true and revision = 0 returning revision");
    expect(Number(changed.rows[0].revision)).toBe(1);
    const stale = await db.query("update public.appearance set brand = 'Antiguo' where id = true and revision = 0 returning brand");
    expect(stale.rows).toHaveLength(0);
    await db.exec("reset role");
    await db.exec(script("migracion-textos.sql"));
    const value = await db.query<{ brand: string }>("select brand from public.appearance");
    expect(value.rows[0].brand).toBe("Personalizado");
  }, 30000);
});
