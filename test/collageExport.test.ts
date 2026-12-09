import { afterEach, describe, expect, it, vi } from "vitest";

const { toPng } = vi.hoisted(() => ({ toPng: vi.fn() }));
vi.mock("html-to-image", () => ({ toPng }));
import { renderCollage } from "../src/data/collageExport";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function preview(src: string) {
  const image = { src, decode: vi.fn().mockResolvedValue(undefined) };
  const clone = { style: {}, querySelectorAll: () => [image] };
  const wrapper = { style: {}, appendChild: vi.fn(), remove: vi.fn() };
  const container = { appendChild: vi.fn() };
  vi.stubGlobal("document", { createElement: () => wrapper });
  const element = {
    closest: () => container,
    getBoundingClientRect: () => ({ width: 300, height: 300 }),
    cloneNode: () => clone
  } as unknown as HTMLElement;
  return { element, wrapper };
}

describe("exportación de collages", () => {
  it("genera PNG de alta resolución y retira el elemento temporal", async () => {
    const { element, wrapper } = preview("data:image/png;base64,AA==");
    toPng.mockResolvedValue("data:image/png;base64,AA==");
    await expect(renderCollage(element)).resolves.toBe("data:image/png;base64,AA==");
    expect(toPng).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ pixelRatio: 4 }));
    expect(wrapper.remove).toHaveBeenCalledOnce();
  });

  it("rechaza imágenes inaccesibles sin producir un collage incompleto", async () => {
    const { element, wrapper } = preview("https://example.invalid/photo.png");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await expect(renderCollage(element)).rejects.toThrow("No se pudo cargar una foto");
    expect(toPng).not.toHaveBeenCalled();
    expect(wrapper.remove).toHaveBeenCalledOnce();
  });
});
