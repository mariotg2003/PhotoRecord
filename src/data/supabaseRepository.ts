import type { SupabaseClient } from "@supabase/supabase-js";
import type { Album, Collage, Memory, PhotoRecordState } from "../types";
import type { PhotoRecordRepository } from "./repository";
import { isAppearance, type Appearance } from "./appearance";
import { makeId } from "./domain";

const BUCKET = "photos";
const URL_TTL_SECONDS = 60 * 60 * 24;

export interface AlbumRow { id: string; name: string; color: Album["color"]; emoji: string; description: string; favorite: boolean; cover_id: string | null }
export interface MemoryRow { id: string; date: string; location: string; note: string; photo_path: string | null; photo_url: string | null; collage: Collage | null; is_retro: boolean }

export const albumFromRow = (row: AlbumRow): Album => ({
  id: row.id, name: row.name, color: row.color, emoji: row.emoji, description: row.description,
  favorite: row.favorite, coverId: row.cover_id ?? ""
});
export const albumToRow = (album: Album): AlbumRow => ({
  id: album.id, name: album.name, color: album.color, emoji: album.emoji, description: album.description,
  favorite: album.favorite, cover_id: album.coverId || null
});

function fail(action: string, error: { message: string } | null) {
  if (error) throw new Error(`${action}: ${error.message}`);
}

