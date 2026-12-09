import { toPng } from "html-to-image";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { CollageImage } from "../components/MemoryImage";
import type { Collage, Memory } from "../types";

async function inlineImage(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No se pudo cargar una foto (${response.status}).`);
  const blob = await response.blob();
  if (!blob.type.startsWith("image/")) throw new Error("Una foto no tiene un formato de imagen válido.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("No se pudo leer una foto."));
    reader.onerror = () => reject(new Error("No se pudo leer una foto."));
    reader.readAsDataURL(blob);
  });
}

export async function renderCollage(element: HTMLElement): Promise<string> {
  const container = element.closest(".photorecord");
  if (!container) throw new Error("No se encontró el collage.");
  const { width, height } = element.getBoundingClientRect();
  if (!width || !height) throw new Error("El collage no está visible.");
  const clone = element.cloneNode(true) as HTMLElement;
  clone.style.width = `${width}px`;
  clone.style.height = `${height}px`;
  const wrapper = document.createElement("div");
  wrapper.style.position = "fixed";
  wrapper.style.left = "-10000px";
  wrapper.style.top = "0";
  wrapper.appendChild(clone);
  container.appendChild(wrapper);
  try {
    for (const image of clone.querySelectorAll("img")) {
      try {
        image.src = await inlineImage(image.src);
        await image.decode();
      } catch {
        throw new Error("No se pudo cargar una foto del collage. Comprueba la conexión y los permisos de la imagen.");
      }
    }
    const png = await toPng(clone, { pixelRatio: Math.max(1, 1200 / width), skipFonts: true });
    if (!png.startsWith("data:image/png")) throw new Error("No se pudo generar la imagen PNG.");
    return png;
  } finally {
    wrapper.remove();
  }
}

export async function renderSavedCollage(collage: Collage, memories: Memory[]): Promise<string> {
  if (collage.photoIds.some((id) => !memories.some((memory) => memory.id === id && memory.photo))) {
    throw new Error("Falta alguna de las fotos originales del collage.");
  }
  const container = document.createElement("div");
  container.className = "photorecord";
  container.style.position = "fixed";
  container.style.left = "-10000px";
  container.style.top = "0";
  container.style.width = "400px";
  const preview = document.createElement("div");
  preview.className = "pr-collage-preview";
  container.appendChild(preview);
  document.body.appendChild(container);
  const root = createRoot(preview);
  try {
    flushSync(() => root.render(createElement(CollageImage, { collage, memories })));
    return await renderCollage(preview);
  } finally {
    root.unmount();
    container.remove();
  }
}

export function downloadCollage(png: string, date: string): void {
  const link = document.createElement("a");
  link.href = png;
  link.download = `photorecord-collage-${date}.png`;
  document.body.appendChild(link);
  try { link.click(); }
  finally { link.remove(); }
}
