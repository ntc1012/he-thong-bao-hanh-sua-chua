import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';

const docker = 'C:/Users/Admin/AppData/Local/Programs/DockerDesktop/resources/bin/docker.exe';
const services = ['auth', 'customer', 'device', 'warranty', 'ticket', 'technician', 'parts', 'notification'];
function compose(...args) {
  return execFileSync(docker, ['compose', ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}
function database(service, statements) {
  const code = `
    import mysql from 'mysql2/promise';
    const chunks=[]; for await (const chunk of process.stdin) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString());
    const db=await mysql.createConnection({host:process.env.DB_HOST,user:process.env.DB_USER || '${service}',database:process.env.DB_NAME || '${service}_db',password:process.env.DB_PASSWORD,dateStrings:true});
    try {
      if(input===null) {
        const [tables]=await db.query('SHOW TABLES'); const result={};
        for(const row of tables) { const table=Object.values(row)[0]; if(!/^[a-z_]+$/.test(table))throw Error('Invalid table'); [result[table]]=await db.query('SELECT * FROM '+table); }
        console.log(JSON.stringify(result));
      } else {
        await db.beginTransaction(); const results=[];
        for(const [sql,params=[]] of input) { const [result]=await db.execute(sql,params); results.push(result); }
        await db.commit(); console.log(JSON.stringify(results));
      }
    } catch(error) { await db.rollback(); console.error(error.code || error.message); process.exitCode=1; }
    finally { await db.end(); }
  `;
  const output = execFileSync(docker, ['compose', 'run', '--rm', '-T', '--no-deps', service + '-service', 'node', '--input-type=module', '-e', code], {
    input: JSON.stringify(statements), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(output);
}
function snapshot() {
  const data = Object.fromEntries(services.map((service) => [service, database(service, null)]));
  mkdirSync('.local-data', { recursive: true });
  const path = '.local-data/backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
  writeFileSync(path, JSON.stringify(data, null, 2), { flag: 'wx' });
  console.log('Backup saved:', path);
  return data;
}

const fixtureUser = (name) => /^(?:(?:test|tech|other|owner|worker|stranger)_[a-f0-9-]{36}|ui_(?:tech|owner)_[a-f0-9]{8}|(?:form|signup)_[a-f0-9]{8})$/.test(name);
const fixtureCustomer = (row) => (
  ['Updated', 'Smoke test', 'Week 3 test', 'Technician test', 'Quote test', 'Other owner', 'Notification recovery'].includes(row.name) && ['0900000000', '0900000001'].includes(row.phone)
) || /^(?:Khách UI|Hồ sơ|Khác|Đã sửa|Tạo từ danh bạ) [a-f0-9]{8}$/.test(row.name);
const fixtureIssue = (issue) => ['Test', 'Diagnosis test', 'Faulty connector', 'Notification offline', 'Máy không lên nguồn · kiểm thử giao diện'].includes(issue) || /^(?:Không lên nguồn|Tái kiểm tra) [a-f0-9]{8}$/.test(issue);
function planCleanup(data) {
  const customerIds = new Set(data.customer.customers.filter(fixtureCustomer).map((row) => row.id));
  const tickets = data.ticket.tickets.filter((row) => customerIds.has(row.customer_id) && fixtureIssue(row.issue)).map((row) => row.id);
  const ticketIds = new Set(tickets), keptTickets = data.ticket.tickets.filter((row) => !ticketIds.has(row.id));
  for (const row of keptTickets) customerIds.delete(row.customer_id);
  const devices = data.device.devices.filter((row) => customerIds.has(row.customer_id) && !keptTickets.some((ticket) => ticket.device_id === row.id)).map((row) => row.id);
  const users = data.auth.users.filter((row) => fixtureUser(row.username) && !data.customer.customer_accounts.some((link) => link.user_id === row.id && !customerIds.has(link.customer_id))).map((row) => row.id);
  for (const row of data.ticket.ticket_history) if (!ticketIds.has(row.ticket_id)) assert(!users.includes(row.changed_by), 'Retained history refers to fixture user');
  for (const row of [...data.technician.diagnoses, ...data.technician.progress_logs]) if (!ticketIds.has(row.ticket_id)) assert(!users.includes(row.created_by), 'Retained repair notes refer to fixture user');
  const quotes = data.parts.quotes.filter((row) => ticketIds.has(row.ticket_id)).map((row) => row.id);
  const parts = data.parts.parts.filter((row) => /^(?:(?:Connector|Empty stock) [a-f0-9-]{36}|Linh kiện UI [a-f0-9]{8})$/.test(row.name) && !data.parts.quote_items.some((item) => item.part_id === row.id && !quotes.includes(item.quote_id))).map((row) => row.id);
  const policies = data.warranty.warranty_policies.filter((row) => /^(?:Test-[a-f0-9-]{36}|Policy [a-f0-9]{8})$/.test(row.brand) && !data.device.devices.some((device) => device.brand === row.brand && !devices.includes(device.id))).map((row) => row.id);
  const reassign = data.technician.assignments.filter((row) => !ticketIds.has(row.ticket_id) && users.includes(row.technician_id)).map((row) => row.ticket_id);
  for (const id of reassign) assert(['RECEIVED', 'DIAGNOSING'].includes(keptTickets.find((row) => row.id === id).status), 'Do not reassign an active repair');
  return { customers: [...customerIds], devices, tickets, users, quotes, parts, policies, reassign };
}
function deletion(table, column, ids) {
  assert(/^[a-z_]+$/.test(table) && /^[a-z_]+$/.test(column));
  assert(ids.every((id) => Number.isSafeInteger(id) && id > 0));
  return ids.length ? [[`DELETE FROM ${table} WHERE ${column} IN (${ids.map(() => '?').join(',')})`, ids]] : [];
}
async function api(method, path, body, token) {
  const result = await fetch((process.env.API_BASE_URL || 'http://127.0.0.1:8080') + '/api' + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  const data = result.status === 204 ? null : await result.json();
  if(!result.ok)throw Object.assign(new Error(method + ' ' + path + ' failed with ' + result.status + ' ' + data?.error),{status:result.status});
  return data;
}
async function adminToken() {
  return (await api('POST', '/auth/login', { username: 'admin', password: process.env.ADMIN_PASSWORD })).token;
}
const accountPath = '.local-data/accounts.json';
async function prepareAccounts() {
  mkdirSync('.local-data', { recursive: true });
  const accounts = existsSync(accountPath) ? JSON.parse(readFileSync(accountPath, 'utf8')) : {};
  const token = await adminToken(), existing = await api('GET', '/auth/users', undefined, token);
  const definitions = [
    ['kt.nguyenminh', 'TECHNICIAN'], ['kt.tranquanghuy', 'TECHNICIAN'], ['kt.lehoangnam', 'TECHNICIAN'],
    ['kh.nguyenthimai', 'CUSTOMER'], ['kh.tranduchuy', 'CUSTOMER'], ['kh.lethuha', 'CUSTOMER'],
    ['kh.phamminhtuan', 'CUSTOMER'], ['kh.vongoclinh', 'CUSTOMER'], ['kh.dangquocbao', 'CUSTOMER'],
  ];
  for (const [username, role] of definitions) {
    if (accounts[username]?.id) continue;
    assert(!existing.some((user) => user.username === username), 'Existing account must not be overwritten: ' + username);
    const password = 'SuaMay!' + randomBytes(6).toString('hex');
    const user = await api('POST', '/auth/users', { username, password, role }, token);
    accounts[username] = { ...user, password };
    writeFileSync(accountPath, JSON.stringify(accounts, null, 2));
  }
  return accounts;
}
async function clean() {
  assert(!existsSync('.local-data/cleanup-complete.json'), 'Cleanup already completed; use --seed to continue if needed.');
  const accounts = await prepareAccounts();
  console.log('Brief maintenance: stopping application writers; databases remain running.');
  compose('stop', 'frontend', 'gateway', ...services.map((name) => name + '-service'));
  try {
    const data = snapshot(), plan = planCleanup(data);
    writeFileSync('.local-data/cleanup-plan.json', JSON.stringify(plan, null, 2));
    console.log('Removing fixture records:', Object.fromEntries(Object.entries(plan).map(([key, rows]) => [key, rows.length])));
    database('notification', deletion('notifications', 'ticket_id', plan.tickets));
    database('technician', [
      ...deletion('diagnoses', 'ticket_id', plan.tickets), ...deletion('progress_logs', 'ticket_id', plan.tickets), ...deletion('assignments', 'ticket_id', plan.tickets),
      ...plan.reassign.map((id) => ['UPDATE assignments SET technician_id=?,assigned_at=CURRENT_TIMESTAMP WHERE ticket_id=?', [accounts['kt.nguyenminh'].id, id]]),
    ]);
    database('parts', [...deletion('quote_items', 'quote_id', plan.quotes), ...deletion('quotes', 'id', plan.quotes), ...deletion('parts', 'id', plan.parts)]);
    database('ticket', [...deletion('notification_outbox', 'ticket_id', plan.tickets), ...deletion('ticket_history', 'ticket_id', plan.tickets), ...deletion('tickets', 'id', plan.tickets)]);
    database('warranty', [...deletion('warranty_checks', 'device_id', plan.devices), ...deletion('warranty_policies', 'id', plan.policies)]);
    database('device', deletion('devices', 'id', plan.devices));
    database('customer', [...deletion('customer_accounts', 'customer_id', plan.customers), ...deletion('customer_accounts', 'user_id', plan.users), ...deletion('customers', 'id', plan.customers)]);
    database('auth', deletion('users', 'id', plan.users));
    writeFileSync('.local-data/cleanup-complete.json', JSON.stringify({ completedAt: new Date().toISOString(), removed: plan, preservedTickets: data.ticket.tickets.filter((row) => !plan.tickets.includes(row.id)) }, null, 2));
    console.log('Fixture cleanup completed; original records retained.');
  } finally {
    compose('up', '-d', ...services.map((name) => name + '-service'), 'gateway', 'frontend');
  }
}

async function seed(freshSetup = false) {
  if (!freshSetup) assert(existsSync('.local-data/cleanup-complete.json'), 'Complete reviewed fixture cleanup first.');
  const fixture = JSON.parse(readFileSync('data/operational-sample.json', 'utf8'));
  const admin = await adminToken();
  const statePath = '.local-data/operational-data.json';
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { customers: {}, devices: {}, tickets: {}, parts: {} };
  if (freshSetup) {
    const [users, ...records] = await Promise.all(['/auth/users', '/customers', '/devices', '/tickets', '/parts', '/warranty/policies'].map((path) => api('GET', path, undefined, admin)));
    if (state.completedAt) {
      assert(records.some((rows) => rows.length), 'Saved setup state exists but database is empty. Check Docker project and volumes; no data was changed.');
      console.log('Sample data already initialized; kept existing records and passwords unchanged.');
      return;
    }
    const savedAccounts = existsSync(accountPath) ? JSON.parse(readFileSync(accountPath, 'utf8')) : {};
    const unknownUsers = users.some((user) => !['admin', 'reception'].includes(user.username) && savedAccounts[user.username]?.id !== user.id);
    if (!existsSync(statePath) && (unknownUsers || records.some((rows) => rows.length))) {
      console.log('Existing application data detected; sample import skipped. No records were replaced.');
      return;
    }
  }
  const accounts = await prepareAccounts();
  const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));
  const tokens = new Map();
  async function accountToken(username) {
    if (!tokens.has(username)) {
      const account=accounts[username];
      let result;
      if(account.pending_password){
        try{result=await api('POST','/auth/login',{username,password:account.pending_password});}
        catch(error){if(error.status!==401)throw error;}
      }
      if(!result)result=await api('POST','/auth/login',{username,password:account.password});
      if(result.must_change_password){
        account.pending_password ||= 'SuaMay!'+randomBytes(12).toString('hex');
        // Save the candidate first so setup can recover if the password response is lost.
        writeFileSync(accountPath,JSON.stringify(accounts,null,2));
        result=await api('POST','/auth/password',{current_password:account.password,new_password:account.pending_password},result.token);
      }
      if(account.pending_password){
        account.password=account.pending_password;
        account.must_change_password=false;
        delete account.pending_password;
        writeFileSync(accountPath,JSON.stringify(accounts,null,2));
      }
      tokens.set(username,result.token);
    }
    return tokens.get(username);
  }
  const policies = await api('GET', '/warranty/policies', undefined, admin);
  for (const [brand, months] of Object.entries(fixture.policies)) if (!policies.some((row) => row.brand === brand)) await api('POST', '/warranty/policies', { brand, months }, admin);
  for (const { key, ...part } of fixture.parts) if (!state.parts[key]) {
    state.parts[key] = await api('POST', '/parts', part, admin); save();
  }
  for (const { key, username, ...customer } of fixture.customers) {
    if (!state.customers[key]) { state.customers[key] = await api('POST', '/customers', customer, admin); save(); }
    if (!state.customers[key].linked) {
      await api('POST', '/customer-accounts', { user_id: accounts[username].id, customer_id: state.customers[key].id }, admin);
      state.customers[key].linked = true; save();
    }
  }
  for (const repair of fixture.repairs) {
    const { key, name, brand, serial, purchase_date, issue, technician, status: desired, diagnosis, days, part, progress } = repair;
    const customer = state.customers[repair.customer];
    if (!state.devices[key]) { state.devices[key] = await api('POST', '/devices', { customer_id: customer.id, name, brand, serial, purchase_date }, admin); save(); }
    if (!state.tickets[key]) { state.tickets[key] = await api('POST', '/tickets', { customer_id: customer.id, device_id: state.devices[key].id, issue }, admin); save(); }
    const ticketId = state.tickets[key].id;
    let ticket = await api('GET', '/tickets/' + ticketId, undefined, admin);
    const transition = async (status, note, token) => {
      await api('PATCH', '/tickets/' + ticketId + '/status', { status, note }, token);
      ticket = await api('GET', '/tickets/' + ticketId, undefined, admin);
    };
    if (desired === 'CANCELLED') {
      if (ticket.status === 'RECEIVED') await transition('CANCELLED', 'Khách xin nhận lại máy để bổ sung dữ liệu trước khi kiểm tra.', admin);
      continue;
    }
    const techToken = await accountToken(technician);
    if (['RECEIVED', 'DIAGNOSING'].includes(ticket.status)) await api('POST', '/assignments', { ticket_id: ticketId, technician_id: accounts[technician].id }, admin);
    if (desired === 'RECEIVED') continue;
    if (ticket.status === 'RECEIVED') await transition('DIAGNOSING', 'Đã nhận máy và bắt đầu kiểm tra tình trạng thiết bị.', techToken);
    if (ticket.status === 'DIAGNOSING') {
      const notes = await api('GET', '/technician-tickets/' + ticketId, undefined, admin);
      if (!notes.diagnoses.some((row) => row.content === diagnosis)) await api('POST', '/diagnoses', { ticket_id: ticketId, content: diagnosis, est_days: days }, techToken);
    }
    if (desired === 'DIAGNOSING') continue;
    if (ticket.status === 'DIAGNOSING') {
      await api('POST', '/quotes', { ticket_id: ticketId, items: [{ part_id: state.parts[part].id, qty: 1 }] }, admin);
      ticket = await api('GET', '/tickets/' + ticketId, undefined, admin);
    }
    if (desired === 'QUOTED') continue;
    const owner = fixture.customers.find((row) => row.key === repair.customer);
    const ownerToken = await accountToken(owner.username);
    const [quote] = await api('GET', '/quotes?ticketId=' + ticketId, undefined, admin);
    if (ticket.status === 'QUOTED') {
      await api('PATCH', '/quotes/' + quote.id + (desired === 'REJECTED' ? '/reject' : '/approve'), {}, ownerToken);
      ticket = await api('GET', '/tickets/' + ticketId, undefined, admin);
    }
    if (desired === 'REJECTED') continue;
    if (ticket.status === 'APPROVED') await transition('REPAIRING', 'Bắt đầu thay linh kiện theo báo giá khách đã duyệt.', techToken);
    if (desired === 'REPAIRING') continue;
    if (ticket.status === 'REPAIRING') {
      const notes = await api('GET', '/technician-tickets/' + ticketId, undefined, admin);
      if (!notes.progress.some((row) => row.note === progress)) await api('POST', '/progress', { ticket_id: ticketId, note: progress }, techToken);
      await transition('DONE', 'Hoàn tất sửa chữa và kiểm tra chức năng.', techToken);
    }
    if (desired === 'DELIVERED' && ticket.status === 'DONE') await transition('DELIVERED', 'Đã đối chiếu thiết bị, hướng dẫn sử dụng và bàn giao cho khách.', admin);
  }
  state.completedAt = new Date().toISOString(); save();
  console.log('Created realistic operational dataset:', { customers: Object.keys(state.customers).length, devices: Object.keys(state.devices).length, tickets: Object.keys(state.tickets).length, parts: Object.keys(state.parts).length });
  console.log('Private account credentials:', accountPath);
}

function verify() {
  const data = snapshot(), completed = JSON.parse(readFileSync('.local-data/cleanup-complete.json', 'utf8'));
  assert(!data.auth.users.some((row) => fixtureUser(row.username)), 'Fixture account remains');
  assert(!data.customer.customers.some(fixtureCustomer), 'Fixture customer remains');
  for (const original of completed.preservedTickets) assert.deepEqual(data.ticket.tickets.find((row) => row.id === original.id), original);
  const users = new Map(data.auth.users.map((row) => [row.id, row]));
  const customers = new Map(data.customer.customers.map((row) => [row.id, row]));
  const devices = new Map(data.device.devices.map((row) => [row.id, row]));
  const tickets = new Map(data.ticket.tickets.map((row) => [row.id, row]));
  for (const row of devices.values()) assert(customers.has(row.customer_id));
  for (const row of tickets.values()) assert(customers.has(row.customer_id) && devices.get(row.device_id)?.customer_id === row.customer_id);
  for (const row of data.customer.customer_accounts) assert(customers.has(row.customer_id) && users.get(row.user_id)?.role === 'CUSTOMER');
  for (const row of data.technician.assignments) assert(tickets.has(row.ticket_id) && users.get(row.technician_id)?.role === 'TECHNICIAN');
  for (const row of data.ticket.ticket_history) assert(tickets.has(row.ticket_id) && users.has(row.changed_by));
  for (const row of [...data.technician.diagnoses, ...data.technician.progress_logs]) assert(tickets.has(row.ticket_id) && users.has(row.created_by));
  for (const row of data.warranty.warranty_checks) assert(devices.has(row.device_id));
  for (const row of [...data.ticket.notification_outbox, ...data.notification.notifications]) assert(tickets.has(row.ticket_id));
  const quoteIds = new Set(data.parts.quotes.map((row) => row.id)), partIds = new Set(data.parts.parts.map((row) => row.id));
  for (const row of data.parts.quote_items) assert(quoteIds.has(row.quote_id) && partIds.has(row.part_id));
  for (const row of data.parts.quotes) {
    assert(tickets.has(row.ticket_id));
    assert.equal(Number(row.total), data.parts.quote_items.filter((item) => item.quote_id === row.id).reduce((total, item) => total + item.price * item.qty, 0));
  }
  const fixture = JSON.parse(readFileSync('data/operational-sample.json', 'utf8')), state = JSON.parse(readFileSync('.local-data/operational-data.json', 'utf8'));
  for (const repair of fixture.repairs) assert.equal(tickets.get(state.tickets[repair.key].id).status, repair.status);
  for (const part of fixture.parts) {
    const used = fixture.repairs.filter((repair) => repair.part === part.key && ['REPAIRING', 'DONE', 'DELIVERED'].includes(repair.status)).length;
    assert.equal(data.parts.parts.find((row) => row.id === state.parts[part.key].id).stock, part.stock - used);
  }
  console.log('PASS retained tickets, ownership, cross-service references, quote totals, stock and intended workflow states.');
  console.log('Current data:', { users: users.size, customers: customers.size, devices: devices.size, tickets: tickets.size, parts: partIds.size });
}

if (process.argv.includes('--inspect')) {
  const data = snapshot();
  console.log(JSON.stringify({
    users: data.auth.users.map(({id, username, role}) => ({id, username, role})),
    customers: data.customer.customers,
    devices: data.device.devices,
    tickets: data.ticket.tickets,
    assignments: data.technician.assignments,
    parts: data.parts.parts,
    policies: data.warranty.warranty_policies,
    counts: Object.fromEntries(services.map((service) => [service, Object.fromEntries(Object.entries(data[service]).map(([name, rows]) => [name, rows.length]))])),
  }, null, 2));
} else if (process.argv.includes('--apply')) {
  await clean();
} else if (process.argv.includes('--seed')) {
  await seed();
} else if (process.argv.includes('--setup-seed')) {
  await seed(true);
} else if (process.argv.includes('--verify')) {
  verify();
} else if (process.argv.includes('--plan')) {
  const data = JSON.parse(readFileSync(process.argv[process.argv.indexOf('--plan') + 1], 'utf8'));
  const plan = planCleanup(data);
  assert(!plan.tickets.includes(48));
  assert(!plan.customers.includes(59));
  assert(!plan.users.includes(77));
  console.log(JSON.stringify({ counts: Object.fromEntries(Object.entries(plan).map(([key, rows]) => [key, rows.length])), retainedTickets: data.ticket.tickets.filter((row) => !plan.tickets.includes(row.id)), reassign: plan.reassign }, null, 2));
} else {
  assert.fail('Use --inspect, --plan <backup.json>, --apply, --seed, --setup-seed or --verify.');
}