export function createSupabaseRepository(client: SupabaseClient): PhotoRecordRepository {
  const known = new Set<string>();
  const pathByUrl = new Map<string, string>();
  const knownAlbums = new Map<string, string>();

  async function upload(id: string, dataUrl: string, unique = false): Promise<string> {
    const blob = await (await fetch(dataUrl)).blob();
    const extension = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
    const path = `${id}${unique ? `-${makeId()}` : ""}.${extension}`;
    const { error } = await client.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
    if (error) throw new Error(`No se pudo confirmar la subida de la foto: ${error.message}. Puede haber quedado un archivo temporal en Storage.`);
    return path;
  }

  return {
    async saveCollageSnapshot(id, expected, png) {
      if (!png.startsWith("data:image/png;base64,")) throw new Error("La copia del collage no es PNG.");
      const path = await upload(id, png, true);
      const { data, error } = await client.from("memories").update({ photo_path: path })
        .eq("id", id).is("photo_path", null).is("photo_url", null).eq("collage", JSON.stringify(expected))
        .select("id").maybeSingle();
      if (error) {
        throw new Error(`No se pudo confirmar la copia del collage; puede quedar un archivo temporal en Storage: ${error.message}`);
      }
      if (!data) {
        const { error: cleanupError } = await client.storage.from(BUCKET).remove([path]);
        if (cleanupError) throw new Error(`El collage cambió y no se pudo retirar la copia temporal: ${cleanupError.message}`);
        throw new Error("El collage ha cambiado. Recarga antes de borrar.");
      }
    },
    async deleteMemories(ids, albumId) {
      const { error } = await client.rpc("delete_memories", { p_ids: ids, p_album_id: albumId });
      fail("No se pudieron eliminar los recuerdos", error);
    },
    async cleanupDeletedPhotos() {
      for (;;) {
        const { data, error } = await client.from("photo_cleanup").select("path").limit(100).returns<{ path: string }[]>();
        fail("No se pudo consultar la limpieza de fotos", error);
        if (!data || data.some((row) => typeof row.path !== "string" || !row.path)) throw new Error("La lista de archivos pendientes no es válida.");
        if (!data.length) return;
        const paths = data.map((row) => row.path);
        fail("No se pudieron eliminar los archivos", (await client.storage.from(BUCKET).remove(paths)).error);
        const removed = await client.from("photo_cleanup").delete().in("path", paths).select("path");
        fail("No se pudo confirmar la limpieza de archivos", removed.error);
        if (!removed.data || removed.data.length !== paths.length) throw new Error("La lista de archivos pendientes cambió. Vuelve a intentar la limpieza.");
      }
    },
    async loadAppearance() {
      const { data, error } = await client.from("appearance").select("revision,brand,header_subtitle,eyebrow,heading,heading_highlight,intro").eq("id", true).single();
      fail("No se pudieron cargar los textos", error);
      if (!data) throw new Error("No existe la configuración de textos. Comprueba la migración.");
      const value: unknown = {
        revision: data.revision, brand: data.brand, headerSubtitle: data.header_subtitle,
        eyebrow: data.eyebrow, heading: data.heading, headingHighlight: data.heading_highlight, intro: data.intro
      };
      if (!isAppearance(value)) throw new Error("Los textos guardados no tienen un formato válido.");
      return value;
    },
    async saveAppearance(expected: number, value: Appearance) {
      if (!isAppearance(value)) throw new Error("Los textos no son válidos.");
      const { data, error } = await client.from("appearance").update({
        brand: value.brand.trim(), header_subtitle: value.headerSubtitle.trim(), eyebrow: value.eyebrow.trim(),
        heading: value.heading.trim(), heading_highlight: value.headingHighlight.trim(), intro: value.intro.trim()
      }).eq("id", true).eq("revision", expected)
        .select("revision,brand,header_subtitle,eyebrow,heading,heading_highlight,intro").maybeSingle();
      fail("No se pudieron guardar los textos", error);
      if (!data) throw new Error("Los textos han cambiado. Recarga antes de guardar.");
      const next: unknown = {
        revision: data.revision, brand: data.brand, headerSubtitle: data.header_subtitle,
        eyebrow: data.eyebrow, heading: data.heading, headingHighlight: data.heading_highlight, intro: data.intro
      };
      if (!isAppearance(next)) throw new Error("Los textos devueltos no son válidos. Recarga la aplicación.");
      return next;
    },
    async load() {
      const [albumsResult, memoriesResult] = await Promise.all([
        client.from("albums").select("*"),
        client.from("memories").select("*").order("date", { ascending: false })
      ]);
      fail("No se pudieron leer los álbumes", albumsResult.error);
      fail("No se pudieron leer los recuerdos", memoriesResult.error);
      const rows = (memoriesResult.data ?? []) as MemoryRow[];
      if (rows.some((row) => typeof row.is_retro !== "boolean")) throw new Error("Falta la migración de fotos retro o los datos no son válidos.");
      const paths = rows.flatMap((row) => row.photo_path ? [row.photo_path] : []);
      const urls = new Map<string, string>();
      if (paths.length) {
        const { data, error } = await client.storage.from(BUCKET).createSignedUrls(paths, URL_TTL_SECONDS);
        fail("No se pudieron preparar las fotos", error);
        for (const item of data ?? []) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
        if (paths.some((path) => !urls.has(path))) throw new Error("No se pudieron preparar todas las fotos. Comprueba los archivos en Storage.");
      }
      known.clear(); pathByUrl.clear();
      const memories: Memory[] = rows.map((row) => {
        known.add(row.id);
        let photo: string | undefined;
        if (row.photo_path) {
          photo = urls.get(row.photo_path);
          if (photo) pathByUrl.set(photo, row.photo_path);
        } else if (row.photo_url) photo = row.photo_url;
        return { id: row.id, date: row.date, location: row.location, note: row.note, photo, collage: row.collage ?? undefined, isRetro: row.is_retro };
      });
      const albums: Record<string, Album> = {};
      knownAlbums.clear();
      for (const row of (albumsResult.data ?? []) as AlbumRow[]) {
        albums[row.id] = albumFromRow(row);
        knownAlbums.set(row.id, JSON.stringify(albumToRow(albums[row.id])));
      }
      return { albums, memories };
    },

    async save(state: PhotoRecordState) {
      const albums = Object.values(state.albums).map(albumToRow)
        .filter((album) => knownAlbums.get(album.id) !== JSON.stringify(album));
      if (albums.length) {
        fail("No se pudieron guardar los álbumes", (await client.from("albums").upsert(albums)).error);
        for (const album of albums) knownAlbums.set(album.id, JSON.stringify(album));
      }
      for (const memory of state.memories.filter((item) => !known.has(item.id))) {
        let photoPath: string | null = null;
        let photoUrl: string | null = null;
        if (memory.photo?.startsWith("data:")) photoPath = await upload(memory.id, memory.photo, true);
        else if (memory.photo) photoUrl = memory.photo;
        const { error } = await client.from("memories").insert({
          id: memory.id, date: memory.date, location: memory.location, note: memory.note,
          photo_path: photoPath, photo_url: photoUrl, collage: memory.collage ?? null, is_retro: memory.isRetro ?? false
        });
        if (error) {
          throw new Error(`No se pudo confirmar el guardado del recuerdo: ${error.message}.${photoPath ? " La foto puede seguir en Storage; comprueba el estado antes de reintentar." : ""}`);
        }
        known.add(memory.id);
      }
    }
  };
}
