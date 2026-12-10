import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { albumFromRow, albumToRow, createSupabaseRepository } from "../src/data/supabaseRepository";

function fakeClient() {
  const insert = vi.fn(async () => ({ error: null }));
  const upsert = vi.fn(async () => ({ error: null }));
  const upload = vi.fn(async () => ({ error: null }));
  const client = {
    from: (table: string) => table === "memories" ? { insert } : { upsert },
    storage: { from: () => ({ upload, remove: vi.fn() }) }
  } as unknown as SupabaseClient;
  return { client, insert, upsert, upload };
}

describe("repositorio Supabase", () => {
  it("convierte álbumes sin perder la portada", () => {
    const album = { id: "2025-03", name: "Marzo 2025", color: "rose" as const, emoji: "📷", description: "", favorite: true, coverId: "" };
    expect(albumFromRow(albumToRow(album))).toEqual(album);
  });

  it("sube las fotos nuevas a Storage y guarda solo la ruta", async () => {
    const { client, insert, upload } = fakeClient();
    const repo = createSupabaseRepository(client);
    const memory = { id: "11111111-1111-4111-8111-111111111111", date: "2025-03-08", location: "Playa", note: "Hola", photo: "data:image/webp;base64,AAAA" };
    await repo.save({ albums: {}, memories: [memory] });
    expect(upload).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${memory.id}-.*\\.webp$`)), expect.anything(), expect.objectContaining({ contentType: "image/webp" }));
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ photo_path: expect.stringMatching(new RegExp(`^${memory.id}-.*\\.webp$`)), photo_url: null }));
    await repo.save({ albums: {}, memories: [memory] });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("guarda y recupera la marca de cámara retro", async () => {
    const { client, insert } = fakeClient();
    const memory = { id: "11111111-1111-4111-8111-111111111111", date: "2025-03-08", location: "Playa", note: "Hola", photo: "https://example.invalid/foto", isRetro: true };
    await createSupabaseRepository(client).save({ albums: {}, memories: [memory] });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ is_retro: true, photo_url: memory.photo }));
    const row = { id: memory.id, date: memory.date, location: memory.location, note: memory.note, photo_path: null, photo_url: memory.photo, collage: null, is_retro: true };
    const readClient = { from: (table: string) => table === "albums"
      ? { select: () => Promise.resolve({ data: [], error: null }) }
      : { select: () => ({ order: () => Promise.resolve({ data: [row], error: null }) }) }
    } as unknown as SupabaseClient;
    expect((await createSupabaseRepository(readClient).load()).memories[0]).toEqual(expect.objectContaining({ isRetro: true, photo: memory.photo }));
  });

  it("deja pendiente la limpieza si Storage falla y permite reintentarlo", async () => {
    const list = vi.fn()
      .mockResolvedValueOnce({ data: [{ path: "foto.webp" }], error: null })
      .mockResolvedValueOnce({ data: [{ path: "foto.webp" }], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    const remove = vi.fn()
      .mockResolvedValueOnce({ error: { message: "sin conexión" } })
      .mockResolvedValueOnce({ error: null });
    const confirm = vi.fn().mockResolvedValue({ data: [{ path: "foto.webp" }], error: null });
    const client = {
      from: () => ({
        select: () => ({ limit: () => ({ returns: list }) }),
        delete: () => ({ in: () => ({ select: confirm }) })
      }),
      storage: { from: () => ({ remove }) }
    } as unknown as SupabaseClient;
    const repo = createSupabaseRepository(client);
    await expect(repo.cleanupDeletedPhotos()).rejects.toThrow("sin conexión");
    expect(confirm).not.toHaveBeenCalled();
    await expect(repo.cleanupDeletedPhotos()).resolves.toBeUndefined();
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("no vuelve a escribir álbumes sin cambios al guardar otro recuerdo", async () => {
    const row = { id: "2025-03", name: "Marzo", color: "rose" as const, emoji: "📷", description: "", favorite: false, cover_id: null };
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const insert = vi.fn().mockResolvedValue({ error: null });
    const client = {
      from: (table: string) => table === "albums"
        ? { select: () => Promise.resolve({ data: [row], error: null }), upsert }
        : { select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }), insert }
    } as unknown as SupabaseClient;
    const repo = createSupabaseRepository(client);
    const state = await repo.load();
    await repo.save({ ...state, memories: [{ id: "11111111-1111-4111-8111-111111111111", date: "2025-03-08", location: "Playa", note: "Hola" }] });
    expect(upsert).not.toHaveBeenCalled();
    await repo.save({ ...state, albums: { ...state.albums, [row.id]: { ...state.albums[row.id], name: "Editado" } } });
    expect(upsert).toHaveBeenCalledOnce();
  });

  it("procesa todos los lotes pendientes de limpieza", async () => {
    const first = Array.from({ length: 100 }, (_, index) => ({ path: `foto-${index}.webp` }));
    const last = [{ path: "ultima.webp" }];
    const list = vi.fn().mockResolvedValueOnce({ data: first, error: null })
      .mockResolvedValueOnce({ data: last, error: null }).mockResolvedValueOnce({ data: [], error: null });
    const remove = vi.fn().mockResolvedValue({ error: null });
    const client = {
      from: () => ({
        select: () => ({ limit: () => ({ returns: list }) }),
        delete: () => ({ in: (_column: string, paths: string[]) => ({ select: async () => ({ data: paths.map((path) => ({ path })), error: null }) }) })
      }),
      storage: { from: () => ({ remove }) }
    } as unknown as SupabaseClient;
    await createSupabaseRepository(client).cleanupDeletedPhotos();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenLastCalledWith(["ultima.webp"]);
  });
});
