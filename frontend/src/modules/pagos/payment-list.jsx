"use client";

import { useEffect, useState } from "react";
import { Banknote, CheckCircle, CreditCard, DollarSign, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { attachPaymentReceipt, downloadPaymentReceipt, getPayments, verifyPayment } from "@/services/pagos";
import { useSession } from "@/components/sesion/session-gate";
import styles from "./payment-list.module.css";

export function PaymentList({ revision }) {
  const user = useSession();
  const canAttach = user?.permissions?.includes("pagos:registrar");
  const canVerify = user?.role === "GERENTE" && user.permissions.includes("pagos:registrar");
  const [verifying, setVerifying] = useState(null);
  const [state, setState] = useState({ loading: true, items: [], error: "" });
  const [receiptError, setReceiptError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true, error: "" }));

    getPayments()
      .then((items) => {
        if (!Array.isArray(items)) throw new Error("El servidor respondió con un listado inválido");
        if (!controller.signal.aborted) setState({ loading: false, items, error: "" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ loading: false, items: [], error: err.message });
      });

    return () => controller.abort();
  }, [revision, attempt]);

  async function handleVerify(id) {
    setVerifying(id);
    setReceiptError("");
    try {
      await verifyPayment(id);
      setAttempt(value => value + 1);
    } catch (error) {
      setReceiptError(error.message);
    } finally {
      setVerifying(null);
    }
  }

  return (
    <section className={`equipment-ledger ${styles.ledger}`} aria-labelledby="payments-list-heading" aria-busy={state.loading}>
      {receiptError && <p role="alert" className="error-message">{receiptError}</p>}
      <div className="ledger-header">
        <div>
          <h2 id="payments-list-heading">Registro y control de pagos</h2>
          <p>
            {state.loading
              ? "Consultando registros de pago…"
              : state.error
              ? "No se pudo consultar el listado"
              : `${state.items.length} ${
                  state.items.length === 1 ? "pago registrado" : "pagos registrados"
                }`}
          </p>
        </div>
        <Button variant="outline" disabled={state.loading} onClick={() => setAttempt((prev) => prev + 1)}>
          <RefreshCw aria-hidden="true" />
          Actualizar
        </Button>
      </div>

      {state.loading ? (
        <div className="list-loading" role="status">
          Cargando pagos…
          <div />
          <div />
          <div />
        </div>
      ) : state.error ? (
        <div className="list-state">
          <p className="error-message" role="alert">
            {state.error}
          </p>
          <Button variant="outline" onClick={() => setAttempt((prev) => prev + 1)}>
            Intentar nuevamente
          </Button>
        </div>
      ) : state.items.length === 0 ? (
        <div className="list-state">
          <div className="empty-icon">
            <DollarSign aria-hidden="true" />
          </div>
          <h3>Aún no hay pagos registrados</h3>
          <p>Registra la recepción del primer abono en efectivo o transferencia.</p>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Cotización</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Método</TableHead>
              <TableHead>Referencia</TableHead>
              <TableHead>Monto ($)</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Acción</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.items.map((payment) => {
              const isVerified = payment.status === "VERIFICADO";
              const isTransfer = payment.method === "TRANSFERENCIA";

              return (
                <TableRow key={payment.id}>
                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                    {new Date(payment.createdAt).toLocaleDateString("es-CL")}
                  </TableCell>
                  <TableCell className="font-mono text-xs font-semibold">
                    {payment.quote?.code || payment.quoteId}
                  </TableCell>
                  <TableCell className="font-medium">
                    {payment.quote?.client?.name || "—"}
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1 text-xs">
                      {isTransfer ? (
                        <>
                          <CreditCard className="w-3.5 h-3.5 text-blue-600" />
                          Transferencia
                        </>
                      ) : (
                        <>
                          <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                          Efectivo
                        </>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[150px] truncate">
                    {payment.reference || "—"}
                    {payment.receipt && <Button type="button" size="sm" variant="outline" onClick={async () => {
                      setReceiptError("");
                      try { await downloadPaymentReceipt(payment.id); }
                      catch (failure) { setReceiptError(failure.message); }
                    }}>Descargar comprobante</Button>}
                  </TableCell>
                  <TableCell className="font-semibold">
                    ${Number(payment.amount).toLocaleString("es-CL")}
                  </TableCell>
                  <TableCell>
                    {isVerified ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Verificado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Pendiente verif.
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {payment.status === "REGISTRADO" && canAttach && !["image/jpeg", "image/png"].includes(payment.receipt?.mime) && (
                      <label>Adjuntar imagen del comprobante
                        <input type="file" accept="image/jpeg,image/png" disabled={Boolean(verifying)} onChange={async event => {
                          const file = event.target.files?.[0];
                          event.target.value = "";
                          if (!file) return;
                          setVerifying(payment.id); setReceiptError("");
                          try { await attachPaymentReceipt(payment.id, file); setAttempt(value => value + 1); }
                          catch (error) { setReceiptError(error.message); }
                          finally { setVerifying(null); }
                        }} />
                      </label>
                    )}
                    {isVerified ? (
                      <span className="text-xs text-muted-foreground" title={`Verificado por ${payment.verifiedBy || "Tesorería"}`}>
                        {payment.verifiedBy || "Verificado"}
                      </span>
                    ) : canVerify ? (
                      <Button
                        size="sm"
                        disabled={Boolean(verifying) || !["image/jpeg", "image/png"].includes(payment.receipt?.mime)}
                        onClick={() => handleVerify(payment.id)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white h-7 text-xs px-2.5"
                      >
                        <CheckCircle className="w-3.5 h-3.5 mr-1" />
                        Verificar
                      </Button>
                    ) : <span>Pendiente</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
