import type { Collage, PhotoRecordState } from "../types";
import { removeMemories, validDate } from "./domain";
import { defaultAppearance, isAppearance, type Appearance } from "./appearance";

const KEY = "@photorecord/v1";
const APPEARANCE_KEY = "@photorecord/appearance/v1";

export interface PhotoRecordRepository {
  load(): Promise<PhotoRecordState>;
  save(data: PhotoRecordState): Promise<void>;
  loadAppearance(): Promise<Appearance>;
  saveAppearance(expected: number, data: Appearance): Promise<Appearance>;
  saveCollageSnapshot(id: string, expected: Collage, png: string): Promise<void>;
  deleteMemories(ids: string[], albumId: string | null): Promise<void>;
  cleanupDeletedPhotos(): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isState(value: unknown): value is PhotoRecordState {
  if (!isRecord(value) || !isRecord(value.albums) || !Array.isArray(value.memories)) return false;
  return Object.values(value.albums).every((album) => isRecord(album) &&
    typeof album.id === "string" && typeof album.name === "string" && typeof album.color === "string" &&
    ["rose", "sky", "amber", "violet", "emerald", "slate"].includes(album.color) &&
    typeof album.emoji === "string" && typeof album.description === "string" &&
    typeof album.favorite === "boolean" && typeof album.coverId === "string") &&
    value.memories.every((memory: unknown) => isRecord(memory) && typeof memory.id === "string" &&
      typeof memory.date === "string" && validDate(memory.date) && typeof memory.location === "string" &&
      typeof memory.note === "string" && (typeof memory.photo === "string" || isCollage(memory.collage)) &&
      (memory.collage === undefined || isCollage(memory.collage)) &&
      (memory.isRetro === undefined || typeof memory.isRetro === "boolean") &&
      (!memory.isRetro || (typeof memory.photo === "string" && memory.collage === undefined)));
}

function isCollage(value: unknown): value is Collage {
  return isRecord(value) && Array.isArray(value.photoIds) && value.photoIds.every((id: unknown) => typeof id === "string") &&
    typeof value.layout === "string" && ["grid", "vertical", "horizontal", "magazine", "polaroid", "scrapbook"].includes(value.layout) &&
    typeof value.text === "string" && typeof value.font === "string" && ["handwriting", "sans", "serif"].includes(value.font) &&
    typeof value.align === "string" && ["left", "center", "right"].includes(value.align) && typeof value.textColor === "string" && typeof value.fontSize === "number" &&
    typeof value.background === "string" && typeof value.pattern === "string" && ["none", "hearts", "stars", "dots"].includes(value.pattern) && typeof value.gap === "number" &&
    typeof value.radius === "number" && typeof value.frame === "string";
}

export const repository: PhotoRecordRepository = {
  async load() {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return { albums: {}, memories: [] };
    const data: unknown = JSON.parse(raw);
    if (!isState(data)) throw new Error("Los datos guardados no tienen un formato válido.");
    return data;
  },
  async save(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  },
  async loadAppearance() {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (raw === null) return { ...defaultAppearance };
    const value: unknown = JSON.parse(raw);
    if (!isAppearance(value)) throw new Error("Los textos guardados no tienen un formato válido.");
    return value;
  },
  async saveAppearance(expected, data) {
    const current = await this.loadAppearance();
    if (current.revision !== expected) throw new Error("Los textos han cambiado. Recarga antes de guardar.");
    const next = { ...data, revision: expected + 1 };
    if (!isAppearance(next)) throw new Error("Los textos no son válidos.");
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
    return next;
  },
  async saveCollageSnapshot(id, expected, png) {
    if (!png.startsWith("data:image/png;base64,")) throw new Error("La copia del collage no es PNG.");
    const state = await this.load();
    const memory = state.memories.find((item) => item.id === id);
    if (!memory || memory.photo || JSON.stringify(memory.collage) !== JSON.stringify(expected)) {
      throw new Error("El collage ha cambiado. Recarga antes de borrar.");
    }
    await this.save({ ...state, memories: state.memories.map((item) => item.id === id ? { ...item, photo: png } : item) });
  },
  async deleteMemories(ids, albumId) {
    await this.save(removeMemories(await this.load(), ids, albumId));
  },
  async cleanupDeletedPhotos() {
    // Los archivos locales están contenidos en los datos del navegador.
  }
};
