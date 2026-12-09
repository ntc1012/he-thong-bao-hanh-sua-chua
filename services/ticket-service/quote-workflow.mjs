import { randomUUID } from "node:crypto";

export async function installQuoteWorkflow(db, app, recordHistory) {
  await db.query(
    "CREATE TABLE IF NOT EXISTS quote_intents(ticket_id INT UNSIGNED PRIMARY KEY,operation_id CHAR(36) UNIQUE NOT NULL,quote_id INT UNSIGNED NOT NULL,command VARCHAR(16) NOT NULL,origin_status VARCHAR(20) NOT NULL,actor_id INT UNSIGNED NOT NULL,actor_role VARCHAR(16) NOT NULL,requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,completed_at TIMESTAMP NULL,last_error VARCHAR(1000),FOREIGN KEY(ticket_id) REFERENCES tickets(id))",
  );
  const [[revisionColumn]] = await db.query(
    "SELECT COUNT(*) AS count FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='quote_intents' AND COLUMN_NAME='expected_revision'",
  );
  if (!revisionColumn.count)
    await db.query(
      "ALTER TABLE quote_intents ADD COLUMN expected_revision INT UNSIGNED NULL",
    );
  async function pending(connection, ticketId) {
    const [[row]] = await connection.execute(
      "SELECT ticket_id FROM quote_intents WHERE ticket_id=? AND completed_at IS NULL",
      [ticketId],
    );
    return Boolean(row);
  }
  async function finish(ticketId) {
    const [[intent]] = await db.execute(
      "SELECT * FROM quote_intents WHERE ticket_id=? AND completed_at IS NULL",
      [ticketId],
    );
    if (!intent) return { status: 200, data: { ticket_id: ticketId } };
    try {
      const response = await fetch(
        process.env.PARTS_URL +
          "/internal/quotes/" +
          intent.quote_id +
          "/apply",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-service-key": process.env.SERVICE_KEY,
          },
          body: JSON.stringify(intent),
          signal: AbortSignal.timeout(2500),
        },
      );
      const data = await response.json();
      if (response.status >= 500) throw Error("Quote service unavailable");
      if (
        response.ok &&
        !["DIAGNOSING", "QUOTED", "APPROVED", "REJECTED", "REPAIRING"].includes(
          data.status,
        )
      )
        throw Error("Unexpected quote result");
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        const [[ticket]] = await connection.execute(
          "SELECT * FROM tickets WHERE id=? FOR UPDATE",
          [ticketId],
        );
        const [[current]] = await connection.execute(
          "SELECT operation_id FROM quote_intents WHERE ticket_id=? AND completed_at IS NULL",
          [ticketId],
        );
        if (current?.operation_id === intent.operation_id) {
          if (response.ok) {
            await connection.execute("UPDATE tickets SET status=? WHERE id=?", [
              data.status,
              ticketId,
            ]);
            await recordHistory(
              connection,
              ticketId,
              ticket.status,
              data.status,
              data.note,
              intent.actor_id,
            );
          }
          await connection.execute(
            "UPDATE quote_intents SET completed_at=CURRENT_TIMESTAMP,last_error=? WHERE ticket_id=?",
            [response.ok ? null : data.error, ticketId],
          );
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      return { status: response.status, data };
    } catch (error) {
      await db.execute(
        "UPDATE quote_intents SET last_error=? WHERE ticket_id=? AND operation_id=? AND completed_at IS NULL",
        [String(error.message).slice(0, 1000), ticketId, intent.operation_id],
      );
      return {
        status: 202,
        data: { ticket_id: ticketId, quote_pending: true },
      };
    }
  }
  app.post("/internal/tickets/:id/quote-command", async (req, res) => {
    if (
      !process.env.SERVICE_KEY ||
      req.headers["x-service-key"] !== process.env.SERVICE_KEY
    )
      return res.status(403).json({ error: "FORBIDDEN" });
    const ticketId = Number(req.params.id),
      {
        quote_id,
        command,
        actor_id,
        actor_role,
        expected_revision = null,
      } = req.body || {};
    if (
      !Number.isSafeInteger(ticketId) ||
      ticketId < 1 ||
      !Number.isSafeInteger(quote_id) ||
      quote_id < 1 ||
      !Number.isSafeInteger(actor_id) ||
      actor_id < 1 ||
      !["PUBLISH", "APPROVE", "REJECT", "RETRACT"].includes(command)
    )
      return res.status(400).json({ error: "INVALID_FIELDS" });
    if (
      !(["PUBLISH", "RETRACT"].includes(command)
        ? ["ADMIN", "RECEPTION"].includes(actor_role)
        : actor_role === "CUSTOMER")
    )
      return res.status(403).json({ error: "FORBIDDEN" });
    if (
      command === "PUBLISH" &&
      (!Number.isSafeInteger(expected_revision) || expected_revision < 1)
    )
      return res.status(400).json({ error: "INVALID_FIELDS" });
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [[ticket]] = await connection.execute(
        "SELECT * FROM tickets WHERE id=? FOR UPDATE",
        [ticketId],
      );
      if (!ticket) {
        await connection.rollback();
        return res.status(404).json({ error: "NOT_FOUND" });
      }
      const [[assignment]] = await connection.execute(
        "SELECT ticket_id FROM assignment_intents WHERE ticket_id=? AND completed_at IS NULL",
        [ticketId],
      );
      const [[existing]] = await connection.execute(
        "SELECT * FROM quote_intents WHERE ticket_id=? AND completed_at IS NULL",
        [ticketId],
      );
      if (
        assignment ||
        (existing &&
          (existing.quote_id !== quote_id || existing.command !== command))
      ) {
        await connection.rollback();
        return res.status(409).json({ error: "TICKET_BUSY" });
      }
      const allowed =
        command === "PUBLISH"
          ? ["DIAGNOSING", "QUOTED", "APPROVED", "REPAIRING"]
          : ["QUOTED"];
      if (!existing && !allowed.includes(ticket.status)) {
        await connection.rollback();
        return res.status(409).json({ error: "INVALID_TICKET_STATUS" });
      }
      if (!existing)
        await connection.execute(
          "INSERT INTO quote_intents(ticket_id,operation_id,quote_id,command,origin_status,actor_id,actor_role,expected_revision) VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE operation_id=VALUES(operation_id),quote_id=VALUES(quote_id),command=VALUES(command),origin_status=VALUES(origin_status),actor_id=VALUES(actor_id),actor_role=VALUES(actor_role),expected_revision=VALUES(expected_revision),requested_at=CURRENT_TIMESTAMP,completed_at=NULL,last_error=NULL",
          [
            ticketId,
            randomUUID(),
            quote_id,
            command,
            ticket.status,
            actor_id,
            actor_role,
            expected_revision,
          ],
        );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    const result = await finish(ticketId);
    res.status(result.status).json(result.data);
  });
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const [rows] = await db.query(
        "SELECT ticket_id FROM quote_intents WHERE completed_at IS NULL ORDER BY requested_at LIMIT 20",
      );
      for (const row of rows) await finish(row.ticket_id);
    } catch (error) {
      console.error("Quote reconciliation pending", error.name);
    } finally {
      running = false;
    }
  }, 2000).unref();
  return { pending };
}
