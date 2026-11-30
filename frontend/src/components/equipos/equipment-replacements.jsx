"use client";

import { useEffect, useId, useState } from "react";
import { getEquipmentReplacements } from "@/services/equipos";
import { replacementPageSchema } from "@/schemas/historial-recursos.schema";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/list-pagination";
import { ReplacementRequestForm } from "./replacement-request-form";
import { ReplacementDecisionForm } from "./replacement-decision-form";
import styles from "./equipment-replacements.module.css";

const labels = { PENDING: "Pendiente", APPROVED: "Aprobada", REJECTED: "Rechazada" };
const dateTime = new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short" });

export function EquipmentReplacements({ equipment, assignment, busy, onBack }) {
  const id = useId();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [decision, setDecision] = useState(null);
  const [swapped, setSwapped] = useState(false);
  const [state, setState] = useState({ loading: true, items: [], canDecide: false, total: 0, pages: 1, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    setState(previous => ({ ...previous, loading: true, error: "" }));
    getEquipmentReplacements(equipment.id, assignment.id, { page }, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) })
      .then(result => {
        const parsed = replacementPageSchema.safeParse(result);
        if (!parsed.success || parsed.data.items.some(item => item.assignmentId !== assignment.id))
          throw new Error("No se pudieron consultar los reemplazos");
        if (!controller.signal.aborted) {
          setState({ ...parsed.data, loading: false, error: "" });
          if (parsed.data.page !== page) setPage(parsed.data.page);
        }
      }).catch(error => { if (!controller.signal.aborted) setState(previous => ({ ...previous, loading: false, error: error.message, canDecide: false })); });
    return () => controller.abort();
  }, [equipment.id, assignment.id, page, attempt]);
  function saved(message, result) {
    if (result?.resultingAssignmentId) setSwapped(true);
    setNotice(message); setCreating(false); setDecision(null); setPage(1); setAttempt(value => value + 1);
  }
  const editing = creating || Boolean(decision);
  const originalReleased = Boolean(assignment.releasedAt || state.assignmentReleasedAt || swapped);
  return <section className={`equipment-status-history ${styles.panel}`} aria-labelledby={id} aria-busy={state.loading}>
    <h3 id={id}>Reemplazos de equipo</h3>
    <p className={styles.event}>{assignment.event.title} · #{assignment.event.id}</p>
    {notice && <p role="status" className="equipment-status-notice">{notice}</p>}
    {creating ? <ReplacementRequestForm equipmentId={equipment.id} assignmentId={assignment.id} busy={busy} onSaved={saved} onCancel={() => setCreating(false)} />
      : decision ? <ReplacementDecisionForm equipmentId={equipment.id} assignmentId={assignment.id} replacement={decision.replacement} status={decision.status} busy={busy} onSaved={saved} onCancel={() => setDecision(null)} />
      : !originalReleased && <Button type="button" variant="outline" disabled={state.loading || Boolean(state.error)} onClick={() => { setNotice(""); setCreating(true); }}>Solicitar reemplazo</Button>}
    {state.loading ? <p role="status">Consultando solicitudes…</p> : state.error ? <><p role="alert" className="error-message">{state.error}</p><Button variant="outline" disabled={editing} onClick={() => setAttempt(value => value + 1)}>Reintentar</Button></> : <>
      {!state.canDecide && <p className="form-note">Las decisiones de reemplazo no están disponibles.</p>}
      {!state.items.length ? <p>No hay solicitudes de reemplazo.</p> : <ol className={styles.requests}>{state.items.map(item => <li key={item.id} className={styles.request}>
        <span className={styles.status} data-status={item.status}>{labels[item.status] || "Desconocido"}</span>
        <p className={styles.swap}>
          <span>{equipment.name}</span>
          <span className="sr-only">se reemplaza por</span>
          <span aria-hidden="true">→</span>
          <strong>{item.proposedResource?.name || item.externalAlternative || "Equipo propuesto"}</strong>
        </p>
        <dl className={styles.details}>
          <div><dt>Período</dt><dd><time dateTime={item.startsAt}>{dateTime.format(new Date(item.startsAt))}</time> a <time dateTime={item.endsAt}>{dateTime.format(new Date(item.endsAt))}</time></dd></div>
          <div><dt>Motivo</dt><dd>{item.reason}</dd></div>
          <div><dt>Solicitud</dt><dd><time dateTime={item.createdAt}>{dateTime.format(new Date(item.createdAt))}</time></dd></div>
          {item.estimatedCost !== null && <div><dt>Costo estimado</dt><dd>${Number(item.estimatedCost).toLocaleString("es-CL", { maximumFractionDigits: 2 })}</dd></div>}
        </dl>
        {item.status === "PENDING" ? <div className={`form-actions ${styles.decisionActions}`}>
          <Button type="button" disabled={!state.canDecide || editing || originalReleased} onClick={() => { setNotice(""); setDecision({ replacement: item, status: "APPROVED" }); }}>Aprobar</Button>
          <Button type="button" variant="outline" disabled={!state.canDecide || editing} onClick={() => { setNotice(""); setDecision({ replacement: item, status: "REJECTED" }); }}>Rechazar</Button>
        </div> : <div className={styles.decision}>
          <p><strong>Decisión</strong> <time dateTime={item.decidedAt}>{dateTime.format(new Date(item.decidedAt))}</time></p>
          <p>{item.decisionReason}</p>
          {item.status === "APPROVED" && <p>{item.resultingAssignmentId ? "El equipo sustituto quedó asignado al evento."
            : item.proposedResourceId ? "Aprobación registrada sin intercambio de asignación." : "Se autorizó el reemplazo externo. El equipo original sigue asignado."}</p>}
        </div>}
      </li>)}</ol>}
      {state.pages > 1 && <ListPagination page={page} pages={state.pages} disabled={state.loading || editing} label="Páginas de solicitudes de reemplazo" onChange={setPage} />}
    </>}
    <Button type="button" variant="outline" disabled={editing} onClick={onBack}>Volver a asignaciones</Button>
  </section>;
}
