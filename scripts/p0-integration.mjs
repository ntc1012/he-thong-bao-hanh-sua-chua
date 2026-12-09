import assert from 'node:assert/strict';
import {loginForTest} from './test-login.mjs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

assert.equal(process.env.ALLOW_TEST_DATA, '1');
assert.equal(process.env.COMPOSE_PROJECT_NAME, 'repair-system-p0-test');
assert.equal(process.env.API_BASE_URL, 'http://127.0.0.1:18080');
const base = process.env.API_BASE_URL + '/api';
const docker = 'C:/Users/Admin/AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe';
const composeArgs = ['compose', '--env-file', '.local-data/p0-test.env', '-p', 'repair-system-p0-test'];
const compose = (...args) => execFileSync(docker, [...composeArgs, ...args], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
function sql(service, query, params = []) {
  const code = `import mysql from 'mysql2/promise';const db=await mysql.createConnection({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD,dateStrings:true});const [rows]=await db.execute(${JSON.stringify(query)},${JSON.stringify(params)});console.log(JSON.stringify(rows));await db.end();`;
  return JSON.parse(compose('exec', '-T', service + '-service', 'node', '--input-type=module', '-e', code));
}
async function call(method, path, body, token, expected = 200) {
  const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const data = response.status === 204 ? null : await response.json();
  assert((Array.isArray(expected) ? expected : [expected]).includes(response.status), method + ' ' + path + ': ' + response.status + ' ' + data?.error);
  return data;
}
const login = async (username, password) => (await call('POST', '/auth/login', { username, password })).token;
async function until(check, message) {
  for (let attempt = 0; attempt < 40; attempt++) {
    try { if (await check()) return; } catch (error) { if (attempt === 39) throw error; }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.fail(message);
}
const unique = randomUUID().slice(0, 8);
const admin = await login('admin', process.env.ADMIN_PASSWORD);
const reception = await login('reception', process.env.RECEPTION_PASSWORD);
async function account(role, name) {
  const username = 'p0_' + name + '_' + unique, password = randomUUID();
  const user = await call('POST', '/auth/users', { username, password, role }, admin, 201);
  const credentials={username,password};
  const token=await loginForTest(process.env.API_BASE_URL,credentials);
  return { ...user, ...credentials, token };
}
const tech = await account('TECHNICIAN', 'first'), other = await account('TECHNICIAN', 'second'), owner = await account('CUSTOMER', 'owner');
const customer = await call('POST', '/customers', { name: 'P0 isolated ' + unique, phone: '0900000000' }, admin, 201);
await call('POST', '/customer-accounts', { user_id: owner.id, customer_id: customer.id }, admin, 201);
const part = await call('POST', '/parts', { name: 'P0 isolated component ' + unique, price: 120000, stock: 100 }, admin, 201);
const stock = async () => (await call('GET', '/parts', undefined, admin)).find((row) => row.id === part.id).stock;
const ticketData = async (ticket) => call('GET', '/tickets/' + ticket.id, undefined, admin);
async function prepare(desired) {
  const device = await call('POST', '/devices', { customer_id: customer.id, name: 'P0 device', brand: 'P0 isolated', serial: randomUUID(), purchase_date: '2020-01-01' }, admin, 201);
  const ticket = await call('POST', '/tickets', { customer_id: customer.id, device_id: device.id, issue: 'P0 isolated integration' }, admin, 201);
  await call('POST', '/assignments', { ticket_id: ticket.id, technician_id: tech.id }, admin, 201);
  if (desired === 'RECEIVED') return ticket;
  await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'DIAGNOSING' }, tech.token);
  if (desired === 'DIAGNOSING') return ticket;
  const quote = await call('POST', '/quotes', { ticket_id: ticket.id, items: [{ part_id: part.id, qty: 2 }] }, reception, 201);
  ticket.quote = quote;
  if (desired === 'QUOTED') return ticket;
  await call('PATCH', '/quotes/' + quote.id + (desired === 'REJECTED' ? '/reject' : '/approve'), {}, owner.token);
  if (['APPROVED', 'REJECTED'].includes(desired)) return ticket;
  await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'REPAIRING' }, tech.token);
  if (desired === 'REPAIRING') return ticket;
  await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'DONE' }, tech.token);
  if (desired === 'DELIVERED') await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'DELIVERED' }, admin);
  return ticket;
}
const cancel = async (ticket, token = reception, note = 'Khách yêu cầu ngừng sửa chữa.') => {
  for(let attempt=0;attempt<30;attempt++){
    const result=await call('PATCH','/tickets/'+ticket.id+'/status',{status:'CANCELLED',note},token,[200,202,409]);
    if(result.error!=='TICKET_BUSY')return result;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.fail('Cancellation must proceed after the pending quote command');
};
const cancelled = async (ticket) => until(async () => (await ticketData(ticket)).status === 'CANCELLED', 'Cancellation must finish');

for (const status of ['RECEIVED', 'DIAGNOSING', 'QUOTED', 'APPROVED', 'REPAIRING', 'REJECTED']) {
  const before = await stock(), ticket = await prepare(status);
  await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'CANCELLED', note: ' ' }, admin, 400);
  await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'CANCELLED', note: 'No permission' }, tech.token, 403);
  await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'CANCELLED', note: 'No permission' }, owner.token, 403);
  await Promise.all([cancel(ticket), cancel(ticket)]);
  await cancelled(ticket);
  await cancel(ticket);
  assert.equal(await stock(), before, 'Stock must return to its pre-ticket level');
  const history = await call('GET', '/tickets/' + ticket.id + '/history', undefined, admin);
  assert.equal(history.filter((row) => row.to_status === 'CANCELLING').length, 1);
  assert.equal(history.filter((row) => row.to_status === 'CANCELLED').length, 1);
  if (ticket.quote) {
    const quote = await call('GET', '/quotes/' + ticket.quote.id, undefined, admin);
    assert.equal(quote.status, 'CANCELLED');
    await call('PATCH', '/quotes/' + quote.id + '/approve', {}, owner.token, 409);
    const returns = sql('parts', "SELECT * FROM stock_movements WHERE ref_id=? AND type='RETURN'", [quote.id]);
    assert.equal(returns.length, ['APPROVED', 'REPAIRING'].includes(status) ? 1 : 0);
  }
  console.log('PASS cancel with role checks, mandatory reason and once-only stock return:', status);
}
for (const status of ['DONE', 'DELIVERED']) {
  const ticket = await prepare(status);
  await call('PATCH', '/tickets/' + ticket.id + '/status', { status: 'CANCELLED', note: 'Invalid' }, admin, 409);
  assert.equal((await ticketData(ticket)).status, status);
}
console.log('PASS completed tickets cannot be cancelled');

