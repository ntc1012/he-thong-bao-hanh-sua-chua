export async function migrateQuotes(db) {
  const columns = {
    version: "INT UNSIGNED NOT NULL DEFAULT 1",
    quote_type: "VARCHAR(16) NOT NULL DEFAULT 'BASE'",
    parts_total: "BIGINT UNSIGNED NULL",
    labor_total: "BIGINT UNSIGNED NOT NULL DEFAULT 0",
    fee_total: "BIGINT UNSIGNED NOT NULL DEFAULT 0",
    discount: "BIGINT UNSIGNED NOT NULL DEFAULT 0",
    tax: "BIGINT UNSIGNED NOT NULL DEFAULT 0",
    valid_until: "DATETIME NULL",
    created_at: "DATETIME NULL",
    published_at: "DATETIME NULL",
    decided_at: "DATETIME NULL",
    created_by: "INT UNSIGNED NULL",
    published_by: "INT UNSIGNED NULL",
    resume_status: "VARCHAR(20) NULL",
    replaces_quote_id: "INT UNSIGNED NULL",
    request_key: "CHAR(36) NULL",
    draft_revision: "INT UNSIGNED NOT NULL DEFAULT 1",
  };
  const [existing] = await db.query(
    "SELECT COLUMN_NAME AS name FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quotes'",
  );
  for (const [name, type] of Object.entries(columns))
    if (!existing.some((row) => row.name === name))
      await db.query("ALTER TABLE quotes ADD COLUMN " + name + " " + type);
  await db.query(
    "UPDATE quotes SET parts_total=total WHERE parts_total IS NULL",
  );
  const [indexes] = await db.query("SHOW INDEX FROM quotes");
  if (!indexes.some((row) => row.Key_name === "ticket_version"))
    await db.query(
      "ALTER TABLE quotes ADD UNIQUE KEY ticket_version(ticket_id,version)",
    );
  if (!indexes.some((row) => row.Key_name === "quote_request"))
    await db.query(
      "ALTER TABLE quotes ADD UNIQUE KEY quote_request(request_key)",
    );
  const legacy = indexes.find(
    (row) =>
      row.Column_name === "ticket_id" &&
      row.Non_unique === 0 &&
      indexes.filter((other) => other.Key_name === row.Key_name).length === 1,
  );
  if (legacy) {
    if (!/^[a-zA-Z0-9_]+$/.test(legacy.Key_name))
      throw Error("Unexpected quote index");
    await db.query("ALTER TABLE quotes DROP INDEX `" + legacy.Key_name + "`");
  }
  await db.query(
    "CREATE TABLE IF NOT EXISTS quote_lines(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,quote_id INT UNSIGNED NOT NULL,kind VARCHAR(8) NOT NULL,part_id INT UNSIGNED NULL,description VARCHAR(240) NOT NULL,qty INT UNSIGNED NOT NULL,price BIGINT UNSIGNED NOT NULL,legacy_part_id INT UNSIGNED NULL,UNIQUE KEY legacy_line(quote_id,legacy_part_id),FOREIGN KEY(quote_id) REFERENCES quotes(id),FOREIGN KEY(part_id) REFERENCES parts(id))",
  );
  await db.query(
    "INSERT IGNORE INTO quote_lines(quote_id,kind,part_id,description,qty,price,legacy_part_id) SELECT qi.quote_id,'PART',qi.part_id,p.name,qi.qty,qi.price,qi.part_id FROM quote_items qi JOIN parts p ON p.id=qi.part_id",
  );
  await db.query(
    "CREATE TABLE IF NOT EXISTS quote_operations(operation_id CHAR(36) PRIMARY KEY,ticket_id INT UNSIGNED NOT NULL,quote_id INT UNSIGNED NOT NULL,command VARCHAR(16) NOT NULL,result JSON NOT NULL)",
  );
}
