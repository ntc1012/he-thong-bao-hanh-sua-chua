import assert from "node:assert/strict";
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
function sql(query, params = []) {
  return JSON.parse(
    compose(
      "exec",
      "-T",
      "auth-service",
      "node",
      "--input-type=module",
      "-e",
      `import mysql from 'mysql2/promise';const db=await mysql.createConnection({host:process.env.DB_HOST,user:process.env.DB_USER,database:process.env.DB_NAME,password:process.env.DB_PASSWORD,dateStrings:true});const [rows]=await db.execute(${JSON.stringify(query)},${JSON.stringify(params)});console.log(JSON.stringify(rows));await db.end();`,
    ),
  );
}
async function call(method, path, body, token, expected = 200) {
  const r = await fetch(process.env.API_BASE_URL + "/api" + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await r.json();
  assert(
    [expected].flat().includes(r.status),
    `${method} ${path}: ${r.status} ${data.error}`,
  );
  return { ...data, ...(Array.isArray(data) ? { rows: data } : {}) };
}
const rawLogin = (username, password, expected = 200) =>
  call("POST", "/auth/login", { username, password }, undefined, expected);
const admin = (await rawLogin("admin", process.env.ADMIN_PASSWORD)).token;
const suffix = randomUUID().slice(0, 8);
async function account(role = "TECHNICIAN") {
  const username =
      "auth_" + role.toLowerCase() + "_" + randomUUID().slice(0, 8),
    password = randomUUID();
  const user = await call(
    "POST",
    "/auth/users",
    { username, password, role },
    admin,
    201,
  );
  return { ...user, username, password };
}
async function activate(user) {
  const login = await rawLogin(user.username, user.password);
  assert.equal(login.must_change_password, true);
  const password = randomUUID();
  const result = await call(
    "POST",
    "/auth/password",
    { current_password: user.password, new_password: password },
    login.token,
  );
  return { ...user, password, token: result.token };
}
const created = await account();
const first = await rawLogin(created.username, created.password);
assert.equal(
  first.must_change_password,
  true,
  "Admin-created accounts must change temporary passwords",
);
assert.equal(
  (await call("GET", "/auth/session", undefined, first.token))
    .must_change_password,
  true,
);
await call("GET", "/auth/me", undefined, first.token, 403);
await call("GET", "/parts", undefined, first.token, 403);
await call("GET", "/auth/technicians", undefined, first.token, 403);
await call(
  "POST",
  "/auth/users",
  { username: "forbidden_" + suffix, password: randomUUID(), role: "ADMIN" },
  first.token,
  403,
);
await call(
  "POST",
  "/auth/password",
  { current_password: "wrong-password", new_password: randomUUID() },
  first.token,
  400,
);
await call(
  "POST",
  "/auth/password",
  { current_password: created.password, new_password: created.password },
  first.token,
  400,
);
const user = await activate(created);
await call("GET", "/auth/me", undefined, first.token, 401);
assert.equal(
  (await call("GET", "/auth/me", undefined, user.token)).role,
  "TECHNICIAN",
);
const session = await call("GET", "/auth/session", undefined, user.token);
assert.equal(session.must_change_password, false);
const list = await call("GET", "/auth/users", undefined, admin);
const saved = list.rows.find((row) => row.id === user.id);
assert(saved.last_login_at);
assert.equal(saved.disabled, false);
assert(
  !Object.hasOwn(saved, "hash") &&
    !Object.hasOwn(saved, "salt") &&
    !Object.hasOwn(saved, "token_version"),
);
await call("GET", "/auth/users", undefined, user.token, 403);
await call(
  "PATCH",
  "/auth/users/" + user.id,
  { role: "ADMIN" },
  user.token,
  403,
);
const other = await activate(await account());
await call(
  "POST",
  "/auth/users/" + other.id + "/reset-password",
  { password: randomUUID() },
  user.token,
  403,
);
await call(
  "POST",
  "/auth/users/" + other.id + "/revoke-sessions",
  {},
  user.token,
  403,
);
console.log(
  "PASS forced first change, restricted tokens, validation, safe user listing and authorization",
);

const second = (await rawLogin(user.username, user.password)).token;
const newPassword = randomUUID();
const changed = await call(
  "POST",
  "/auth/password",
  { current_password: user.password, new_password: newPassword },
  user.token,
);
await call("GET", "/auth/me", undefined, user.token, 401);
await call("GET", "/auth/me", undefined, second, 401);
await rawLogin(user.username, user.password, 401);
await call("GET", "/auth/me", undefined, changed.token);
user.password = newPassword;
user.token = changed.token;
await call("PATCH", "/auth/users/" + user.id, { role: "RECEPTION" }, admin);
await call("GET", "/auth/me", undefined, user.token, 401);
user.token = (await rawLogin(user.username, user.password)).token;
assert.equal(
  (await call("GET", "/auth/me", undefined, user.token)).role,
  "RECEPTION",
);
await call("PATCH", "/auth/users/" + user.id, { disabled: true }, admin);
await call("GET", "/auth/session", undefined, user.token, 401);
await rawLogin(user.username, user.password, 403);
await call("PATCH", "/auth/users/" + user.id, { disabled: false }, admin);
user.token = (await rawLogin(user.username, user.password)).token;
const beforeRevoke = user.token;
await call("POST", "/auth/users/" + user.id + "/revoke-sessions", {}, admin);
await call("GET", "/auth/me", undefined, beforeRevoke, 401);
const temporary = randomUUID();
await call(
  "POST",
  "/auth/users/" + user.id + "/reset-password",
  { password: temporary },
  admin,
);
await rawLogin(user.username, user.password, 401);
const reset = await rawLogin(user.username, temporary);
assert.equal(reset.must_change_password, true);
await call("GET", "/parts", undefined, reset.token, 403);
const finalPassword = randomUUID();
user.token = (
  await call(
    "POST",
    "/auth/password",
    { current_password: temporary, new_password: finalPassword },
    reset.token,
  )
).token;
user.password = finalPassword;
compose("restart", "auth-service");
for (let i = 0; i < 30; i++) {
  try {
    await call("GET", "/auth/me", undefined, user.token);
    break;
  } catch (error) {
    if (i === 29) throw error;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
assert.equal(
  (await rawLogin(user.username, user.password)).must_change_password,
  false,
);
console.log(
  "PASS password changes invalidate all old sessions; role, lock, unlock, reset and revocation survive restart",
);

const a = await activate(await account("ADMIN")),
  b = await activate(await account("ADMIN"));
const original = sql(
  "SELECT id,disabled,token_version FROM users WHERE role='ADMIN' AND id NOT IN (?,?)",
  [a.id, b.id],
);
try {
  sql(
    "UPDATE users SET disabled=TRUE,token_version=token_version+1 WHERE role='ADMIN' AND id NOT IN (?,?)",
    [a.id, b.id],
  );
  const results = await Promise.all([
    call(
      "PATCH",
      "/auth/users/" + a.id,
      { disabled: true },
      a.token,
      [200, 409],
    ),
    call(
      "PATCH",
      "/auth/users/" + b.id,
      { role: "CUSTOMER" },
      b.token,
      [200, 409],
    ),
  ]);
  assert.equal(
    results.filter((row) => row.error === "LAST_ADMIN_REQUIRED").length,
    1,
  );
  assert.equal(
    sql(
      "SELECT COUNT(*) AS count FROM users WHERE role='ADMIN' AND disabled=FALSE",
    )[0].count,
    1,
  );
} finally {
  for (const row of original)
    sql("UPDATE users SET disabled=?,token_version=? WHERE id=?", [
      row.disabled,
      row.token_version,
      row.id,
    ]);
}
console.log(
  "PASS concurrent demotion and disabling cannot remove the final active administrator",
);
const ui = await account();
writeFileSync(
  ".local-data/auth-test-fixtures.json",
  JSON.stringify({ user: ui }, null, 2),
);
console.log(
  "PASS isolated account-management integration and UI fixture ready",
);