for (let attempt = 0; attempt < 3; attempt++) {
  const before = await stock(), ticket = await prepare('QUOTED');
  await Promise.all([call('PATCH', '/quotes/' + ticket.quote.id + '/approve', {}, owner.token, [200, 409]), cancel(ticket)]);
  await cancelled(ticket);
  assert.equal(await stock(), before);
  assert.equal((await call('GET', '/quotes/' + ticket.quote.id, undefined, admin)).status, 'CANCELLED');
}
console.log('PASS concurrent customer approval and cancellation');
for (let attempt = 0; attempt < 3; attempt++) {
  const before = await stock(), ticket = await prepare('DIAGNOSING');
  await Promise.all([call('POST', '/quotes', { ticket_id: ticket.id, items: [{ part_id: part.id, qty: 2 }] }, admin, [201, 409]), cancel(ticket)]);
  await cancelled(ticket);
  assert.equal(await stock(), before);
  const quotes = await call('GET', '/quotes?ticketId=' + ticket.id, undefined, admin);
  assert(quotes.every((quote) => quote.status === 'CANCELLED'));
  await call('POST', '/quotes', { ticket_id: ticket.id, items: [{ part_id: part.id, qty: 2 }] }, admin, 409);
}
console.log('PASS concurrent quote creation and cancellation, including no-quote tombstone');

