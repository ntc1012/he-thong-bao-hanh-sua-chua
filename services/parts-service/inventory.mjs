import { createHash, randomUUID } from "node:crypto";
import { fail } from "./quote-rules.mjs";

const integer = (value, max = 1e9) =>
  Number.isSafeInteger(value) && value >= 0 && value <= max;
const uuid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const admin = (req) => {
  if (req.user.role !== "ADMIN") fail("FORBIDDEN", 403);
};
const partDto = (row) => ({
  ...row,
  archived: Boolean(row.archived),
  low_stock: !row.archived && row.stock <= row.low_stock_threshold,
});
const supplierDto = (row) => ({ ...row, archived: Boolean(row.archived) });
function fields(body, allowed) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !allowed.includes(key))
  )
    fail("INVALID_FIELDS", 400);
}
function text(value, max, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) fail("INVALID_FIELDS", 400);
    return null;
  }
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim())
  )
    fail("INVALID_FIELDS", 400);
  return value.trim() || null;
}
function sku(value) {
  const normalized = text(value, 64);
  if (normalized && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(normalized))
    fail("INVALID_SKU", 400);
  return normalized?.toUpperCase() || null;
}
function supplierId(value) {
  if (value === undefined || value === null) return null;
  if (!integer(value) || value < 1) fail("INVALID_FIELDS", 400);
  return value;
}
async function supplierFor(connection, id, allowArchived = false) {
  if (id === null) return null;
  const [[supplier]] = await connection.execute(
    "SELECT * FROM suppliers WHERE id=? FOR SHARE",
    [id],
  );
  if (!supplier) fail("SUPPLIER_NOT_FOUND", 422);
  if (supplier.archived && !allowArchived) fail("SUPPLIER_ARCHIVED", 409);
  return supplier;
}
async function partFor(connection, id) {
  if (!/^[1-9]\d*$/.test(String(id))) fail("INVALID_FIELDS", 400);
  const [[part]] = await connection.execute(
    "SELECT * FROM parts WHERE id=? FOR UPDATE",
    [id],
  );
  if (!part) fail("NOT_FOUND", 404);
  return part;
}
async function once(connection, req, kind, id, payload, run) {
  if (!uuid(id)) fail("OPERATION_ID_REQUIRED", 400);
  id = id.toLowerCase();
  const hash = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
  await connection.execute(
    "INSERT IGNORE INTO inventory_operations(operation_id,kind,actor_id,request_hash) VALUES(?,?,?,?)",
    [id, kind, req.user.id, hash],
  );
  const [[operation]] = await connection.execute(
    "SELECT * FROM inventory_operations WHERE operation_id=? FOR UPDATE",
    [id],
  );
  if (
    operation.kind !== kind ||
    operation.actor_id !== req.user.id ||
    operation.request_hash !== hash
  )
    fail("OPERATION_CONFLICT", 409);
  if (operation.result !== null)
    return {
      replayed: true,
      data:
        typeof operation.result === "string"
          ? JSON.parse(operation.result)
          : operation.result,
    };
  const data = await run(id);
  await connection.execute(
    "UPDATE inventory_operations SET result=? WHERE operation_id=?",
    [JSON.stringify(data), id],
  );
  return { replayed: false, data };
}

