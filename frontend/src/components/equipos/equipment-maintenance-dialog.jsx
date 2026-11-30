"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ListPagination } from "@/components/list-pagination";
import { maintenanceFormSchema } from "@/schemas/mantenciones.schema";
import { maintenancePageSchema } from "@/schemas/historial-recursos.schema";
import { createEquipmentMaintenance, getEquipmentMaintenances } from "@/services/equipos";
import { MaintenanceFollowUp } from "./maintenance-follow-up";
import styles from "./equipment-maintenance-dialog.module.css";

const blank = { startsAt: "", endsAt: "", reason: "" };

function MaintenancePanel({ equipment, busy, onClose, onChanged }) {
  const id = useId();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState(null);
  const photoInput = useRef(null);
  const [selectedId, setSelectedId] = useState(null);
  const [history, setHistory] = useState({ loading: true, items: [], total: 0, pages: 1, error: "" });
  const { register, handleSubmit, reset, setError: setFieldError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(maintenanceFormSchema), defaultValues: blank, mode: "onSubmit",
  });

  useEffect(() => {
    const controller = new AbortController();
    setHistory(previous => ({ ...previous, loading: true, error: "" }));
    getEquipmentMaintenances(equipment.id, { page }, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) })
      .then(result => {
        const parsed = maintenancePageSchema.safeParse(result);
        if (!parsed.success || parsed.data.items.some(item => item.resourceId !== equipment.id))
          throw new Error("No se pudieron consultar las mantenciones");
        if (!controller.signal.aborted) {
          setHistory({ ...parsed.data, loading: false, error: "" });
          if (parsed.data.page !== page) setPage(parsed.data.page);
        }
      }).catch(failure => {
        if (!controller.signal.aborted) setHistory({ loading: false, items: [], total: 0, pages: 1, error: failure.message });
      });
    return () => controller.abort();
  }, [equipment.id, page, attempt]);

  async function submit(data) {
    if (busy.current) return;
    if (!photo || !["image/jpeg", "image/png"].includes(photo.type) || photo.size > 2 * 1024 * 1024) {
      setError("Selecciona una foto inicial JPEG o PNG de hasta 2 MB");
      return;
    }
    busy.current = true;
    setError(""); setNotice("");
    try {
      const bytes = new Uint8Array(await photo.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      await createEquipmentMaintenance(equipment.id, {
        photo: { mime: photo.type, base64: btoa(binary) },
        startsAt: new Date(data.startsAt).toISOString(), endsAt: new Date(data.endsAt).toISOString(), reason: data.reason,
      });
      onChanged?.();
      reset(blank);
      setPhoto(null);
      if (photoInput.current) photoInput.current.value = "";
      setPage(1); setAttempt(value => value + 1);
      setNotice("Periodo de mantención registrado.");
    } catch (failure) {
      for (const field of ["startsAt", "endsAt", "reason"]) {
        if (failure.fields?.[field]) setFieldError(field, { type: "server", message: failure.fields[field] }, { shouldFocus: true });
      }
      setError(failure.message);
    } finally { busy.current = false; }
  }

  if (selectedId) return <MaintenanceFollowUp key={selectedId} equipmentId={equipment.id} maintenanceId={selectedId} busy={busy}
    onBack={() => setSelectedId(null)} onChanged={() => setAttempt(value => value + 1)} />;

  return <>
    <form id={`${id}-form`} noValidate className={`equipment-form ${styles.form}`} onSubmit={handleSubmit(submit)}>
      <p className="form-note">El periodo usa la hora local de tu dispositivo.</p>
      <div className={styles.dates}>
        {[{ key: "startsAt", label: "Inicio" }, { key: "endsAt", label: "Término" }].map(field => <div className="field" key={field.key}>
          <Label htmlFor={`${id}-${field.key}`}>{field.label} *</Label>
          <Input id={`${id}-${field.key}`} type="datetime-local" {...register(field.key)} disabled={isSubmitting} required aria-invalid={Boolean(errors[field.key])} aria-describedby={errors[field.key] ? `${id}-${field.key}-error` : undefined} />
          {errors[field.key] && <p id={`${id}-${field.key}-error`} className="field-error">{errors[field.key].message}</p>}
        </div>)}
      </div>
      <div className="field">
        <Label htmlFor={`${id}-reason`}>Motivo *</Label>
        <textarea id={`${id}-reason`} className="equipment-status-reason" rows={3} maxLength={500} {...register("reason")} disabled={isSubmitting} required aria-invalid={Boolean(errors.reason)} aria-describedby={errors.reason ? `${id}-reason-error` : undefined} />
        {errors.reason && <p id={`${id}-reason-error`} className="field-error">{errors.reason.message}</p>}
      </div>
      <div className="field">
        <Label htmlFor={`${id}-photo`}>Foto antes de la mantención *</Label>
        <Input id={`${id}-photo`} className={styles.photo} ref={photoInput} type="file" accept="image/jpeg,image/png" required disabled={isSubmitting}
          onChange={event => setPhoto(event.target.files?.[0] || null)} />
      </div>
      {error && <p role="alert" className="error-message">{error}</p>}
      {notice && <p role="status" className="equipment-status-notice">{notice}</p>}
    </form>
    <section className="equipment-status-history" aria-labelledby={`${id}-history`} aria-busy={history.loading}>
      <h3 id={`${id}-history`}>Periodos de mantención</h3>
      {history.loading ? <p role="status">Consultando mantenciones…</p> : history.error ? <><p role="alert" className="error-message">{history.error}</p><Button variant="outline" onClick={() => setAttempt(value => value + 1)}>Reintentar</Button></> : <>
        {history.items.length === 0 ? <p role="status">Aún no hay mantenciones.</p> : <ol>{history.items.map(item => <li key={item.id}>
          <p>Inicio: <time dateTime={item.startsAt}>{new Date(item.startsAt).toLocaleString("es-CL")}</time></p>
          <p>Término: <time dateTime={item.endsAt}>{new Date(item.endsAt).toLocaleString("es-CL")}</time></p>
          <p>{item.reason}</p>
          <p>Estado: {item.closedAt ? "Cerrada" : "Abierta"}</p>
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => { setNotice(""); setSelectedId(item.id); }}>Ver seguimiento</Button>
        </li>)}</ol>}
      </>}
      {!history.error && history.pages > 1 && <ListPagination page={page} pages={history.pages} disabled={history.loading || isSubmitting} label="Páginas de mantenciones" onChange={setPage} />}
    </section>
    <div className={`form-actions ${styles.actions}`}>
      <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>Cerrar</Button>
      <Button type="submit" form={`${id}-form`} disabled={isSubmitting}>{isSubmitting ? "Guardando…" : "Registrar mantención"}</Button>
    </div>
  </>;
}

export function EquipmentMaintenanceDialog({ equipment, onChanged }) {
  const [open, setOpen] = useState(false);
  const busy = useRef(false);
  return <Dialog open={open} onOpenChange={value => { if (!busy.current) setOpen(value); }}>
    <DialogTrigger asChild><Button variant="outline" aria-label={`Mantenciones de ${equipment.name}`}>Mantenciones</Button></DialogTrigger>
    <DialogContent className={`equipment-dialog ${styles.dialog}`} showCloseButton={false} onEscapeKeyDown={event => { if (busy.current) event.preventDefault(); }} onPointerDownOutside={event => { if (busy.current) event.preventDefault(); }}>
      <DialogHeader><DialogTitle>Mantenciones del equipo</DialogTitle><DialogDescription>{equipment.name} · {equipment.code || "Sin código"}</DialogDescription></DialogHeader>
      {open && <MaintenancePanel equipment={equipment} busy={busy} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </DialogContent>
  </Dialog>;
}