for (const status of ['QUOTED', 'APPROVED', 'REPAIRING']) {
  const ticket = await prepare(status);
  await call('POST', '/assignments', { ticket_id: ticket.id, technician_id: other.id }, reception, 400);
  await call('POST', '/assignments', { ticket_id: ticket.id, technician_id: other.id, reason: 'Chuyển ca để xử lý liên tục.' }, reception, 201);
  await call('POST', '/assignments', { ticket_id: ticket.id, technician_id: other.id }, reception, 201);
  const assignment = await call('GET', '/assignments/' + ticket.id, undefined, admin);
  assert.equal(assignment.technician_id, other.id);
  assert.equal(assignment.history.length, 2);
  assert.equal(assignment.history[0].from_technician_id, tech.id);
  assert.equal(assignment.history[0].assigned_by_username, 'reception');
  assert.equal(assignment.history[0].reason, 'Chuyển ca để xử lý liên tục.');
  await call('GET', '/tickets/' + ticket.id, undefined, tech.token, 403);
  await call('POST', '/progress', { ticket_id: ticket.id, note: 'Former technician' }, tech.token, 403);
  await call('GET', '/tickets/' + ticket.id, undefined, other.token);
  if (status === 'REPAIRING') await call('POST', '/progress', { ticket_id: ticket.id, note: 'Đã tiếp nhận bàn giao công việc.' }, other.token, 201);
}
console.log('PASS reassignment during quotation, approval and repair, audit history and former technician access');
const race = await prepare('REPAIRING');
const [assignmentResult, finishResult] = await Promise.all([
  fetch(base + '/assignments', { method: 'POST', headers: { authorization: 'Bearer ' + admin, 'content-type': 'application/json' }, body: JSON.stringify({ ticket_id: race.id, technician_id: other.id, reason: 'Bàn giao giữa ca.' }) }),
  fetch(base + '/tickets/' + race.id + '/status', { method: 'PATCH', headers: { authorization: 'Bearer ' + tech.token, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'DONE' }) }),
]);
assert(!([200, 201].includes(assignmentResult.status) && finishResult.status === 200), 'Old technician and reassignment must not both commit');
assert([201, 409].includes(assignmentResult.status));
assert([200, 403, 409].includes(finishResult.status));
console.log('PASS reassignment serializes with technician state changes');

const delayed = await prepare('REPAIRING');
compose('pause', 'technician-service');
let pendingAssignment;
try {
  await call('POST', '/tickets/' + delayed.id + '/assignment', { technician_id: other.id, reason: 'Bàn giao trong khi dịch vụ chậm.' }, admin, 202);
  assert.equal((await ticketData(delayed)).assignment_pending, true);
  pendingAssignment = sql('ticket', 'SELECT * FROM assignment_intents WHERE ticket_id=?', [delayed.id])[0];
  await call('PATCH', '/tickets/' + delayed.id + '/status', { status: 'CANCELLED', note: 'Wait for handover' }, admin, 409);
  await call('POST', '/tickets/' + delayed.id + '/assignment', { technician_id: tech.id, reason: 'Competing assignment' }, admin, 409);
  compose('restart', 'ticket-service');
} finally { compose('unpause', 'technician-service'); }
await until(async () => !(await ticketData(delayed)).assignment_pending, 'Handover must recover after coordinator restart');
assert.equal((await call('GET', '/assignments/' + delayed.id, undefined, admin)).technician_id, other.id);
await call('POST', '/assignments', { ticket_id: delayed.id, technician_id: tech.id, reason: 'Bàn giao lại sau khi dịch vụ hồi phục.' }, admin, 201);
await call('PATCH', '/tickets/' + delayed.id + '/status', { status: 'DONE' }, tech.token);
const replay = { operation_id: pendingAssignment.operation_id, ticket_id: delayed.id, technician_id: other.id, reason: pendingAssignment.reason, assigned_by: pendingAssignment.requested_by, assigned_by_username: pendingAssignment.requested_by_username };
const replayCode = `const r=await fetch(process.env.TECHNICIAN_URL+'/internal/assignments',{method:'POST',headers:{'content-type':'application/json','x-service-key':process.env.SERVICE_KEY},body:JSON.stringify(${JSON.stringify(replay)})});if(!r.ok)process.exit(1);console.log('Delayed operation replayed');`;
compose('exec', '-T', 'ticket-service', 'node', '--input-type=module', '-e', replayCode);
const finalAssignment = await call('GET', '/assignments/' + delayed.id, undefined, admin);
assert.equal(finalAssignment.technician_id, tech.id);
assert.equal(finalAssignment.history.length, 3);
assert.equal((await ticketData(delayed)).status, 'DONE');
console.log('PASS assignment timeout, durable fence, coordinator restart and late replay after another assignment');

