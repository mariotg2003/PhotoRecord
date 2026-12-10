import { useEffect, useMemo, useRef, useState } from "react";
import AddMemory from "./components/AddMemory";
import AppearanceModal from "./components/AppearanceModal";
import CollageEditor from "./components/CollageEditor";
import MemoryImage from "./components/MemoryImage";
import Modal from "./components/Modal";
import OrganizeAlbum from "./components/OrganizeAlbum";
import PointsBadgeHeader from "./components/PointsBadgeHeader";
import RewardsModal from "./components/RewardsModal";
import { POINTS, type PointsService } from "./data/pointsService";
import { downloadCollage, renderCollage, renderSavedCollage } from "./data/collageExport";
import { defaultAppearance, type Appearance } from "./data/appearance";
import { addMemory, monthName, orderedAlbums } from "./data/domain";
import { repository, type PhotoRecordRepository } from "./data/repository";
import brandImage from "./assets/photorecord.jpeg";
import type { Album, AlbumWithMemories, Memory, PhotoRecordState } from "./types";

const emptyState: PhotoRecordState = { albums: {}, memories: [] };

export default function App({ storage = repository, points, onSignOut }: { storage?: PhotoRecordRepository; points?: PointsService; onSignOut?: () => void }) {
  const [balance, setBalance] = useState<number | null>(null);
  const [pointsNotice, setPointsNotice] = useState<{ message: string; error: boolean } | null>(null);
  const [data, setData] = useState<PhotoRecordState>(emptyState);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [appearance, setAppearance] = useState<Appearance | null>(null);
  const [appearanceError, setAppearanceError] = useState("");
  const [editingAppearance, setEditingAppearance] = useState(false);
  const [cleanupError, setCleanupError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [screen, setScreen] = useState<"home" | "albums">("home");
  const [modal, setModal] = useState<"add" | "collage" | "rewards" | null>(null);
  const [detail, setDetail] = useState<Memory | null>(null);
  const [detailError, setDetailError] = useState("");
  const [exporting, setExporting] = useState(false);
  const detailImage = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<AlbumWithMemories | null>(null);
  const albums = useMemo(() => orderedAlbums(data), [data]);

  useEffect(() => {
    let active = true;
    storage.loadAppearance().then((value) => { if (active) setAppearance(value); })
      .catch((reason: unknown) => { if (active) setAppearanceError(`No se pudieron cargar los textos personalizados: ${String(reason)}`); });
    return () => { active = false; };
  }, [storage]);

  useEffect(() => {
    let active = true;
    storage.cleanupDeletedPhotos().then(() => { if (active) setCleanupError(""); })
      .catch((reason: unknown) => { if (active) setCleanupError(`Hay archivos pendientes de limpieza: ${String(reason)}`); });
    return () => { active = false; };
  }, [storage]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    storage.load().then((value) => { if (active) setData(value); })
      .catch((reason: unknown) => { if (active) setLoadError(`No se pudieron cargar tus recuerdos: ${String(reason)}`); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [storage]);

  useEffect(() => {
    if (!points) return;
    let active = true;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void points.getBalance().then((value) => { if (active && current === request) setBalance(value); })
        .catch((reason: unknown) => { if (active && current === request) setPointsNotice({ message: `No se pudo cargar el saldo compartido: ${String(reason)}`, error: true }); });
    };
    refresh();
    const unsubscribe = points.subscribeBalance(refresh, (message) => { if (active) setPointsNotice({ message, error: true }); });
    return () => { active = false; unsubscribe(); };
  }, [points]);

  async function persist(next: PhotoRecordState) {
    if (saving.current) throw new Error("Ya hay un guardado en curso.");
    saving.current = true; setBusy(true);
    try { await storage.save(next); setData(next); }
    finally { saving.current = false; setBusy(false); }
  }
  async function saveMemory(memory: Memory) {
    setPointsNotice(null);
    try { await persist(addMemory(data, memory)); }
    catch (reason) {
      try {
        const latest = await storage.load();
        setData(latest);
        if (!latest.memories.some((item) => item.id === memory.id)) throw reason;
      } catch (reloadError) {
        if (reloadError === reason) throw reason;
        setLoadError(`No se pudo comprobar el estado del guardado: ${String(reloadError)}. Reinicia la aplicación.`);
        throw new Error(`No se pudo confirmar el guardado. Comprueba los recuerdos antes de reintentar. ${String(reason)}`);
      }
    }
    if (!points) return;
    const earned = memory.collage ? POINTS.COLLAGE : POINTS.MEMORY + (memory.isRetro ? POINTS.RETRO_BONUS : 0);
    try {
      await points.verifyMemoryAward(memory.id, earned);
      setBalance(await points.getBalance());
      setPointsNotice({ message: `¡Sumáis ${earned} puntos al bote compartido!`, error: false });
    } catch (reason) {
      setPointsNotice({ message: `El ${memory.collage ? "collage" : "recuerdo"} se ha guardado, pero no se pudo actualizar el saldo. Consulta el historial antes de volver a intentarlo. ${String(reason)}`, error: true });
    }
  }
  async function saveAlbum(album: Album) { await persist({ ...data, albums: { ...data.albums, [album.id]: album } }); }
  async function cleanupPhotos() {
    try { await storage.cleanupDeletedPhotos(); setCleanupError(""); }
    catch (reason) { setCleanupError(`Hay archivos pendientes de limpieza: ${String(reason)}`); }
  }
  async function deleteItems(ids: string[], albumId: string | null) {
    if (saving.current) throw new Error("Ya hay un guardado en curso.");
    saving.current = true; setBusy(true);
    let deleted = false;
    try {
      let current = await storage.load();
      const selected = new Set(ids);
      if (ids.some((id) => !current.memories.some((memory) => memory.id === id))) throw new Error("Los recuerdos han cambiado. Recarga antes de borrar.");
      const dependent = current.memories.filter((memory) => !selected.has(memory.id) && memory.collage && !memory.photo &&
        memory.collage.photoIds.some((id) => selected.has(id)));
      for (const memory of dependent) {
        if (!memory.collage) continue;
        const png = await renderSavedCollage(memory.collage, current.memories);
        await storage.saveCollageSnapshot(memory.id, memory.collage, png);
        current = await storage.load();
      }
      await storage.deleteMemories(ids, albumId);
      deleted = true;
      setData(await storage.load());
      await cleanupPhotos();
    } catch (reason) {
      try { setData(await storage.load()); }
      catch (reloadError) { setLoadError(`No se pudo actualizar el estado tras el borrado: ${String(reloadError)}. Reinicia la aplicación.`); }
      if (deleted) throw new Error(`Los recuerdos se borraron, pero no se pudo actualizar la vista. Comprueba los datos antes de reintentar. ${String(reason)}`);
      throw new Error(`No se pudo confirmar el borrado. Comprueba los datos antes de reintentar. ${String(reason)}`);
    } finally { saving.current = false; setBusy(false); }
  }
  async function downloadDetail() {
    if (!detail?.collage || !detailImage.current || exporting) return;
    setExporting(true); setDetailError("");
    try {
      if (!detail.photo && detail.collage.photoIds.some((id) => !data.memories.some((memory) => memory.id === id && memory.photo))) {
        throw new Error("Falta alguna de las fotos originales del collage.");
      }
      downloadCollage(await renderCollage(detailImage.current), detail.date);
    } catch (reason) { setDetailError(`No se pudo descargar el collage: ${String(reason)}`); }
    finally { setExporting(false); }
  }
  const ready = !loading && !loadError;
  const text = appearance ?? defaultAppearance;

  return <div className="photorecord">
    <div className="pr-app">
      <header className="pr-header">
        <div className="pr-identity">
          <div className="pr-brand-icon" aria-hidden="true"><img src={brandImage} alt="" /></div>
          <div className="pr-brand"><strong>{text.brand}</strong><small>{text.headerSubtitle}</small></div>
        </div>
        <div className="pr-header-actions">
          {points && <PointsBadgeHeader service={points} balance={balance} onOpenRewards={() => setModal("rewards")} />}
          <button type="button" className="pr-collage-button" disabled={!ready} onClick={() => setModal("collage")}><span aria-hidden="true">✧</span> Crear collage</button>
        </div>
        {onSignOut && <button type="button" className="pr-icon-button" aria-label="Cerrar sesión" onClick={onSignOut}>⏻</button>}
      </header>
      <main className="pr-content">
        <div className="pr-content-inner">
        {cleanupError && <p className="pr-error" role="alert">{cleanupError} <button type="button" onClick={() => void cleanupPhotos()}>Reintentar limpieza</button></p>}
        {appearanceError && <p className="pr-error" role="alert">{appearanceError} Reinicia la aplicación para volver a intentarlo.</p>}
        {pointsNotice && <div className={pointsNotice.error ? "pr-error" : "pr-points-notice"} role={pointsNotice.error ? "alert" : "status"}>
          {pointsNotice.message} <button type="button" onClick={() => setPointsNotice(null)} aria-label="Cerrar aviso">✕</button>
        </div>}
        {loading ? <p className="pr-helper pr-status">Cargando tus recuerdos...</p> : loadError ?
          <div className="pr-status"><p className="pr-error" role="alert">{loadError}</p><p className="pr-helper">No se modificarán los datos existentes. Reinicia la aplicación para volver a intentarlo.</p></div> : <>
            {screen === "home" && <>
              <div className="pr-home">
                <div className="pr-home-copy">
                  <p className="pr-eyebrow"><span /> {text.eyebrow}</p>
                  <h1 className="pr-heading">{text.heading}<br /><em>{text.headingHighlight}</em></h1>
                  <p className="pr-intro">{text.intro}</p>
                  <button type="button" className="pr-text-button" disabled={!appearance} onClick={() => setEditingAppearance(true)}>Personalizar textos</button>
                </div>
                <div className="pr-hero">
                  <div className="pr-hero-content"><small>UN LUGAR PARA RECORDAR</small><h2>Cada foto,<br />una historia ♡</h2><p>Colecciona lo bonito de cada día.</p><button type="button" onClick={() => setModal("add")}>Crear recuerdo <span>→</span></button></div>
                  <div className="pr-hero-image"><img src={brandImage} alt="" /></div>
                </div>
              </div>
              <div className="pr-stats"><div><strong>{data.memories.length}</strong><small>RECUERDOS</small></div><div><strong>{albums.length}</strong><small>ÁLBUMES</small></div><div><strong>∞</strong><small>MOMENTOS</small></div></div>
            </>}
            <div className="pr-section-heading"><div><small>{screen === "home" ? "TUS HISTORIAS" : "HECHO CON CARIÑO"}</small><h2>{screen === "home" ? "Tus álbumes" : "Tu colección"}</h2></div><span>{albums.length} {albums.length === 1 ? "álbum" : "álbumes"}</span></div>
            <div className="pr-album-list">{albums.length === 0 ? <div className="pr-empty"><div className="pr-empty-icon">▧</div><h3>Aquí empieza tu historia</h3><p>Todavía no tienes recuerdos. Añade tu primera foto y guarda ese momento especial.</p><button className="pr-button" onClick={() => setModal("add")}>＋ Añadir mi primer recuerdo</button></div> :
              albums.map((album) => {
                const cover = data.memories.find((memory) => memory.id === album.coverId) || album.memories[0];
                return <article className="pr-album" key={album.id}>
                  <div className={`pr-album-header pr-theme--${album.color}`}>
                    <MemoryImage className="pr-album-cover" memory={cover} memories={data.memories} />
                    <div className="pr-album-info"><h3>{album.emoji} {album.name} {album.favorite && <span title="Destacado">★</span>}</h3><p>{album.description || `${album.memories.length} ${album.memories.length === 1 ? "recuerdo guardado" : "recuerdos guardados"}`}</p></div>
                    <button className="pr-icon-button" aria-label={`Organizar ${album.name}`} onClick={() => setEditing(album)}>···</button>
                  </div>
                  <div className="pr-memory-grid">{album.memories.map((memory) => <button type="button" className="pr-memory-tile" key={memory.id} aria-label={`Abrir recuerdo ${memory.location}`} onClick={() => { setDetailError(""); setDetail(memory); }}>
                    <MemoryImage memory={memory} memories={data.memories} /><span>{memory.location}</span>{memory.collage && <b aria-label="Collage">▦</b>}
                  </button>)}</div>
                </article>;
              })}</div>
            <p className="pr-bottom-note">♥ &nbsp; HECHO PARA RECORDAR &nbsp; ♥</p>
          </>}
        </div>
      </main>
      <nav className="pr-nav" aria-label="Navegación principal">
        <button type="button" className={screen === "home" ? "pr-active" : ""} aria-current={screen === "home" ? "page" : undefined} onClick={() => setScreen("home")}><span>⌂</span>Inicio</button>
        <button type="button" className="pr-nav-add" aria-label="Añadir recuerdo" disabled={!ready} onClick={() => setModal("add")}><span className="pr-nav-add-symbol" aria-hidden="true">＋</span><span className="pr-nav-add-label" aria-hidden="true">Añadir</span></button>
        <button type="button" className={screen === "albums" ? "pr-active" : ""} aria-current={screen === "albums" ? "page" : undefined} onClick={() => setScreen("albums")}><span>▤</span>Álbumes</button>
      </nav>
      {modal === "add" && <AddMemory busy={busy} pointsEnabled={!!points} onClose={() => setModal(null)} onSave={saveMemory} />}
      {modal === "collage" && <CollageEditor busy={busy} pointsEnabled={!!points} onClose={() => setModal(null)} memories={data.memories} onSave={saveMemory} />}
      {modal === "rewards" && points && <RewardsModal service={points} balance={balance} onBalance={setBalance} onClose={() => setModal(null)} />}
      {editingAppearance && appearance && <AppearanceModal initial={appearance} shared={!!points} onClose={() => setEditingAppearance(false)} onSave={async (next) => setAppearance(await storage.saveAppearance(appearance.revision, next))} />}
      {editing && <OrganizeAlbum album={editing} memories={data.memories} busy={busy} onClose={() => setEditing(null)} onSave={saveAlbum} onDelete={() => deleteItems(editing.memories.map((memory) => memory.id), editing.id)} />}
      {detail && <Modal title="Un momento especial" subtitle={monthName(detail.date.slice(0, 7))} onClose={() => setDetail(null)} busy={exporting || busy}>
        <div className="pr-detail"><div ref={detailImage}><MemoryImage memory={detail} memories={data.memories} className={detail.collage ? "pr-detail-image" : "pr-detail-photo"} /></div><h3>⌖ {detail.location}</h3><p className="pr-helper">{detail.date.split("-").reverse().join(" / ")}</p>{detail.isRetro && <p className="pr-helper">Foto tomada con cámara retro</p>}<p>{detail.note}</p>
          {detailError && <p className="pr-error" role="alert">{detailError}</p>}
          {detail.collage && <button type="button" className="pr-secondary-button" disabled={exporting || busy} onClick={() => void downloadDetail()}>{exporting ? "Preparando imagen..." : "Descargar collage en PNG"}</button>}
          <button type="button" className="pr-danger-button" disabled={busy || exporting} onClick={() => {
            if (!window.confirm("Se eliminará este recuerdo. Los collages que lo usan se conservarán. ¿Continuar?")) return;
            setDetailError("");
            void deleteItems([detail.id], null).then(() => setDetail(null)).catch((reason: unknown) => setDetailError(`No se pudo borrar el recuerdo: ${String(reason)}`));
          }}>{busy ? "Eliminando..." : "Eliminar recuerdo"}</button>
        </div>
      </Modal>}
    </div>
  </div>;
}