export async function migrateInventory(db) {
  await db.query(
    "CREATE TABLE IF NOT EXISTS suppliers(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,name VARCHAR(160) NOT NULL,phone VARCHAR(30),email VARCHAR(254),address VARCHAR(255),archived BOOLEAN NOT NULL DEFAULT FALSE,version INT UNSIGNED NOT NULL DEFAULT 1,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)",
  );
  const additions = {
    parts: {
      sku: "VARCHAR(64) NULL",
      cost_price: "INT UNSIGNED NULL",
      low_stock_threshold: "INT UNSIGNED NOT NULL DEFAULT 0",
      supplier_id: "INT UNSIGNED NULL",
      archived: "BOOLEAN NOT NULL DEFAULT FALSE",
      version: "INT UNSIGNED NOT NULL DEFAULT 1",
      stock_version: "INT UNSIGNED NOT NULL DEFAULT 0",
    },
    stock_movements: {
      delta: "BIGINT NULL",
      stock_before: "INT UNSIGNED NULL",
      stock_after: "INT UNSIGNED NULL",
      unit_cost: "INT UNSIGNED NULL",
      supplier_id: "INT UNSIGNED NULL",
      supplier_name: "VARCHAR(160) NULL",
      actor_username: "VARCHAR(80) NULL",
    },
  };
  for (const [table, columns] of Object.entries(additions)) {
    const [saved] = await db.execute(
      "SELECT COLUMN_NAME AS name FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
      [table],
    );
    for (const [name, type] of Object.entries(columns))
      if (!saved.some((row) => row.name === name))
        await db.query(
          "ALTER TABLE " + table + " ADD COLUMN " + name + " " + type,
        );
  }
  await db.query("UPDATE parts SET sku=CONCAT('LK-',id) WHERE sku IS NULL");
  const [[deltaColumn]] = await db.query(
    "SELECT DATA_TYPE AS type FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='stock_movements' AND COLUMN_NAME='delta'",
  );
  if (deltaColumn.type === "int")
    await db.query("ALTER TABLE stock_movements MODIFY delta BIGINT NULL");
  const [indexes] = await db.query("SHOW INDEX FROM parts");
  if (!indexes.some((row) => row.Key_name === "part_sku"))
    await db.query("ALTER TABLE parts ADD UNIQUE KEY part_sku(sku)");
  const [[foreign]] = await db.query(
    "SELECT COUNT(*) AS count FROM information_schema.table_constraints WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='parts' AND CONSTRAINT_NAME='part_supplier'",
  );
  if (!foreign.count)
    await db.query(
      "ALTER TABLE parts ADD CONSTRAINT part_supplier FOREIGN KEY(supplier_id) REFERENCES suppliers(id)",
    );
  const [movementIndexes] = await db.query("SHOW INDEX FROM stock_movements");
  if (!movementIndexes.some((row) => row.Key_name === "part_movement"))
    await db.query(
      "ALTER TABLE stock_movements ADD INDEX part_movement(part_id,id)",
    );
  await db.query(
    "CREATE TABLE IF NOT EXISTS inventory_operations(operation_id CHAR(36) PRIMARY KEY,kind VARCHAR(32) NOT NULL,actor_id INT UNSIGNED NOT NULL,request_hash CHAR(64) NOT NULL,result JSON NULL)",
  );
}

export async function moveStock(connection, part, delta, event) {
  const after = part.stock + delta;
  if (!integer(after, 4294967295))
    fail(delta < 0 ? "INSUFFICIENT_STOCK" : "STOCK_LIMIT", 409);
  await connection.execute(
    "UPDATE parts SET stock=?,stock_version=stock_version+1 WHERE id=?",
    [after, part.id],
  );
  const [saved] = await connection.execute(
    "INSERT INTO stock_movements(part_id,type,qty,delta,stock_before,stock_after,ref_type,ref_id,operation_key,created_by,actor_username,note,unit_cost,supplier_id,supplier_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [
      part.id,
      event.type,
      Math.abs(delta),
      delta,
      part.stock,
      after,
      event.ref_type,
      event.ref_id,
      event.operation_key,
      event.actor_id ?? null,
      event.actor_username ?? null,
      event.reason,
      event.unit_cost === undefined ? part.cost_price ?? null : event.unit_cost,
      event.supplier_id ?? null,
      event.supplier_name ?? null,
    ],
  );
  return {
    id: saved.insertId,
    part_id: part.id,
    type: event.type,
    qty: Math.abs(delta),
    delta,
    stock_before: part.stock,
    stock_after: after,
  };
}

