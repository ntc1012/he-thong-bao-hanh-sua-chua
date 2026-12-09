import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { loginForTest } from "./test-login.mjs";
assert.equal(process.env.ALLOW_TEST_DATA, "1");
assert.equal(process.env.COMPOSE_PROJECT_NAME, "repair-system-p0-test");
assert.equal(process.env.API_BASE_URL, "http://127.0.0.1:18080");
const base = process.env.API_BASE_URL;
async function call(method, path, body, token, expected = 200) {
  const r = await fetch(base + "/api" + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  assert(
    [expected].flat().includes(r.status),
    method + " " + path + ": " + r.status + " " + data.error,
  );
  return data;
}
const admin = await loginForTest(base, {
  username: "admin",
  password: process.env.ADMIN_PASSWORD,
});
const reception = await loginForTest(base, {
  username: "reception",
  password: process.env.RECEPTION_PASSWORD,
});
const suffix = randomUUID().slice(0, 8);
async function account(role) {
  const credentials = {
    username: "stock_" + role.toLowerCase() + "_" + suffix,
    password: randomUUID(),
  };
  const user = await call(
    "POST",
    "/auth/users",
    { ...credentials, role },
    admin,
    201,
  );
  const token = await loginForTest(base, credentials);
  return { ...user, ...credentials, token };
}
const tech = await account("TECHNICIAN"),
  owner = await account("CUSTOMER");
const supplier = await call(
  "POST",
  "/suppliers",
  {
    name: "Nhà cung cấp " + suffix,
    phone: "0900000000",
    email: "supplier@example.test",
    address: "Kho giao hàng",
    operation_id: randomUUID(),
  },
  admin,
  201,
);
assert.equal(supplier.version, 1);
const create = {
  name: "Màn hình " + suffix,
  sku: "MH-" + suffix.toUpperCase(),
  price: 100000,
  cost_price: 50000,
  stock: 10,
  low_stock_threshold: 2,
  supplier_id: supplier.id,
  operation_id: randomUUID(),
};
let part = await call("POST", "/parts", create, admin, 201);
assert.equal(part.sku, create.sku);
assert.equal((await call("POST", "/parts", create, admin)).id, part.id);
await call(
  "POST",
  "/parts",
  { ...create, operation_id: randomUUID() },
  admin,
  409,
);
await call(
  "POST",
  "/parts",
  { ...create, operation_id: create.operation_id, name: "Changed retry" },
  admin,
  409,
);
const read = async () =>
  (await call("GET", "/parts?includeArchived=1", undefined, admin)).find(
    (row) => row.id === part.id,
  );
const movement = (body, token = admin, status = 201) =>
  call("POST", "/parts/" + part.id + "/stock-movements", body, token, status);
const inbound = {
  type: "IN",
  qty: 5,
  reason: "Nhập hàng theo phiếu NCC",
  supplier_id: supplier.id,
  unit_cost: 40000,
  operation_id: randomUUID(),
};
await Promise.all([
  movement(inbound, admin, [200, 201]),
  movement(inbound, admin, [200, 201]),
]);
assert.equal((await read()).stock, 15);
await movement({ ...inbound, qty: 6 }, admin, 409);
await movement({
  type: "OUT",
  qty: 3,
  reason: "Xuất điều chuyển kho",
  operation_id: randomUUID(),
});
part = await read();
assert.equal(part.stock, 12);
const counted = {
  type: "COUNT",
  counted_stock: 9,
  stock_version: part.stock_version,
  reason: "Kiểm kê cuối ca, lệch ba linh kiện",
  operation_id: randomUUID(),
};
await movement(counted);
await movement(counted, admin, 200);
await movement({ ...counted, operation_id: randomUUID() }, admin, 409);
part = await read();
assert.equal(part.stock, 9);
assert.equal(
  part.cost_price,
  50000,
  "Receipt cost does not silently rewrite catalog reference cost",
);
for (const body of [
  { type: "OUT", qty: 999 },
  { type: "IN", qty: -1 },
  { type: "COUNT", counted_stock: -1, stock_version: part.stock_version },
])
  await movement(
    { ...body, reason: "Invalid", operation_id: randomUUID() },
    admin,
    body.qty === 999 ? 409 : 400,
  );
await movement(
  { ...inbound, operation_id: randomUUID(), reason: " " },
  admin,
  400,
);
await movement({ ...inbound, operation_id: undefined }, admin, 400);
for (const token of [reception, tech.token, owner.token]) {
  await movement({ ...inbound, operation_id: randomUUID() }, token, 403);
  await call(
    "PATCH",
    "/parts/" + part.id,
    { version: part.version, price: 1 },
    token,
    403,
  );
  await call("GET", "/suppliers", undefined, token, 403);
  await call(
    "GET",
    "/parts/" + part.id + "/stock-movements",
    undefined,
    token,
    403,
  );
}
const publicPart = (await call("GET", "/parts", undefined, tech.token)).find(
  (row) => row.id === part.id,
);
assert(
  !Object.hasOwn(publicPart, "cost_price") &&
    !Object.hasOwn(publicPart, "supplier_id"),
);
await call("GET", "/parts?includeArchived=1", undefined, tech.token, 403);
part = await call(
  "PATCH",
  "/parts/" + part.id,
  {
    version: part.version,
    price: 120000,
    cost_price: 55000,
    low_stock_threshold: 10,
  },
  admin,
);
assert.equal(part.low_stock, true);
await call(
  "PATCH",
  "/parts/" + part.id,
  { version: part.version - 1, price: 1 },
  admin,
  409,
);
await call(
  "PATCH",
  "/parts/" + part.id,
  { version: part.version, stock: 500 },
  admin,
  400,
);
const history = await call(
  "GET",
  "/parts/" + part.id + "/stock-movements?limit=2",
  undefined,
  admin,
);
assert.equal(history.items.length, 2);
assert(history.next_before);
const older = await call(
  "GET",
  "/parts/" +
    part.id +
    "/stock-movements?limit=2&before=" +
    history.next_before,
  undefined,
  admin,
);
assert(
  older.items.every(
    (row) => !history.items.some((other) => other.id === row.id),
  ),
);
const all = [...history.items, ...older.items];
assert.equal(all.filter((row) => row.type === "IN").length, 1);
assert.deepEqual(
  all.find((row) => row.type === "COUNT") &&
    (({ stock_before, stock_after, delta }) => ({
      stock_before,
      stock_after,
      delta,
    }))(all.find((row) => row.type === "COUNT")),
  { stock_before: 12, stock_after: 9, delta: -3 },
);
assert.equal(all.find((row) => row.type === "IN").unit_cost, 40000);
assert.equal(all.find((row) => row.type === "IN").supplier_name, supplier.name);
assert(all.every((row) => row.created_by && row.actor_username));
console.log(
  "PASS inventory creation, SKU uniqueness, suppliers, role privacy, idempotent movements, optimistic counts and paged ledger",
);

const unknownCost=await call('POST','/parts',{name:'Unknown receipt cost '+suffix,price:100000,cost_price:50000,stock:0},admin,201);
await call('POST','/parts/'+unknownCost.id+'/stock-movements',{type:'IN',qty:1,unit_cost:null,reason:'Receipt without confirmed invoice cost',operation_id:randomUUID()},admin,201);
const unknownHistory=await call('GET','/parts/'+unknownCost.id+'/stock-movements',undefined,admin);
assert.equal(unknownHistory.items[0].unit_cost,null,'An unknown receipt cost must not become a made-up purchase cost');
const customer = await call(
  "POST",
  "/customers",
  { name: "Khách kho " + suffix, phone: "0900000000" },
  admin,
  201,
);
await call(
  "POST",
  "/customer-accounts",
  { user_id: owner.id, customer_id: customer.id },
  admin,
  201,
);
async function ticket() {
  const device = await call(
    "POST",
    "/devices",
    {
      customer_id: customer.id,
      name: "Thiết bị kho",
      brand: "Stock test",
      serial: randomUUID(),
      purchase_date: "2020-01-01",
    },
    admin,
    201,
  );
  const t = await call(
    "POST",
    "/tickets",
    {
      customer_id: customer.id,
      device_id: device.id,
      issue: "Kiểm tra liên kết kho và báo giá",
    },
    admin,
    201,
  );
  await call(
    "POST",
    "/tickets/" + t.id + "/assignment",
    { technician_id: tech.id },
    admin,
    201,
  );
  await call(
    "PATCH",
    "/tickets/" + t.id + "/status",
    { status: "DIAGNOSING" },
    tech.token,
  );
  return t;
}
const t = await ticket();
const quote = await call(
  "POST",
  "/quotes",
  { ticket_id: t.id, items: [{ part_id: part.id, qty: 1 }] },
  reception,
  201,
);
part = await call(
  "PATCH",
  "/parts/" + part.id,
  { version: part.version, price: 150000, archived: true },
  admin,
);
assert(
  !(await call("GET", "/parts", undefined, tech.token)).some(
    (row) => row.id === part.id,
  ),
);
assert.equal(
  (await call("GET", "/quotes/" + quote.id, undefined, admin)).items[0].price,
  120000,
);
const otherTicket = await ticket();
await call(
  "POST",
  "/quotes",
  {
    ticket_id: otherTicket.id,
    draft: true,
    items: [{ part_id: part.id, qty: 1 }],
  },
  tech.token,
  409,
);
await call("PATCH", "/quotes/" + quote.id + "/approve", {}, owner.token);
assert.equal(
  (await read()).stock,
  8,
  "Existing published quote remains fulfillable after archive",
);
await call(
  "PATCH",
  "/tickets/" + t.id + "/status",
  { status: "CANCELLED", note: "Hoàn linh kiện đã duyệt" },
  admin,
  [200, 202],
);
for (let i = 0; i < 30 && (await read()).stock !== 9; i++)
  await new Promise((resolve) => setTimeout(resolve, 500));
assert.equal((await read()).stock, 9);
const auto = await call(
  "GET",
  "/parts/" + part.id + "/stock-movements?limit=10",
  undefined,
  admin,
);
assert.deepEqual(
  auto.items.filter((row) => row.ref_type === "QUOTE").map((row) => row.delta),
  [1, -1],
);
part = await call(
  "PATCH",
  "/parts/" + part.id,
  { version: part.version, archived: false },
  admin,
);
const draft = await call(
  "POST",
  "/quotes",
  {
    ticket_id: otherTicket.id,
    draft: true,
    items: [{ part_id: part.id, qty: 1 }],
  },
  tech.token,
  201,
);
part = await call(
  "PATCH",
  "/parts/" + part.id,
  { version: part.version, archived: true },
  admin,
);
await call("POST", "/quotes/" + draft.id + "/publish", {}, admin, 409);
const archivedSupplier = await call(
  "PATCH",
  "/suppliers/" + supplier.id,
  { version: supplier.version, archived: true },
  admin,
);
assert.equal(archivedSupplier.archived, true);
await call(
  "PATCH",
  "/suppliers/" + supplier.id,
  { version: supplier.version, name: "stale" },
  admin,
  409,
);
await movement({ ...inbound, operation_id: randomUUID() }, admin, 409);
console.log(
  "PASS immutable quoted prices, archive rules, quote stock deduction/refund and supplier archive",
);
const racePart = await call(
  "POST",
  "/parts",
  { name: "Stock race " + suffix, price: 100000, stock: 5 },
  admin,
  201,
);
const balance = async (id) =>
  (await call("GET", "/parts?includeArchived=1", undefined, admin)).find(
    (row) => row.id === id,
  );
const raceTicket = await ticket();
const raceQuote = await call(
  "POST",
  "/quotes",
  { ticket_id: raceTicket.id, items: [{ part_id: racePart.id, qty: 2 }] },
  reception,
  201,
);
await Promise.all([
  call(
    "POST",
    "/parts/" + racePart.id + "/stock-movements",
    {
      type: "COUNT",
      counted_stock: 5,
      stock_version: racePart.stock_version,
      reason: "Concurrent count",
      operation_id: randomUUID(),
    },
    admin,
    [201, 409],
  ),
  call("PATCH", "/quotes/" + raceQuote.id + "/approve", {}, owner.token),
]);
assert.equal((await balance(racePart.id)).stock, 3);
await call(
  "PATCH",
  "/tickets/" + raceTicket.id + "/status",
  { status: "CANCELLED", note: "Return after concurrent count" },
  admin,
  [200, 202],
);
for (let i = 0; i < 30 && (await balance(racePart.id)).stock !== 5; i++)
  await new Promise((resolve) => setTimeout(resolve, 500));
assert.equal((await balance(racePart.id)).stock, 5);
await call(
  "POST",
  "/parts/" + racePart.id + "/stock-movements",
  {
    type: "COUNT",
    counted_stock: 5,
    stock_version: racePart.stock_version,
    reason: "ABA stale count",
    operation_id: randomUUID(),
  },
  admin,
  409,
);
const lastPart = await call(
  "POST",
  "/parts",
  { name: "Last item race " + suffix, price: 100000, stock: 1 },
  admin,
  201,
);
const lastTicket = await ticket();
const lastQuote = await call(
  "POST",
  "/quotes",
  { ticket_id: lastTicket.id, items: [{ part_id: lastPart.id, qty: 1 }] },
  reception,
  201,
);
const outcomes = await Promise.all([
  call(
    "POST",
    "/parts/" + lastPart.id + "/stock-movements",
    {
      type: "OUT",
      qty: 1,
      reason: "Manual issue racing quote",
      operation_id: randomUUID(),
    },
    admin,
    [201, 409],
  ),
  call(
    "PATCH",
    "/quotes/" + lastQuote.id + "/approve",
    {},
    owner.token,
    [200, 409],
  ),
]);
assert.equal(outcomes.filter((row) => !row.error).length, 1);
assert.equal((await balance(lastPart.id)).stock, 0);
console.log(
  "PASS counts serialize with quote approval/refund and manual issues cannot oversell the last item",
);
const boundary = await call(
  "POST",
  "/parts",
  { name: "Stock bound " + suffix, price: 1, stock: 1 },
  admin,
  201,
);
const boundaryTicket = await ticket();
const boundaryQuote = await call(
  "POST",
  "/quotes",
  { ticket_id: boundaryTicket.id, items: [{ part_id: boundary.id, qty: 1 }] },
  reception,
  201,
);
await call(
  "PATCH",
  "/quotes/" + boundaryQuote.id + "/approve",
  {},
  owner.token,
);
const boundaryCurrent = await balance(boundary.id);
await call(
  "POST",
  "/parts/" + boundary.id + "/stock-movements",
  {
    type: "COUNT",
    counted_stock: 1000000000,
    stock_version: boundaryCurrent.stock_version,
    reason: "Upper count boundary",
    operation_id: randomUUID(),
  },
  admin,
  201,
);
await call(
  "POST",
  "/parts/" + boundary.id + "/stock-movements",
  {
    type: "IN",
    qty: 1,
    reason: "Receipt after large count",
    operation_id: randomUUID(),
  },
  admin,
  201,
);
await call(
  "PATCH",
  "/tickets/" + boundaryTicket.id + "/status",
  { status: "CANCELLED", note: "Refund at stock boundary" },
  admin,
  [200, 202],
);
for (
  let i = 0;
  i < 30 && (await balance(boundary.id)).stock !== 1000000002;
  i++
)
  await new Promise((resolve) => setTimeout(resolve, 500));
assert.equal((await balance(boundary.id)).stock, 1000000002);
console.log(
  "PASS receipts and quote refunds remain valid with large stock balances",
);
const uiPart = await call(
  "POST",
  "/parts",
  {
    name: "Linh kiện UI kho " + suffix,
    sku: "UI-" + suffix.toUpperCase(),
    price: 120000,
    cost_price: 50000,
    stock: 4,
    low_stock_threshold: 5,
    operation_id: randomUUID(),
  },
  admin,
  201,
);
writeFileSync(
  ".local-data/inventory-test-fixtures.json",
  JSON.stringify({ part: uiPart, suffix }, null, 2),
);
console.log("PASS isolated inventory integration and UI fixture ready");
