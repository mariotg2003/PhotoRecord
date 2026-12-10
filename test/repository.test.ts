import { afterEach, describe, expect, it, vi } from "vitest";
import { repository } from "../src/data/repository";
import { defaultAppearance } from "../src/data/appearance";

afterEach(() => vi.unstubAllGlobals());

describe("repositorio local", () => {
  it("lee el formato web usado por la versión anterior", async () => {
    const data = {
      albums: { "2025-03": { id: "2025-03", name: "Marzo 2025", color: "rose", emoji: "📷", description: "", favorite: false, coverId: "a" } },
      memories: [{ id: "a", date: "2025-03-08", location: "Playa", note: "Un recuerdo", photo: "data:image/jpeg;base64,abc" }]
    };
    vi.stubGlobal("localStorage", { getItem: vi.fn(() => JSON.stringify(data)) });
    await expect(repository.load()).resolves.toEqual(data);
    expect(localStorage.getItem).toHaveBeenCalledWith("@photorecord/v1");
  });

  it("rechaza datos dañados sin sobrescribirlos", async () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: vi.fn(() => '{"albums":{},"memories":[{"date":"incorrecta"}]}'), setItem });
    await expect(repository.load()).rejects.toThrow("formato válido");
    expect(setItem).not.toHaveBeenCalled();
  });

  it("conserva la marca retro y rechaza valores inválidos", async () => {
    const data = { albums: {}, memories: [{ id: "a", date: "2025-03-08", location: "Playa", note: "Nota", photo: "foto", isRetro: true }] };
    vi.stubGlobal("localStorage", { getItem: vi.fn(() => JSON.stringify(data)) });
    expect((await repository.load()).memories[0].isRetro).toBe(true);
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ ...data, memories: [{ ...data.memories[0], isRetro: "sí" }] }));
    await expect(repository.load()).rejects.toThrow("formato válido");
  });

  it("propaga errores al guardar", async () => {
    vi.stubGlobal("localStorage", { setItem: vi.fn(() => { throw new Error("cuota"); }) });
    await expect(repository.save({ albums: {}, memories: [] })).rejects.toThrow("cuota");
  });

  it("guarda los textos y rechaza una edición basada en una revisión antigua", async () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value)
    });
    const current = await repository.loadAppearance();
    expect(current).toEqual(defaultAppearance);
    const saved = await repository.saveAppearance(current.revision, { ...current, brand: "Nuevo nombre" });
    expect((await repository.loadAppearance()).brand).toBe("Nuevo nombre");
    await expect(repository.saveAppearance(current.revision, current)).rejects.toThrow("han cambiado");
    expect(saved.revision).toBe(1);
  });
});
