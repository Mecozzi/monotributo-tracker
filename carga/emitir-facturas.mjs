// Prueba de carga: emisión de facturas concurrente + medición de cuánto tarda en reflejarse en fiscal-service.
//   BILLING=http://localhost:3001 FISCAL=http://localhost:3002 DURACION=30 CONEXIONES=50 node emitir-facturas.mjs
import autocannon from 'autocannon';
import { randomUUID } from 'node:crypto';

const BILLING = process.env.BILLING ?? 'http://localhost:3001';
const FISCAL = process.env.FISCAL ?? 'http://localhost:3002';
const DURACION = Number(process.env.DURACION ?? 30);
const CONEXIONES = Number(process.env.CONEXIONES ?? 50);
const CLIENTES = Number(process.env.CLIENTES ?? 200);

const json = (r) => r.json();
const cuit = (i) => `20${String(30_000_000 + i + Math.floor(Math.random() * 1e6)).padStart(8, '0')}${i % 10}`;

console.log(`Creando ${CLIENTES} clientes...`);
const ids = [];
for (let i = 0; i < CLIENTES; i++) {
  const c = await fetch(`${BILLING}/clientes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nombre: `Cliente carga ${i}`, cuit: cuit(i), categoria: 'H' }),
  }).then(json);
  ids.push(c.id);
}
// Esperar a que fiscal-service registre las altas.
for (;;) {
  const s = await fetch(`${FISCAL}/situacion`).then(json);
  if (s.length >= CLIENTES) break;
  await new Promise((r) => setTimeout(r, 200));
}

console.log(`Emitiendo facturas durante ${DURACION}s con ${CONEXIONES} conexiones...`);
let emitidas = 0;
const resultado = await autocannon({
  url: BILLING,
  connections: CONEXIONES,
  duration: DURACION,
  requests: [
    {
      method: 'POST',
      setupRequest: (req) => {
        const id = ids[Math.floor(Math.random() * ids.length)];
        return {
          ...req,
          path: `/clientes/${id}/facturas`,
          headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
          body: JSON.stringify({ puntoDeVenta: 1 + Math.floor(Math.random() * 3), fecha: '2026-12-01', monto: 1000 + Math.round(Math.random() * 50_000) }),
        };
      },
      onResponse: (status) => {
        if (status === 201) emitidas++;
      },
    },
  ],
});

const fin = Date.now();
// ¿Cuánto tarda fiscal-service en reflejar la última factura? (outbox -> cola -> consumidor)
const metrica = async () => {
  const t = await fetch(`${FISCAL}/metrics`).then((r) => r.text());
  const m = t.match(/eventos_procesados_total\{[^}]*evento="factura.emitida"[^}]*resultado="ok"[^}]*\} (\d+)/);
  return m ? Number(m[1]) : 0;
};
while ((await metrica()) < emitidas) await new Promise((r) => setTimeout(r, 100));
const drenaje = (Date.now() - fin) / 1000;

const l = resultado.latency;
console.log('\n=== Resultado ===');
console.log(`Requests:             ${resultado.requests.total} (${resultado.requests.average.toFixed(0)} req/s promedio)`);
console.log(`Facturas emitidas:    ${emitidas}`);
console.log(`Errores / no-2xx:     ${resultado.errors} / ${resultado.non2xx}`);
console.log(`Latencia p50/p90/p99: ${l.p50} / ${l.p90} / ${l.p99} ms (máx ${l.max} ms)`);
console.log(`Atraso de eventos al terminar la carga: ${drenaje.toFixed(1)} s hasta que fiscal-service procesó todas las facturas`);