const legacyBefore = await stock(), legacy = await prepare('APPROVED');
sql('parts', "DELETE FROM stock_movements WHERE ref_type='QUOTE' AND ref_id=?", [legacy.quote.id]);
sql('parts', 'DELETE FROM quote_ticket_state WHERE ticket_id=?', [legacy.id]);
await cancel(legacy); await cancelled(legacy);
assert.equal(await stock(), legacyBefore);
console.log('PASS cancellation of an approved legacy quote without existing ledger or operation marker');

const beforeOutage = await stock(), interrupted = await prepare('APPROVED');
compose('stop', 'parts-service');
try {
  assert.equal((await cancel(interrupted)).status, 'CANCELLING');
  await call('PATCH', '/tickets/' + interrupted.id + '/status', { status: 'REPAIRING' }, tech.token, 409);
  compose('restart', 'ticket-service');
} finally { compose('start', 'parts-service'); }
await cancelled(interrupted);
assert.equal(await stock(), beforeOutage);
console.log('PASS persisted cancellation resumes after parts outage and ticket-service restart');

const expired = await prepare('QUOTED'), valid = await prepare('QUOTED');
sql('parts',"UPDATE quotes SET valid_until=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 DAY) WHERE id=?",[expired.quote.id]);
sql('ticket', "UPDATE ticket_history SET changed_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 DAY) WHERE ticket_id=? AND to_status='QUOTED'", [expired.id]);
compose('restart', 'ticket-service');
await cancelled(expired);
assert.equal((await ticketData(valid)).status, 'QUOTED');
const expiryHistory = await call('GET', '/tickets/' + expired.id + '/history', undefined, admin);
assert.equal(expiryHistory.at(-1).changed_by, null);
assert.match(expiryHistory.at(-1).note, /quá hạn/);
console.log('PASS automatic quote expiration with system actor, valid quote retained');

for (const decision of ['APPROVED', 'REJECTED']) {
  const before = await stock(), unsynced = await prepare('QUOTED');
  // Simulate the committed parts state left by a failure before HTTP ticket synchronization.
  if (decision === 'APPROVED') sql('parts', 'UPDATE parts SET stock=stock-2 WHERE id=?', [part.id]);
  sql('parts', 'UPDATE quotes SET status=? WHERE id=?', [decision, unsynced.quote.id]);
  sql('ticket', "UPDATE ticket_history SET changed_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 10 DAY) WHERE ticket_id=? AND to_status='QUOTED'", [unsynced.id]);
  compose('restart', 'ticket-service');
  await until(async () => (await ticketData(unsynced)).status === decision, 'Expiry must reconcile the persisted customer decision');
  assert.equal((await call('GET', '/quotes/' + unsynced.quote.id, undefined, admin)).status, decision);
  assert.equal(await stock(), before - (decision === 'APPROVED' ? 2 : 0));
  assert.equal(sql('parts', "SELECT COUNT(*) AS count FROM stock_movements WHERE ref_id=? AND type='RETURN'", [unsynced.quote.id])[0].count, 0);
  assert.equal(sql('ticket', 'SELECT outcome FROM cancellation_intents WHERE ticket_id=?', [unsynced.id])[0].outcome, 'NOT_EXPIRED');
  await cancel(unsynced); await cancelled(unsynced);
  assert.equal(await stock(), before);
}
console.log('PASS expiry preserves committed approvals/rejections after failed synchronization, then allows explicit cancellation');

const uiTicket = await prepare('REPAIRING');
writeFileSync('.local-data/p0-test-fixtures.json', JSON.stringify({ tech, other, owner, uiTicket, part, customer }, null, 2));
console.log('PASS P0 integration complete in isolated Docker project only.');
