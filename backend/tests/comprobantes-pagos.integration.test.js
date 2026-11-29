import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { createInternalUser } from "../src/services/sesiones.service.js";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.endsWith("_test")) throw new Error("Se requiere una base local de pruebas aislada");
const db = new PrismaClient({ datasources: { db: { url } } });
const app = createApp({ db, webOrigin: "http://localhost:3000" });
const id = randomUUID();
const password = `Prueba-${id}`;
const picture = { mime: "image/png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=" };
let client, event, type, quote, production, manager;
async function session(email) {
  const agent = request.agent(app);
  const result = await agent.post("/api/v1/auth/login").send({ email, password });
  expect(result.status).toBe(200);
  return { agent, csrf: result.body.csrfToken };
}
const sendReceipt = (session, path, data) => session.agent.post(path).set("x-csrf-token", session.csrf).set("Content-Type", "application/vnd.bambalix.payment+json").send(data);
beforeAll(async () => {
  const pr = await createInternalUser(db, { name: "Produccion QA", email: `prod-${id}@example.test`, password, role: "PRODUCCION", permissions: ["pagos:leer", "pagos:registrar"] });
  const ge = await createInternalUser(db, { name: "Gerente QA", email: `manager-${id}@example.test`, password, role: "GERENTE", permissions: ["pagos:leer", "pagos:registrar"] });
  production = await session(pr.email); manager = await session(ge.email);
  client = await db.client.create({ data: { name: "Cliente prueba", email: `${id}@example.test` } });
  type = await db.eventType.create({ data: { name: `Prueba ${id}` } });
  event = await db.event.create({ data: { title: "Evento prueba", clientId: client.id, eventTypeId: type.id, startsAt: new Date("2032-05-01T12:00:00Z"), endsAt: new Date("2032-05-01T14:00:00Z"), attendees: 1 } });
  quote = await db.quote.create({ data: { code: `QA-${id}`, clientId: client.id, eventId: event.id, total: 10000, status: "APROBADA" } });
});
afterAll(async () => {
  if (quote) { await db.payment.deleteMany({ where: { quoteId: quote.id } }); await db.quote.delete({ where: { id: quote.id } }); }
  if (event) await db.event.delete({ where: { id: event.id } });
  if (type) await db.eventType.delete({ where: { id: type.id } });
  if (client) await db.client.delete({ where: { id: client.id } });
  const users = await db.internalUser.findMany({ where: { email: { in: [`prod-${id}@example.test`, `manager-${id}@example.test`] } } });
  await db.internalSession.deleteMany({ where: { userId: { in: users.map(u => u.id) } } });
  await db.internalUser.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
  await db.$disconnect();
});
describe("Imágenes de comprobantes", () => {
  it("rechaza registrar un abono sin imagen o con PDF", async () => {
    const data = { quoteId: quote.id, method: "EFECTIVO", amount: 1000 };
    const missing = await production.agent.post("/api/v1/payments").set("x-csrf-token", production.csrf).send(data);
    expect(missing.status).toBe(400);
    const pdf = await sendReceipt(production, "/api/v1/payments", { ...data, receipt: { mime: "application/pdf", base64: "JVBERi0=" } });
    expect(pdf.status).toBe(400);
    expect(await db.payment.count({ where: { quoteId: quote.id } })).toBe(0);
  });
  it("rechaza una imagen corrupta y un archivo mayor a 2 MB", async () => {
    const data = { quoteId: quote.id, method: "EFECTIVO", amount: 1000 };
    expect((await sendReceipt(production, "/api/v1/payments", { ...data, receipt: { mime: "image/png", base64: "YWJj" } })).status).toBe(400);
    const oversized = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(2 * 1024 * 1024)]).toString("base64");
    expect((await sendReceipt(production, "/api/v1/payments", { ...data, receipt: { mime: "image/png", base64: oversized } })).status).toBe(413);
    expect(await db.payment.count({ where: { quoteId: quote.id } })).toBe(0);
  });
  it("rechaza imágenes truncadas aunque conserven la firma PNG o JPEG", async () => {
    const data = { quoteId: quote.id, method: "EFECTIVO", amount: 1000 };
    for (const receipt of [{ mime: "image/png", base64: "iVBORw0KGgo=" }, { mime: "image/jpeg", base64: "/9j/" }]) {
      const result = await sendReceipt(production, "/api/v1/payments", { ...data, receipt });
      expect(result.status).toBe(400);
      expect(result.body.message).toContain("no se puede abrir");
    }
    expect(await db.payment.count({ where: { quoteId: quote.id } })).toBe(0);
  });
  it("rechaza una imagen PNG truncada después de una cabecera válida", async () => {
    const truncated = Buffer.from(picture.base64, "base64").subarray(0, 50).toString("base64");
    const result = await sendReceipt(production, "/api/v1/payments", { quoteId: quote.id, method: "EFECTIVO", amount: 1000, receipt: { mime: "image/png", base64: truncated } });
    expect(result.status).toBe(400);
    expect(await db.payment.count({ where: { quoteId: quote.id } })).toBe(0);
  });
  it("no reemplaza un comprobante antiguo cuando la imagen nueva está dañada", async () => {
    const old = await db.payment.create({ data: { quoteId: quote.id, amount: 1000, method: "EFECTIVO", status: "REGISTRADO", receipt: { create: { mime: "application/pdf", content: Buffer.from("%PDF-historico") } } } });
    const result = await sendReceipt(production, `/api/v1/payments/${old.id}/receipt`, { receipt: { mime: "image/png", base64: "iVBORw0KGgo=" } });
    expect(result.status).toBe(400);
    expect((await db.paymentReceipt.findUnique({ where: { paymentId: old.id } })).mime).toBe("application/pdf");
  });
  it("acepta una imagen JPEG", async () => {
    const result = await sendReceipt(production, "/api/v1/payments", { quoteId: quote.id, method: "EFECTIVO", amount: 1000, receipt: { mime: "image/jpeg", base64: "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKpAB//Z" } });
    expect(result.status).toBe(201);
    expect((await db.paymentReceipt.findUnique({ where: { paymentId: result.body.id } })).mime).toBe("image/jpeg");
  });
  it("registra con imagen y permite verificar al gerente", async () => {
    const result = await sendReceipt(production, "/api/v1/payments", { quoteId: quote.id, method: "EFECTIVO", amount: 1000, receipt: picture });
    expect(result.status).toBe(201);
    expect((await db.paymentReceipt.findUnique({ where: { paymentId: result.body.id } })).mime).toBe("image/png");
    const verify = await manager.agent.post(`/api/v1/payments/${result.body.id}/verify`).set("x-csrf-token", manager.csrf).send({});
    expect(verify.status).toBe(200); expect(verify.body.status).toBe("VERIFICADO");
  });
  it("no permite verificar un abono desde Producción", async () => {
    const pending = await sendReceipt(production, "/api/v1/payments", { quoteId: quote.id, method: "EFECTIVO", amount: 1000, receipt: picture });
    expect(pending.status).toBe(201);
    const result = await production.agent.post(`/api/v1/payments/${pending.body.id}/verify`).set("x-csrf-token", production.csrf).send({});
    expect(result.status).toBe(403);
    expect((await db.payment.findUnique({ where: { id: pending.body.id } })).status).toBe("REGISTRADO");
  });
  it("exige imagen para un pago histórico pendiente con PDF y permite sustituirlo", async () => {
    const old = await db.payment.create({ data: { quoteId: quote.id, amount: 1000, method: "EFECTIVO", status: "REGISTRADO", receipt: { create: { mime: "application/pdf", content: Buffer.from("%PDF-historico") } } } });
    const verify = () => manager.agent.post(`/api/v1/payments/${old.id}/verify`).set("x-csrf-token", manager.csrf).send({});
    expect((await verify()).status).toBe(409);
    expect((await db.paymentReceipt.findUnique({ where: { paymentId: old.id } })).mime).toBe("application/pdf");
    expect((await sendReceipt(production, `/api/v1/payments/${old.id}/receipt`, { receipt: picture })).status).toBe(201);
    expect((await verify()).status).toBe(200);
  });
  it("permite añadir imagen a un abono histórico pendiente antes de verificarlo", async () => {
    const old = await db.payment.create({ data: { quoteId: quote.id, amount: 1000, method: "EFECTIVO", status: "REGISTRADO" } });
    const verify = () => manager.agent.post(`/api/v1/payments/${old.id}/verify`).set("x-csrf-token", manager.csrf).send({});
    expect((await verify()).status).toBe(409);
    expect((await db.payment.findUnique({ where: { id: old.id } })).status).toBe("REGISTRADO");
    expect((await sendReceipt(production, `/api/v1/payments/${old.id}/receipt`, { receipt: picture })).status).toBe(201);
    expect((await verify()).status).toBe(200);
    expect((await sendReceipt(production, `/api/v1/payments/${old.id}/receipt`, { receipt: picture })).status).toBe(409);
  });
  it("conserva los abonos históricos ya verificados sin exigir modificaciones", async () => {
    const old = await db.payment.create({ data: { quoteId: quote.id, amount: 1000, method: "EFECTIVO", status: "VERIFICADO" } });
    const list = await manager.agent.get("/api/v1/payments");
    expect(list.status).toBe(200); expect(list.body.find(p => p.id === old.id).status).toBe("VERIFICADO");
    expect((await sendReceipt(production, `/api/v1/payments/${old.id}/receipt`, { receipt: picture })).status).toBe(409);
  });
});