export function installInventoryRoutes(app, db, transaction) {
  app.get("/parts", async (req, res) => {
    if (!["ADMIN", "RECEPTION", "TECHNICIAN"].includes(req.user.role))
      fail("FORBIDDEN", 403);
    const archived = req.query.includeArchived;
    if (archived !== undefined && !["0", "1"].includes(archived))
      fail("INVALID_FIELDS", 400);
    if (archived === "1") admin(req);
    const [rows] = await db.query(
      "SELECT p.*,s.name AS supplier_name FROM parts p LEFT JOIN suppliers s ON s.id=p.supplier_id" +
        (archived === "1" ? "" : " WHERE p.archived=FALSE") +
        " ORDER BY p.id",
    );
    res.json(
      rows.map((row) => {
        const dto = partDto(row);
        if (req.user.role !== "ADMIN") {
          delete dto.cost_price;
          delete dto.supplier_id;
          delete dto.supplier_name;
        }
        return dto;
      }),
    );
  });
  app.post("/parts", async (req, res) => {
    admin(req);
    fields(req.body, [
      "name",
      "sku",
      "price",
      "stock",
      "cost_price",
      "low_stock_threshold",
      "supplier_id",
      "operation_id",
    ]);
    const {
      price,
      stock,
      cost_price = null,
      low_stock_threshold = 0,
      operation_id = randomUUID(),
    } = req.body;
    const payload = {
      name: text(req.body.name, 120, true),
      sku: sku(req.body.sku),
      price,
      stock,
      cost_price,
      low_stock_threshold,
      supplier_id: supplierId(req.body.supplier_id),
    };
    if (
      !integer(price) ||
      !integer(stock, 1e6) ||
      (cost_price !== null && !integer(cost_price)) ||
      !integer(low_stock_threshold)
    )
      fail("INVALID_FIELDS", 400);
    const result = await transaction((connection) =>
      once(
        connection,
        req,
        "CREATE_PART",
        operation_id,
        payload,
        async (id) => {
          await supplierFor(connection, payload.supplier_id);
          const code =
            payload.sku || "LK-" + randomUUID().slice(0, 8).toUpperCase();
          const [insert] = await connection.execute(
            "INSERT INTO parts(name,sku,price,stock,cost_price,low_stock_threshold,supplier_id) VALUES(?,?,?,0,?,?,?)",
            [
              payload.name,
              code,
              price,
              cost_price,
              low_stock_threshold,
              payload.supplier_id,
            ],
          );
          const part = await partFor(connection, insert.insertId);
          await moveStock(connection, part, stock, {
            type: "OPENING",
            ref_type: "MANUAL",
            ref_id: part.id,
            operation_key: "create:" + id,
            actor_id: req.user.id,
            actor_username: req.user.username,
            reason: "Tồn đầu khi tạo linh kiện",
            unit_cost: cost_price,
          });
          return partDto(await partFor(connection, part.id));
        },
      ),
    );
    res.status(result.replayed ? 200 : 201).json(result.data);
  });
  app.patch("/parts/:id", async (req, res) => {
    admin(req);
    fields(req.body, [
      "name",
      "sku",
      "price",
      "cost_price",
      "low_stock_threshold",
      "supplier_id",
      "archived",
      "version",
    ]);
    if (
      Object.keys(req.body).length < 2 ||
      !integer(req.body.version) ||
      req.body.version < 1
    )
      fail("INVALID_FIELDS", 400);
    const result = await transaction(async (connection) => {
      const part = await partFor(connection, req.params.id);
      if (part.version !== req.body.version) fail("STALE_PART", 409);
      const values = { ...part, ...req.body };
      values.name = text(values.name, 120, true);
      values.sku = sku(values.sku);
      if (
        !values.sku ||
        !integer(values.price) ||
        (values.cost_price !== null && !integer(values.cost_price)) ||
        !integer(values.low_stock_threshold) ||
        ![true, false, 0, 1].includes(values.archived)
      )
        fail("INVALID_FIELDS", 400);
      if (
        req.body.archived !== undefined &&
        typeof req.body.archived !== "boolean"
      )
        fail("INVALID_FIELDS", 400);
      values.supplier_id = supplierId(values.supplier_id);
      await supplierFor(
        connection,
        values.supplier_id,
        values.supplier_id === part.supplier_id,
      );
      await connection.execute(
        "UPDATE parts SET name=?,sku=?,price=?,cost_price=?,low_stock_threshold=?,supplier_id=?,archived=?,version=version+1 WHERE id=?",
        [
          values.name,
          values.sku,
          values.price,
          values.cost_price,
          values.low_stock_threshold,
          values.supplier_id,
          values.archived,
          part.id,
        ],
      );
      return partDto(await partFor(connection, part.id));
    });
    res.json(result);
  });
  app.post("/parts/:id/stock-movements", async (req, res) => {
    admin(req);
    fields(req.body, [
      "type",
      "qty",
      "counted_stock",
      "stock_version",
      "reason",
      "unit_cost",
      "supplier_id",
      "operation_id",
    ]);
    const {
      type,
      qty,
      counted_stock,
      stock_version,
      unit_cost = null,
      operation_id,
    } = req.body;
    const reason = text(req.body.reason, 1000, true);
    if (
      !["IN", "OUT", "COUNT"].includes(type) ||
      (unit_cost !== null && !integer(unit_cost))
    )
      fail("INVALID_FIELDS", 400);
    if (
      type === "COUNT"
        ? !integer(counted_stock, 4294967295) ||
          !integer(stock_version, 4294967295)
        : !integer(qty, 1e6) || qty < 1
    )
      fail("INVALID_FIELDS", 400);
    if (
      (type !== "COUNT" &&
        (counted_stock !== undefined || stock_version !== undefined)) ||
      (type === "COUNT" && qty !== undefined)
    )
      fail("INVALID_FIELDS", 400);
    const sid = supplierId(req.body.supplier_id);
    const payload = {
      part_id: Number(req.params.id),
      type,
      qty: qty ?? null,
      counted_stock: counted_stock ?? null,
      stock_version: stock_version ?? null,
      unit_cost,
      supplier_id: sid,
      reason,
    };
    const result = await transaction((connection) =>
      once(connection, req, "MOVE_STOCK", operation_id, payload, async (id) => {
        const part = await partFor(connection, req.params.id);
        if (type === "COUNT" && stock_version !== part.stock_version)
          fail("STALE_STOCK", 409);
        if (type !== "IN" && (sid !== null || unit_cost !== null))
          fail("INVALID_FIELDS", 400);
        const supplier =
          type === "IN" ? await supplierFor(connection, sid) : null;
        const delta =
          type === "COUNT"
            ? counted_stock - part.stock
            : type === "IN"
              ? qty
              : -qty;
        return moveStock(connection, part, delta, {
          type,
          ref_type: "MANUAL",
          ref_id: part.id,
          operation_key: "manual:" + id,
          actor_id: req.user.id,
          actor_username: req.user.username,
          reason,
          unit_cost: type==='IN'?unit_cost:undefined,
          supplier_id: supplier?.id,
          supplier_name: supplier?.name,
        });
      }),
    );
    res.status(result.replayed ? 200 : 201).json(result.data);
  });
  app.get("/parts/:id/stock-movements", async (req, res) => {
    admin(req);
    if (!/^[1-9]\d*$/.test(req.params.id)) fail("INVALID_FIELDS", 400);
    const limit = Number(req.query.limit || 30),
      before = req.query.before,
      type = req.query.type;
    if (
      !integer(limit, 100) ||
      limit < 1 ||
      (before !== undefined &&
        (!/^\d+$/.test(before) ||
          !integer(Number(before)) ||
          Number(before) < 1)) ||
      (type !== undefined &&
        !["IN", "OUT", "COUNT", "OPENING", "RETURN"].includes(type))
    )
      fail("INVALID_FIELDS", 400);
    const [[part]] = await db.execute("SELECT id FROM parts WHERE id=?", [
      req.params.id,
    ]);
    if (!part) fail("NOT_FOUND", 404);
    const values = [part.id],
      conditions = ["part_id=?"];
    if (before) {
      conditions.push("id<?");
      values.push(Number(before));
    }
    if (type) {
      conditions.push("type=?");
      values.push(type);
    }
    const [rows] = await db.execute(
      "SELECT * FROM stock_movements WHERE " +
        conditions.join(" AND ") +
        " ORDER BY id DESC LIMIT " +
        (limit + 1),
      values,
    );
    const items = rows.slice(0, limit);
    res.json({
      items,
      next_before: rows.length > limit ? items.at(-1).id : null,
    });
  });
  app.get("/suppliers", async (req, res) => {
    admin(req);
    const [rows] = await db.query("SELECT * FROM suppliers ORDER BY id");
    res.json(rows.map(supplierDto));
  });
  app.post("/suppliers", async (req, res) => {
    admin(req);
    fields(req.body, ["name", "phone", "email", "address", "operation_id"]);
    const payload = {
      name: text(req.body.name, 160, true),
      phone: text(req.body.phone, 30),
      email: text(req.body.email, 254),
      address: text(req.body.address, 255),
    };
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email))
      fail("INVALID_FIELDS", 400);
    const result = await transaction((connection) =>
      once(
        connection,
        req,
        "CREATE_SUPPLIER",
        req.body.operation_id,
        payload,
        async () => {
          const [insert] = await connection.execute(
            "INSERT INTO suppliers(name,phone,email,address) VALUES(?,?,?,?)",
            Object.values(payload),
          );
          const [[supplier]] = await connection.execute(
            "SELECT * FROM suppliers WHERE id=?",
            [insert.insertId],
          );
          return supplierDto(supplier);
        },
      ),
    );
    res.status(result.replayed ? 200 : 201).json(result.data);
  });
  app.patch("/suppliers/:id", async (req, res) => {
    admin(req);
    fields(req.body, [
      "name",
      "phone",
      "email",
      "address",
      "archived",
      "version",
    ]);
    if (
      !/^[1-9]\d*$/.test(req.params.id) ||
      !integer(req.body.version) ||
      req.body.version < 1 ||
      Object.keys(req.body).length < 2
    )
      fail("INVALID_FIELDS", 400);
    const supplier = await transaction(async (connection) => {
      const [[current]] = await connection.execute(
        "SELECT * FROM suppliers WHERE id=? FOR UPDATE",
        [req.params.id],
      );
      if (!current) fail("NOT_FOUND", 404);
      if (current.version !== req.body.version) fail("STALE_SUPPLIER", 409);
      const values = { ...current, ...req.body };
      for (const [key, max] of [
        ["name", 160],
        ["phone", 30],
        ["email", 254],
        ["address", 255],
      ])
        values[key] = text(values[key], max, key === "name");
      if (
        (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) ||
        (req.body.archived !== undefined &&
          typeof req.body.archived !== "boolean")
      )
        fail("INVALID_FIELDS", 400);
      await connection.execute(
        "UPDATE suppliers SET name=?,phone=?,email=?,address=?,archived=?,version=version+1 WHERE id=?",
        [
          values.name,
          values.phone,
          values.email,
          values.address,
          values.archived,
          current.id,
        ],
      );
      return supplierDto({ ...values, version: current.version + 1 });
    });
    res.json(supplier);
  });
}
