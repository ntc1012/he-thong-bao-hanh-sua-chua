import assert from "node:assert/strict";
import {loginForTest} from './test-login.mjs';
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
assert.equal(process.env.ALLOW_TEST_DATA, "1");
assert.equal(process.env.COMPOSE_PROJECT_NAME, "repair-system-p0-test");
assert.equal(process.env.API_BASE_URL, "http://127.0.0.1:18080");
const docker =
  "C:/Users/Admin/AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe";
const compose = (...args) =>
  execFileSync(
    docker,
    [
      "compose",
      "--env-file",
      ".local-data/p0-test.env",
      "-p",
      "repair-system-p0-test",
      ...args,
    ],
    { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
  );
function sql(service, query, params = []) {
  return JSON.parse(
    compose(
      "exec",
      "-T",
      service + "-service",
      "node",
      "--input-type=module",
      "-e",
      `import mysql from 'mysql2/promise';const db=await mysql.createConnection({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD});const [rows]=await db.execute(${JSON.stringify(query)},${JSON.stringify(params)});console.log(JSON.stringify(rows));await db.end();`,
    ),
  );
}
async function call(method, path, body, token, expected = 200) {
  const response = await fetch(process.env.API_BASE_URL + "/api" + path, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  assert(
    [expected].flat().includes(response.status),
    `${method} ${path}: ${response.status} ${data.error}`,
  );
  return data;
}
const login = async (username, password) =>
  (await call("POST", "/auth/login", { username, password })).token;
const admin = await login("admin", process.env.ADMIN_PASSWORD);
const reception = await login("reception", process.env.RECEPTION_PASSWORD);
const suffix = randomUUID().slice(0, 8);
async function account(role) {
  const username = "quote_" + role.toLowerCase() + "_" + suffix,
    password = randomUUID();
  const user = await call(
    "POST",
    "/auth/users",
    { username, password, role },
    admin,
    201,
  );
  const credentials={username,password};
  const token=await loginForTest(process.env.API_BASE_URL,credentials);
  return { ...user, ...credentials, token };
}
const tech = await account("TECHNICIAN"),
  customerUser = await account("CUSTOMER");
const customer = await call(
  "POST",
  "/customers",
  { name: "Quote isolated " + suffix, phone: "0900000000" },
  admin,
  201,
);
await call(
  "POST",
  "/customer-accounts",
  { user_id: customerUser.id, customer_id: customer.id },
  admin,
  201,
);
const part = await call(
  "POST",
  "/parts",
  { name: "Quote component " + suffix, price: 120000, stock: 100 },
  admin,
  201,
);
async function prepare() {
  const device = await call(
    "POST",
    "/devices",
    {
      customer_id: customer.id,
      name: "Quote device",
      brand: "Quote isolated",
      serial: randomUUID(),
      purchase_date: "2020-01-01",
    },
    admin,
    201,
  );
  const ticket = await call(
    "POST",
    "/tickets",
    {
      customer_id: customer.id,
      device_id: device.id,
      issue: "Quote integration",
    },
    admin,
    201,
  );
  await call(
    "POST",
    "/tickets/" + ticket.id + "/assignment",
    { technician_id: tech.id },
    admin,
    201,
  );
  await call(
    "PATCH",
    "/tickets/" + ticket.id + "/status",
    { status: "DIAGNOSING" },
    tech.token,
  );
  return ticket;
}
const stock = async () =>
  (await call("GET", "/parts", undefined, admin)).find(
    (row) => row.id === part.id,
  ).stock;
const detail = (t) => call("GET", "/tickets/" + t.id, undefined, admin);
const lines = [
  { part_id: part.id, qty: 2 },
  {
    kind: "LABOR",
    description: "Chẩn đoán và thay thế",
    qty: 1,
    unit_price: 150000,
  },
  { kind: "FEE", description: "Vận chuyển", qty: 1, unit_price: 20000 },
];
const ticket = await prepare();
const input = {
  ticket_id: ticket.id,
  draft: true,
  request_key: randomUUID(),
  items: lines,
  discount: 10000,
  tax: 30000,
};
const draft = await call("POST", "/quotes", input, tech.token, 201);
assert.equal(draft.status, "DRAFT");
assert.equal(draft.total, 430000);
assert.equal((await detail(ticket)).status, "DIAGNOSING");
assert.deepEqual(
  await call(
    "GET",
    "/quotes?ticketId=" + ticket.id,
    undefined,
    customerUser.token,
  ),
  [],
);
await call("GET", "/quotes/" + draft.id, undefined, customerUser.token, 404);
await call("POST", "/quotes/" + draft.id + "/publish", {}, tech.token, 403);
assert.equal(
  (await call("POST", "/quotes", input, tech.token, 200)).id,
  draft.id,
);
await call(
  "PATCH",
  "/quotes/" + draft.id,
  { ...input, draft_revision: 0 },
  tech.token,
  409,
);
await call(
  "PATCH",
  "/quotes/" + draft.id,
  { ...input, discount: 99999999, draft_revision: 1 },
  tech.token,
  400,
);
await call("POST", "/quotes/" + draft.id + "/publish", {}, reception);
assert.equal((await detail(ticket)).status, "QUOTED");
assert.equal(await stock(), 100);
const revision = await call(
  "POST",
  "/quotes",
  {
    ...input,
    request_key: randomUUID(),
    items: [{ part_id: part.id, qty: 3 }],
  },
  reception,
  201,
);
assert.equal(revision.version, 2);
await call("POST", "/quotes/" + revision.id + "/publish", {}, admin);
assert.equal(
  (await call("GET", "/quotes/" + draft.id, undefined, admin)).status,
  "SUPERSEDED",
);
await call(
  "PATCH",
  "/quotes/" + draft.id + "/approve",
  {},
  customerUser.token,
  409,
);
await Promise.all([
  call("PATCH", "/quotes/" + revision.id + "/approve", {}, customerUser.token),
  call(
    "PATCH",
    "/quotes/" + revision.id + "/approve",
    {},
    customerUser.token,
    [200, 202],
  ),
]);
assert.equal(await stock(), 97);
await call(
  "PATCH",
  "/quotes/" + revision.id,
  { ...input, draft_revision: 1 },
  admin,
  409,
);
await call(
  "PATCH",
  "/tickets/" + ticket.id + "/status",
  { status: "REPAIRING" },
  tech.token,
);
const supplement = await call(
  "POST",
  "/quotes",
  {
    ticket_id: ticket.id,
    draft: true,
    request_key: randomUUID(),
    items: [{ part_id: part.id, qty: 1 }],
  },
  tech.token,
  201,
);
assert.equal(supplement.quote_type, "SUPPLEMENT");
await call("POST", "/quotes/" + supplement.id + "/publish", {}, reception);
await call(
  "PATCH",
  "/quotes/" + revision.id + "/approve",
  {},
  customerUser.token,
);
assert.equal(
  (await detail(ticket)).status,
  "QUOTED",
  "Retrying an old approval must not bypass a new supplement",
);
await call(
  "PATCH",
  "/tickets/" + ticket.id + "/status",
  { status: "DONE" },
  tech.token,
  409,
);
await call(
  "PATCH",
  "/quotes/" + supplement.id + "/reject",
  {},
  customerUser.token,
);
assert.equal((await detail(ticket)).status, "REPAIRING");
assert.equal(await stock(), 97);
const extra = await call(
  "POST",
  "/quotes",
  {
    ticket_id: ticket.id,
    draft: true,
    request_key: randomUUID(),
    items: [{ part_id: part.id, qty: 2 }],
  },
  reception,
  201,
);
await call("POST", "/quotes/" + extra.id + "/publish", {}, reception);
await call("PATCH", "/quotes/" + extra.id + "/approve", {}, customerUser.token);
assert.equal(await stock(), 95);
await call(
  "PATCH",
  "/tickets/" + ticket.id + "/status",
  { status: "CANCELLED", note: "Cancel all approved quote versions" },
  admin,
  [200, 202],
);
for (let i = 0; i < 30 && (await detail(ticket)).status !== "CANCELLED"; i++)
  await new Promise((resolve) => setTimeout(resolve, 500));
assert.equal((await detail(ticket)).status, "CANCELLED");
assert.equal(await stock(), 100);
await call(
  "PATCH",
  "/tickets/" + ticket.id + "/status",
  { status: "CANCELLED", note: "Retry" },
  admin,
);
assert.equal(await stock(), 100);
console.log(
  "PASS drafts, roles, exact totals, versions, immutable approvals, supplements and once-only full refund",
);

async function until(check, message) {
  for (let i = 0; i < 50; i++) {
    try {
      if (await check()) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.fail(message);
}
const delayed = await prepare();
const delayedDraft = await call(
  "POST",
  "/quotes",
  { ticket_id: delayed.id, draft: true, items: [{ part_id: part.id, qty: 1 }] },
  reception,
  201,
);
compose("pause", "parts-service");
let intent;
try {
  // Call the coordinator from its service network: this is the timeout after public authorization.
  const result = JSON.parse(
    compose(
      "exec",
      "-T",
      "ticket-service",
      "node",
      "--input-type=module",
      "-e",
      `const r=await fetch('http://localhost:3005/internal/tickets/${delayed.id}/quote-command',{method:'POST',headers:{'content-type':'application/json','x-service-key':process.env.SERVICE_KEY},body:JSON.stringify({quote_id:${delayedDraft.id},command:'PUBLISH',expected_revision:1,actor_id:1,actor_role:'RECEPTION'})});console.log(JSON.stringify({status:r.status,data:await r.json()}));`,
    ),
  );
  assert.equal(result.status, 202);
  assert.equal((await detail(delayed)).quote_pending, true);
  intent = sql("ticket", "SELECT * FROM quote_intents WHERE ticket_id=?", [
    delayed.id,
  ])[0];
  await call(
    "PATCH",
    "/tickets/" + delayed.id + "/status",
    { status: "CANCELLED", note: "Must wait" },
    admin,
    409,
  );
  await call(
    "POST",
    "/tickets/" + delayed.id + "/assignment",
    { technician_id: tech.id },
    admin,
    409,
  );
  compose("restart", "ticket-service");
} finally {
  compose("unpause", "parts-service");
}
await until(
  async () => !(await detail(delayed)).quote_pending,
  "Publication must recover after restart",
);
assert.equal((await detail(delayed)).status, "QUOTED");
await call(
  "PATCH",
  "/quotes/" + delayedDraft.id + "/approve",
  {},
  customerUser.token,
);
const replay = JSON.parse(
  compose(
    "exec",
    "-T",
    "parts-service",
    "node",
    "--input-type=module",
    "-e",
    `const r=await fetch('http://localhost:3007/internal/quotes/${delayedDraft.id}/apply',{method:'POST',headers:{'content-type':'application/json','x-service-key':process.env.SERVICE_KEY},body:${JSON.stringify(JSON.stringify(intent))}});console.log(JSON.stringify(await r.json()));`,
  ),
);
assert.equal(replay.status, "QUOTED");
assert.equal(
  (await call("GET", "/quotes/" + delayedDraft.id, undefined, admin)).status,
  "APPROVED",
);
assert.equal((await detail(delayed)).status, "APPROVED");
console.log(
  "PASS durable publication fence, coordinator restart and harmless late command replay",
);

await call(
  "PATCH",
  "/tickets/" + delayed.id + "/status",
  { status: "REPAIRING" },
  tech.token,
);
const expiring = await call(
  "POST",
  "/quotes",
  { ticket_id: delayed.id, draft: true, items: [{ part_id: part.id, qty: 2 }] },
  reception,
  201,
);
await call("POST", "/quotes/" + expiring.id + "/publish", {}, reception);
sql(
  "parts",
  "UPDATE quotes SET valid_until=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 MINUTE) WHERE id=?",
  [expiring.id],
);
await call(
  "PATCH",
  "/quotes/" + expiring.id + "/approve",
  {},
  customerUser.token,
  409,
);
const beforeExpiry = await stock();
compose("restart", "ticket-service");
await until(
  async () => (await detail(delayed)).status === "REPAIRING",
  "Expired supplement must resume repair",
);
assert.equal(
  (await call("GET", "/quotes/" + expiring.id, undefined, admin)).status,
  "EXPIRED",
);
assert.equal(await stock(), beforeExpiry);
assert.equal(
  (await call("GET", "/quotes/" + delayedDraft.id, undefined, admin)).status,
  "APPROVED",
);
const extending = await prepare();
const first = await call(
  "POST",
  "/quotes",
  { ticket_id: extending.id, items: [{ part_id: part.id, qty: 1 }] },
  reception,
  201,
);
const later = new Date(Date.now() + 14 * 86400000).toISOString();
const extended = await call(
  "POST",
  "/quotes",
  {
    ticket_id: extending.id,
    request_key: randomUUID(),
    items: [{ part_id: part.id, qty: 1 }],
    valid_until: later,
    discount: 100,
    tax: 100,
  },
  reception,
  201,
);
assert.notEqual(first.id, extended.id);
assert.equal(extended.discount, 100);
assert.equal(extended.version, 2);
assert(
  Date.parse(extended.valid_until.replace(" ", "T") + "Z") >
    Date.parse(first.valid_until.replace(" ", "T") + "Z"),
);
const stale = await prepare();
const staleDraft = await call(
  "POST",
  "/quotes",
  { ticket_id: stale.id, draft: true, items: [] },
  tech.token,
  201,
);
await call(
  "PATCH",
  "/quotes/" + staleDraft.id,
  { items: [], draft_revision: 1 },
  tech.token,
);
await call(
  "POST",
  "/quotes/" + staleDraft.id + "/publish",
  { draft_revision: 1 },
  reception,
  409,
);
assert.equal((await detail(stale)).status, "DIAGNOSING");
console.log(
  "PASS supplement expiry, explicit revision keys, deadline extension and stale publication protection",
);

const uiTicket = await prepare();
writeFileSync(
  ".local-data/quote-test-fixtures.json",
  JSON.stringify({ ticket: uiTicket, tech, customerUser, part }, null, 2),
);
console.log("PASS quote UI fixtures ready");
