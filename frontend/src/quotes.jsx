import { useState } from "react";
import { api } from "./api";
import { ActionForm, Field, Empty, ErrorMessage, money, date } from "./ui";

const labels = {
  DRAFT: "Bản nháp nội bộ",
  PENDING: "Chờ khách duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Đã từ chối",
  SUPERSEDED: "Đã thay thế",
  WITHDRAWN: "Đã thu hồi",
  DISCARDED: "Đã bỏ bản nháp",
  EXPIRED: "Đã hết hạn",
  CANCELLED: "Đã hủy báo giá",
};
const localDate = (value) => {
  const time = value
    ? new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z")
    : new Date(Date.now() + 7 * 86400000);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

function QuoteEditor({
  ticket,
  parts,
  source,
  draft,
  staff,
  onSaved,
  onClose,
}) {
  const [lines, setLines] = useState(
    () =>
      source?.items.map((item, index) => ({
        ...item,
        key: index,
        unit_price: item.price,
      })) || [{ key: 0, kind: "PART", qty: 1, part_id: "" }],
  );
  const [counter, setCounter] = useState(lines.length);
  const [discount, setDiscount] = useState(source?.discount || 0),
    [tax, setTax] = useState(source?.tax || 0);
  const [expires, setExpires] = useState(localDate(source?.valid_until));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  const [requestKey] = useState(() => crypto.randomUUID());
  const [savedDraft, setSavedDraft] = useState(draft);
  function change(key, values) {
    setLines((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...values } : row)),
    );
  }
  const totals = { PART: 0, LABOR: 0, FEE: 0 };
  for (const line of lines) {
    const price =
      line.kind === "PART"
        ? ticket.is_warranty
          ? 0
          : parts.find((part) => part.id === Number(line.part_id))?.price || 0
        : Number(line.unit_price || 0);
    totals[line.kind] += price * Number(line.qty || 0);
  }
  const subtotal = totals.PART + totals.LABOR + totals.FEE;
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const publish = event.nativeEvent.submitter?.value === "publish";
    setBusy(true);
    setError(null);
    try {
      const body = {
        ticket_id: ticket.id,
        draft: true,
        request_key: requestKey,
        draft_revision: savedDraft?.draft_revision,
        discount: Number(discount),
        tax: Number(tax),
        valid_until: new Date(expires).toISOString(),
        items: lines.map((line) =>
          line.kind === "PART"
            ? {
                kind: "PART",
                part_id: Number(line.part_id),
                qty: Number(line.qty),
              }
            : {
                kind: line.kind,
                description: line.description,
                qty: Number(line.qty),
                unit_price: Number(line.unit_price),
              },
        ),
      };
      const saved = await api(
        savedDraft ? "/quotes/" + savedDraft.id : "/quotes",
        { method: savedDraft ? "PATCH" : "POST", body },
      );
      setSavedDraft(saved);
      if (publish)
        await api("/quotes/" + saved.id + "/publish", {
          method: "POST",
          body: { draft_revision: saved.draft_revision },
        });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  function add(kind) {
    setLines([
      ...lines,
      {
        key: counter,
        kind,
        qty: 1,
        part_id: "",
        description: "",
        unit_price: 0,
      },
    ]);
    setCounter(counter + 1);
  }
  return (
    <form className="form quote-editor" onSubmit={submit}>
      <p className="muted">
        {ticket.is_warranty
          ? "Linh kiện trong bảo hành được tính 0 đồng. "
          : ""}
        Bản nháp chỉ hiển thị nội bộ. Lễ tân hoặc quản lý kiểm tra và phát hành
        cho khách.
      </p>
      {source?.quote_type === "SUPPLEMENT" ||
      ["APPROVED", "REPAIRING"].includes(ticket.status) ? (
        <p className="message">
          Chỉ nhập chi phí phát sinh. Báo giá đã duyệt được giữ nguyên.
        </p>
      ) : null}
      <fieldset disabled={busy}>
        {lines.map((line, index) => (
          <div className="quote-editor-line" key={line.key}>
            <div className="quote-line-heading">
              <strong>
                {line.kind === "PART"
                  ? "Linh kiện"
                  : line.kind === "LABOR"
                    ? "Tiền công"
                    : "Phí khác"}{" "}
                {index + 1}
              </strong>
              <button
                className="button quiet"
                type="button"
                aria-label={"Bỏ dòng " + (index + 1)}
                onClick={() =>
                  setLines(lines.filter((row) => row.key !== line.key))
                }
              >
                Bỏ
              </button>
            </div>
            <div className="quote-line-fields">
              {line.kind === "PART" ? (
                <Field label={"Linh kiện " + (index + 1)}>
                  <select
                    name={"part-" + line.key}
                    required
                    value={line.part_id}
                    onChange={(event) =>
                      change(line.key, { part_id: event.target.value })
                    }
                  >
                    <option value="" disabled>
                      Chọn linh kiện
                    </option>
                    {parts.map((part) => (
                      <option key={part.id} value={part.id}>
                        {part.name} · {money(part.price)} · Còn {part.stock}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <Field
                  label={"Nội dung " + (index + 1)}
                  name={"description-" + line.key}
                  value={line.description}
                  required
                  maxLength={240}
                  onChange={(event) =>
                    change(line.key, { description: event.target.value })
                  }
                />
              )}
              <Field
                label={"Số lượng " + (index + 1)}
                name={"qty-" + line.key}
                type="number"
                min={1}
                max={1000000}
                step={1}
                required
                value={line.qty}
                onChange={(event) =>
                  change(line.key, { qty: event.target.value })
                }
              />
              {line.kind !== "PART" ? (
                <Field
                  label={"Đơn giá " + (index + 1) + " (đ)"}
                  type="number"
                  min={0}
                  max={1000000000}
                  step={1}
                  required
                  value={line.unit_price}
                  onChange={(event) =>
                    change(line.key, { unit_price: event.target.value })
                  }
                />
              ) : null}
            </div>
            {line.kind === "PART" && line.part_id ? (
              <p className="muted quote-stock">
                Đơn giá:{" "}
                {money(
                  ticket.is_warranty
                    ? 0
                    : parts.find((part) => part.id === Number(line.part_id))
                        ?.price,
                )}{" "}
                · Tồn kho:{" "}
                {parts.find((part) => part.id === Number(line.part_id))
                  ?.stock ?? "—"}
              </p>
            ) : null}
          </div>
        ))}
        <div className="quote-add-actions">
          {[
            ["PART", "+ Thêm linh kiện"],
            ["LABOR", "Thêm tiền công"],
            ["FEE", "Thêm phí khác"],
          ].map(([kind, label]) => (
            <button
              type="button"
              className="button quiet"
              key={kind}
              disabled={lines.length >= 50}
              onClick={() => add(kind)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="form-grid quote-adjustments">
          <Field
            label="Giảm giá (đ)"
            type="number"
            min={0}
            max={subtotal}
            step={1}
            required
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
          />
          <Field
            label="Thuế (đ)"
            type="number"
            min={0}
            max={1000000000}
            step={1}
            required
            value={tax}
            onChange={(event) => setTax(event.target.value)}
          />
          <Field
            label="Hạn phản hồi"
            type="datetime-local"
            required
            value={expires}
            onChange={(event) => setExpires(event.target.value)}
          />
        </div>
        <dl className="quote-totals">
          <div>
            <dt>Linh kiện</dt>
            <dd>{money(totals.PART)}</dd>
          </div>
          <div>
            <dt>Tiền công và phí</dt>
            <dd>{money(totals.LABOR + totals.FEE)}</dd>
          </div>
          <div className="quote-total">
            <dt>Tổng báo giá dự kiến</dt>
            <dd>{money(subtotal - Number(discount) + Number(tax))}</dd>
          </div>
        </dl>
        <ErrorMessage error={error} />
        <div className="quote-add-actions">
          <button
            className={"button " + (staff ? "quiet" : "primary")}
            type="submit"
            value="save"
          >
            {busy
              ? "Đang xử lý…"
              : draft
                ? "Cập nhật bản nháp"
                : "Lưu bản nháp"}
          </button>
          {staff ? (
            <button className="button primary" type="submit" value="publish">
              {busy ? "Đang xử lý…" : "Phát hành báo giá"}
            </button>
          ) : null}
          {onClose ? (
            <button type="button" className="button quiet" onClick={onClose}>
              Đóng trình soạn
            </button>
          ) : null}
        </div>
      </fieldset>
    </form>
  );
}

export function QuoteWorkbench({ ticket, quotes, parts, user, onSaved }) {
  const staff = ["ADMIN", "RECEPTION"].includes(user.role),
    technician = user.role === "TECHNICIAN";
  const [selected, setSelected] = useState(quotes[0]?.id),
    [editing, setEditing] = useState(false);
  const quote = quotes.find((row) => row.id === Number(selected)) || quotes[0];
  const draft = quotes.find((row) => row.status === "DRAFT");
  const pending = quotes.find((row) => row.status === "PENDING");
  const blocked =
    ticket.quote_pending ||
    ticket.assignment_pending ||
    ticket.status === "CANCELLING";
  const canCreate =
    (staff || technician) &&
    ["DIAGNOSING", "QUOTED", "APPROVED", "REPAIRING"].includes(ticket.status) &&
    !blocked;
  const approved = quotes
    .filter((row) => row.status === "APPROVED")
    .reduce((sum, row) => sum + Number(row.total), 0);
  const editable =
    draft &&
    quote?.id === draft.id &&
    (staff || draft.created_by === user.id) &&
    canCreate;
  const initialEditor = !quotes.length && canCreate;
  const supplement = quotes.some((row) => row.status === "APPROVED");
  return (
    <div className="quote-workbench">
      {ticket.quote_pending ? (
        <p className="message" role="status">
          Đang đồng bộ báo giá và kho. Vui lòng chờ trước khi tiếp tục xử lý
          phiếu.
        </p>
      ) : null}
      {quotes.length > 1 ? (
        <Field label="Phiên bản báo giá">
          <select
            value={quote.id}
            onChange={(event) => {
              setSelected(Number(event.target.value));
              setEditing(false);
            }}
          >
            {quotes.map((row) => (
              <option value={row.id} key={row.id}>
                Phiên bản {row.version} ·{" "}
                {row.quote_type === "SUPPLEMENT" ? "Bổ sung" : "Ban đầu"} ·{" "}
                {labels[row.status]}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {quote ? (
        <>
          <div className="quote-summary">
            <div>
              <span>
                Báo giá #{quote.id} · Phiên bản {quote.version}
                {quote.quote_type === "SUPPLEMENT" ? " · Bổ sung" : ""}
              </span>
              <strong>{money(quote.total)}</strong>
            </div>
            <span className="status">{labels[quote.status]}</span>
          </div>
          {quote.valid_until ? (
            <p className="muted">Hạn phản hồi: {date(quote.valid_until)}</p>
          ) : null}
          {quote.published_at ? (
            <p className="muted">Phát hành: {date(quote.published_at)}</p>
          ) : null}
          {!editable ? (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Hạng mục</th>
                      <th>Số lượng</th>
                      <th>Đơn giá</th>
                      <th>Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quote.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.name}
                          <span className="quote-item-kind">
                            {item.kind === "PART"
                              ? "Linh kiện"
                              : item.kind === "LABOR"
                                ? "Tiền công"
                                : "Phí khác"}
                          </span>
                        </td>
                        <td>{item.qty}</td>
                        <td>{money(item.price)}</td>
                        <td>{money(item.qty * item.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <dl className="quote-totals">
                <div>
                  <dt>Linh kiện</dt>
                  <dd>{money(quote.parts_total)}</dd>
                </div>
                <div>
                  <dt>Tiền công</dt>
                  <dd>{money(quote.labor_total)}</dd>
                </div>
                <div>
                  <dt>Phí khác</dt>
                  <dd>{money(quote.fee_total)}</dd>
                </div>
                <div>
                  <dt>Giảm giá</dt>
                  <dd>−{money(quote.discount)}</dd>
                </div>
                <div>
                  <dt>Thuế</dt>
                  <dd>{money(quote.tax)}</dd>
                </div>
                <div className="quote-total">
                  <dt>Tổng phiên bản này</dt>
                  <dd>{money(quote.total)}</dd>
                </div>
              </dl>
            </>
          ) : null}
          {user.role === "CUSTOMER" &&
          quote.id === pending?.id &&
          ticket.status === "QUOTED" &&
          !blocked ? (
            <div className="decision-forms">
              <ActionForm
                submit="Đồng ý báo giá"
                onSubmit={() =>
                  api("/quotes/" + quote.id + "/approve", {
                    method: "PATCH",
                    body: {},
                  })
                }
                onSuccess={onSaved}
              />
              <ActionForm
                submit="Từ chối báo giá"
                onSubmit={() =>
                  api("/quotes/" + quote.id + "/reject", {
                    method: "PATCH",
                    body: {},
                  })
                }
                onSuccess={onSaved}
              />
            </div>
          ) : null}
          {staff && quote.id === pending?.id && !blocked ? (
            <details>
              <summary>Thu hồi báo giá đang chờ duyệt</summary>
              <p className="muted">
                Khách sẽ không thể duyệt phiên bản này. Có thể lập phiên bản mới
                sau khi thu hồi.
              </p>
              <ActionForm
                submit="Xác nhận thu hồi báo giá"
                onSubmit={() =>
                  api("/quotes/" + quote.id + "/retract", {
                    method: "POST",
                    body: {},
                  })
                }
                onSuccess={onSaved}
              />
            </details>
          ) : null}
        </>
      ) : !initialEditor ? (
        <Empty>Chưa có báo giá cho phiếu này.</Empty>
      ) : null}
      {approved > 0 ? (
        <p className="quote-approved-total">
          Tổng chi phí đã duyệt: <strong>{money(approved)}</strong>
        </p>
      ) : null}
      {editable || initialEditor || editing ? (
        <QuoteEditor
          key={draft?.id || "new"}
          ticket={ticket}
          parts={parts}
          source={editable ? quote : !supplement ? pending : undefined}
          draft={editable ? quote : undefined}
          staff={staff}
          onSaved={onSaved}
          onClose={editing ? () => setEditing(false) : undefined}
        />
      ) : canCreate ? (
        <button
          className="button quiet"
          type="button"
          onClick={() => {
            if (draft) setSelected(draft.id);
            else setEditing(true);
          }}
        >
          {draft
            ? "Mở bản nháp"
            : supplement
              ? "Lập báo giá bổ sung"
              : "Tạo phiên bản mới"}
        </button>
      ) : null}
      {editable ? (
        <details>
          <summary>Bỏ bản nháp</summary>
          <ActionForm
            submit="Xác nhận bỏ bản nháp"
            onSubmit={() =>
              api("/quotes/" + draft.id + "/retract", {
                method: "POST",
                body: {},
              })
            }
            onSuccess={onSaved}
          />
        </details>
      ) : null}
    </div>
  );
}
