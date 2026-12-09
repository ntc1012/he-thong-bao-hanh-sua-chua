import express from "express";
import mysql from "mysql2/promise";
import { randomBytes, scrypt as derive, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { SignJWT, jwtVerify } from "jose";
const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  dateStrings: true,
});
const app = express();
app.use(express.json({ limit: "16kb" }));
const scrypt = promisify(derive),
  key = new TextEncoder().encode(process.env.JWT_SECRET);
if (key.length < 32) throw Error("JWT_SECRET requires 32 bytes");
await db.query(
  "CREATE TABLE IF NOT EXISTS users(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,username VARCHAR(80) UNIQUE NOT NULL,salt CHAR(32) NOT NULL,hash CHAR(128) NOT NULL,role VARCHAR(16) NOT NULL)",
);
const columns = {
  disabled: "BOOLEAN NOT NULL DEFAULT FALSE",
  must_change_password: "BOOLEAN NOT NULL DEFAULT FALSE",
  token_version: "INT UNSIGNED NOT NULL DEFAULT 0",
  last_login_at: "DATETIME NULL",
};
const [existing] = await db.query(
  "SELECT COLUMN_NAME AS name FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users'",
);
for (const [name, type] of Object.entries(columns))
  if (!existing.some((row) => row.name === name))
    await db.query("ALTER TABLE users ADD COLUMN " + name + " " + type);
// Serialize mutations so concurrent changes cannot remove every administrator.
await db.query(
  "CREATE TABLE IF NOT EXISTS account_control(id INT UNSIGNED PRIMARY KEY)",
);
await db.query("INSERT IGNORE INTO account_control(id) VALUES(1)");
const roles = ["ADMIN", "RECEPTION", "TECHNICIAN", "CUSTOMER"];
function fail(code, status = 400) {
  throw Object.assign(new Error(code), { code, status });
}
const validPassword = (value) =>
  typeof value === "string" && value.length >= 8 && value.length <= 128;
const validUsername = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_.-]{3,80}$/.test(value);
const userDto = (user) => ({
  id: user.id,
  username: user.username,
  role: user.role,
  disabled: Boolean(user.disabled),
  must_change_password: Boolean(user.must_change_password),
  last_login_at: user.last_login_at,
});
async function matches(password, user) {
  return timingSafeEqual(
    await scrypt(password, user.salt, 64),
    Buffer.from(user.hash, "hex"),
  );
}
async function passwordFields(password) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: (await scrypt(password, salt, 64)).toString("hex") };
}
async function createUser(connection, username, password, role, forceChange) {
  const { salt, hash } = await passwordFields(password);
  const [result] = await connection.execute(
    "INSERT INTO users(username,salt,hash,role,must_change_password) VALUES(?,?,?,?,?)",
    [username, salt, hash, role, forceChange],
  );
  const [[user]] = await connection.execute("SELECT * FROM users WHERE id=?", [
    result.insertId,
  ]);
  return user;
}
for (const [username, password, role] of [
  ["reception", process.env.RECEPTION_PASSWORD, "RECEPTION"],
  ["admin", process.env.ADMIN_PASSWORD, "ADMIN"],
]) {
  if (!password) continue;
  const [[saved]] = await db.execute("SELECT id FROM users WHERE username=?", [
    username,
  ]);
  if (!saved) {
    try {
      await createUser(db, username, password, role, false);
    } catch (error) {
      if (error.code !== "ER_DUP_ENTRY") throw error;
    }
  }
}
async function transaction(fn) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      "SELECT id FROM account_control WHERE id=1 FOR UPDATE",
    );
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
async function authenticate(req, restricted = false, connection = db) {
  let payload;
  try {
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || "")?.[1];
    ({ payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      issuer: "repair-auth",
      audience: "repair-gateway",
    }));
  } catch {
    fail("INVALID_TOKEN", 401);
  }
  const version = payload.ver ?? 0,
    id = Number(payload.sub);
  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    fail("INVALID_TOKEN", 401);
  const [[user]] = await connection.execute("SELECT * FROM users WHERE id=?", [
    id,
  ]);
  if (
    !user ||
    user.disabled ||
    user.role !== payload.role ||
    user.token_version !== version
  )
    fail("INVALID_TOKEN", 401);
  if (user.must_change_password && !restricted)
    fail("PASSWORD_CHANGE_REQUIRED", 403);
  return user;
}
async function administrator(req, connection = db) {
  const user = await authenticate(req, false, connection);
  if (user.role !== "ADMIN") fail("FORBIDDEN", 403);
  return user;
}
async function tokenFor(user) {
  return new SignJWT({
    username: user.username,
    role: user.role,
    ver: user.token_version,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuer("repair-auth")
    .setAudience("repair-gateway")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
}
async function targetUser(connection, id) {
  if (!/^[1-9]\d*$/.test(String(id))) fail("INVALID_FIELDS");
  const [[user]] = await connection.execute(
    "SELECT * FROM users WHERE id=? FOR UPDATE",
    [id],
  );
  if (!user) fail("NOT_FOUND", 404);
  return user;
}
app.post(["/auth/register", "/auth/login"], async (req, res) => {
  const { username, password } = req.body || {};
  if (!validUsername(username) || !validPassword(password))
    fail("INVALID_CREDENTIAL_FORMAT");
  if (req.path.endsWith("/register"))
    return res
      .status(201)
      .json(
        userDto(await createUser(db, username, password, "CUSTOMER", false)),
      );
  const [[snapshot]] = await db.execute(
    "SELECT * FROM users WHERE username=?",
    [username],
  );
  if (!snapshot || !(await matches(password, snapshot)))
    fail("INVALID_CREDENTIALS", 401);
  const result = await transaction(async (connection) => {
    const user = await targetUser(connection, snapshot.id);
    if (user.hash !== snapshot.hash || user.salt !== snapshot.salt)
      fail("INVALID_CREDENTIALS", 401);
    if (user.disabled) fail("ACCOUNT_DISABLED", 403);
    await connection.execute(
      "UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=?",
      [user.id],
    );
    return {
      token: await tokenFor(user),
      must_change_password: Boolean(user.must_change_password),
    };
  });
  res.json(result);
});
app.get("/auth/me", async (req, res) =>
  res.json(userDto(await authenticate(req))),
);
app.get("/auth/session", async (req, res) =>
  res.json(userDto(await authenticate(req, true))),
);
app.post("/auth/password", async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!validPassword(current_password) || !validPassword(new_password))
    fail("INVALID_FIELDS");
  if (current_password === new_password) fail("PASSWORD_UNCHANGED");
  const result = await transaction(async (connection) => {
    const user = await authenticate(req, true, connection);
    if (!(await matches(current_password, user)))
      fail("CURRENT_PASSWORD_INCORRECT");
    const { salt, hash } = await passwordFields(new_password);
    await connection.execute(
      "UPDATE users SET salt=?,hash=?,must_change_password=FALSE,token_version=token_version+1 WHERE id=?",
      [salt, hash, user.id],
    );
    const updated = {
      ...user,
      must_change_password: 0,
      token_version: user.token_version + 1,
    };
    return { token: await tokenFor(updated), user: userDto(updated) };
  });
  res.json(result);
});
app.get("/auth/users", async (req, res) => {
  await administrator(req);
  const [users] = await db.query(
    "SELECT id,username,role,disabled,must_change_password,last_login_at FROM users ORDER BY id",
  );
  res.json(users.map(userDto));
});
app.post("/auth/users", async (req, res) => {
  const { username, password, role } = req.body || {};
  if (
    !validUsername(username) ||
    !validPassword(password) ||
    !roles.includes(role)
  )
    fail("INVALID_FIELDS");
  const user = await transaction(async (connection) => {
    await administrator(req, connection);
    return createUser(connection, username, password, role, true);
  });
  res.status(201).json(userDto(user));
});
app.patch("/auth/users/:id", async (req, res) => {
  const body = req.body || {},
    keys = Object.keys(body);
  if (
    !keys.length ||
    keys.some((name) => !["role", "disabled"].includes(name)) ||
    (body.role !== undefined && !roles.includes(body.role)) ||
    (body.disabled !== undefined && typeof body.disabled !== "boolean")
  )
    fail("INVALID_FIELDS");
  const result = await transaction(async (connection) => {
    await administrator(req, connection);
    const user = await targetUser(connection, req.params.id);
    const role = body.role ?? user.role,
      disabled = body.disabled ?? Boolean(user.disabled);
    if (
      user.role === "ADMIN" &&
      !user.disabled &&
      (role !== "ADMIN" || disabled)
    ) {
      const [[others]] = await connection.execute(
        "SELECT COUNT(*) AS count FROM users WHERE role='ADMIN' AND disabled=FALSE AND id<>?",
        [user.id],
      );
      if (!others.count) fail("LAST_ADMIN_REQUIRED", 409);
    }
    if (role !== user.role || disabled !== Boolean(user.disabled))
      await connection.execute(
        "UPDATE users SET role=?,disabled=?,token_version=token_version+1 WHERE id=?",
        [role, disabled, user.id],
      );
    return userDto({ ...user, role, disabled });
  });
  res.json(result);
});
app.post("/auth/users/:id/reset-password", async (req, res) => {
  if (!validPassword(req.body?.password)) fail("INVALID_FIELDS");
  const result = await transaction(async (connection) => {
    await administrator(req, connection);
    const user = await targetUser(connection, req.params.id);
    const { salt, hash } = await passwordFields(req.body.password);
    await connection.execute(
      "UPDATE users SET salt=?,hash=?,must_change_password=TRUE,token_version=token_version+1 WHERE id=?",
      [salt, hash, user.id],
    );
    return userDto({ ...user, must_change_password: true });
  });
  res.json(result);
});
app.post("/auth/users/:id/revoke-sessions", async (req, res) => {
  const result = await transaction(async (connection) => {
    await administrator(req, connection);
    const user = await targetUser(connection, req.params.id);
    await connection.execute(
      "UPDATE users SET token_version=token_version+1 WHERE id=?",
      [user.id],
    );
    return { id: user.id, revoked: true };
  });
  res.json(result);
});
app.get("/auth/technicians", async (req, res) => {
  if (!(
    process.env.SERVICE_KEY &&
    req.headers["x-service-key"] === process.env.SERVICE_KEY
  )) {
    const user = await authenticate(req);
    if (!["ADMIN", "RECEPTION"].includes(user.role)) fail("FORBIDDEN", 403);
  }
  const [users] = await db.query(
    "SELECT id,username,role FROM users WHERE role='TECHNICIAN' AND disabled=FALSE ORDER BY id",
  );
  res.json(users);
});
app.use((error, req, res, next) => {
  res
    .status(error.code === "ER_DUP_ENTRY" ? 409 : error.status || 503)
    .json({
      error:
        error.code === "ER_DUP_ENTRY"
          ? "ALREADY_EXISTS"
          : error.status
            ? error.code
            : "SERVICE_UNAVAILABLE",
    });
});
app.listen(Number(process.env.PORT));
