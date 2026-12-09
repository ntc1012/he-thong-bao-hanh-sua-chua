import { useState } from "react";
import { api } from "./api";
import {
  ActionForm,
  Field,
  Panel,
  Empty,
  LoadState,
  useLoad,
  ErrorMessage,
  money,
  date,
} from "./ui";

const amount = (value) => (value === "" ? null : Number(value));
const cost = (value) =>
  value === null || value === undefined ? "Chưa khai báo" : money(value);
const movementLabels = {
  OPENING: "Tồn đầu",
  IN: "Nhập kho",
  OUT: "Xuất kho",
  COUNT: "Kiểm kê",
  RETURN: "Hoàn kho",
};
function SupplierSelect({ suppliers, selected = "", label = "Nhà cung cấp" }) {
  return (
    <Field label={label}>
      <select name="supplier_id" defaultValue={selected ?? ""}>
        <option value="">Chưa chọn nhà cung cấp</option>
        {suppliers
          .filter((row) => !row.archived || row.id === selected)
          .map((row) => (
            <option value={row.id} key={row.id}>
              {row.name}
              {row.archived ? " · Ngừng hợp tác" : ""}
            </option>
          ))}
      </select>
    </Field>
  );
}
function PartCreate({ suppliers, onSaved }) {
  const [operation] = useState(() => crypto.randomUUID());
  return (
    <Panel title="Thêm linh kiện">
      <ActionForm
        submit="Lưu linh kiện"
        onSubmit={(values) =>
          api("/parts", {
            method: "POST",
            body: {
              name: values.name,
              sku: values.sku || undefined,
              price: Number(values.price),
              stock: Number(values.stock),
              cost_price: amount(values.cost_price),
              low_stock_threshold: Number(values.threshold),
              supplier_id: amount(values.supplier_id),
              operation_id: operation,
            },
          })
        }
        onSuccess={onSaved}
      >
        <Field label="Tên linh kiện" name="name" required maxLength={120} />
        <Field
          label="Mã linh kiện (SKU)"
          name="sku"
          maxLength={64}
          placeholder="Để trống để tạo mã tự động"
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
        />
        <Field
          label="Đơn giá (đồng)"
          name="price"
          type="number"
          required
          min={0}
          max={1000000000}
          step={1}
        />
        <Field
          label="Giá vốn ban đầu (đ)"
          name="cost_price"
          type="number"
          min={0}
          max={1000000000}
          step={1}
        />
        <Field
          label="Số lượng tồn"
          name="stock"
          type="number"
          required
          min={0}
          max={1000000}
          step={1}
          defaultValue={0}
        />
        <Field
          label="Cảnh báo khi tồn không quá"
          name="threshold"
          type="number"
          required
          min={0}
          max={1000000000}
          step={1}
          defaultValue={5}
        />
        <SupplierSelect suppliers={suppliers} />
      </ActionForm>
    </Panel>
  );
}
function StockOperation({ part, suppliers, onSaved }) {
  const [mode, setMode] = useState("IN");
  return (
    <div className="stock-operation">
      <h3>Nhập, xuất và kiểm kê</h3>
      <p className="stock-balance">Tồn hiện tại: {part.stock}</p>
      <div
        className="inventory-actions"
        role="group"
        aria-label="Loại biến động kho"
      >
        {[
          ["IN", "Nhập kho"],
          ["OUT", "Xuất kho"],
          ["COUNT", "Kiểm kê"],
        ].map(([type, label]) => (
          <button
            type="button"
            className={"button " + (mode === type ? "primary" : "quiet")}
            key={type}
            aria-pressed={mode === type}
            onClick={() => setMode(type)}
          >
            {label}
          </button>
        ))}
      </div>
      <MovementForm
        key={mode + ":" + part.stock_version}
        part={part}
        suppliers={suppliers}
        mode={mode}
        onSaved={onSaved}
      />
    </div>
  );
}
function MovementForm({ part, suppliers, mode, onSaved }) {
  const [operation] = useState(() => crypto.randomUUID());
  return (
    <ActionForm
      submit={
        {
          IN: "Ghi nhận nhập kho",
          OUT: "Ghi nhận xuất kho",
          COUNT: "Ghi nhận kiểm kê",
        }[mode]
      }
      onSubmit={(values) =>
        api("/parts/" + part.id + "/stock-movements", {
          method: "POST",
          body: {
            type: mode,
            operation_id: operation,
            reason: values.reason,
            ...(mode === "COUNT"
              ? {
                  counted_stock: Number(values.qty),
                  stock_version: part.stock_version,
                }
              : { qty: Number(values.qty) }),
            ...(mode === "IN"
              ? {
                  unit_cost: amount(values.unit_cost),
                  supplier_id: amount(values.supplier_id),
                }
              : {}),
          },
        })
      }
      onSuccess={onSaved}
    >
      <Field
        label={
          mode === "IN"
            ? "Số lượng nhập"
            : mode === "OUT"
              ? "Số lượng xuất"
              : "Số lượng kiểm đếm"
        }
        name="qty"
        type="number"
        required
        min={mode === "COUNT" ? 0 : 1}
        max={mode === "COUNT" ? 4294967295 : 1000000}
        step={1}
        defaultValue={mode === "COUNT" ? part.stock : 1}
      />
      {mode === "IN" ? (
        <>
          <Field
            label="Đơn giá nhập (đ)"
            name="unit_cost"
            type="number"
            min={0}
            max={1000000000}
            step={1}
            defaultValue={part.cost_price ?? ""}
          />
          <SupplierSelect suppliers={suppliers} selected={part.supplier_id} />
          <p className="muted">
            Đơn giá nhập được lưu theo lần nhập. Giá vốn danh mục do quản lý cập
            nhật riêng.
          </p>
        </>
      ) : null}
      {mode === "COUNT" ? (
        <p className="muted">
          Đếm số còn trong kho, không cộng phần đã xuất theo báo giá. Nếu vừa có
          biến động mới, hãy tải lại kho trước khi kiểm kê.
        </p>
      ) : null}
      <Field label="Lý do biến động">
        <textarea
          name="reason"
          required
          maxLength={1000}
          rows={2}
          placeholder="Phiếu nhập, lý do xuất hoặc kết quả kiểm kê"
        />
      </Field>
    </ActionForm>
  );
}
function HistoryRows({ partId, type, users }) {
  const names = new Map(users.map((user) => [user.id, user.username]));
  const state = useLoad(
    () =>
      api(
        "/parts/" +
          partId +
          "/stock-movements?limit=30" +
          (type ? "&type=" + type : ""),
      ),
    [partId, type],
  );
  const [older, setOlder] = useState([]),
    [next, setNext] = useState(undefined),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  async function more(before) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api(
        "/parts/" +
          partId +
          "/stock-movements?limit=30&before=" +
          before +
          (type ? "&type=" + type : ""),
      );
      setOlder((rows) => [...rows, ...result.items]);
      setNext(result.next_before);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <LoadState state={state}>
      {(data) => {
        const rows = [...data.items, ...older],
          before = next === undefined ? data.next_before : next;
        return (
          <>
            {rows.length ? (
              <div className="table-scroll">
                <table className="stock-history">
                  <thead>
                    <tr>
                      <th>Thời điểm / người thao tác</th>
                      <th>Loại / số lượng</th>
                      <th>Tồn trước → sau</th>
                      <th>Giá vốn / giá nhập</th>
                      <th>Lý do / tham chiếu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {date(row.created_at)}
                          <small>
                            {row.actor_username ||
                              names.get(row.created_by) ||
                              (row.created_by
                                ? "Người dùng #" + row.created_by
                                : "Hệ thống")}
                          </small>
                        </td>
                        <td>
                          {movementLabels[row.type] || row.type}
                          <small>
                            {row.delta === null
                              ? (row.type === "OUT" ? "−" : "+") + row.qty
                              : (row.delta > 0 ? "+" : "") + row.delta}
                          </small>
                        </td>
                        <td>
                          {row.stock_before ?? "—"} → {row.stock_after ?? "—"}
                        </td>
                        <td>{cost(row.unit_cost)}</td>
                        <td>
                          {row.note || "—"}
                          <small>
                            {row.ref_type === "QUOTE"
                              ? "Báo giá #" + row.ref_id
                              : "Thao tác kho"}
                            {row.supplier_name ? " · " + row.supplier_name : ""}
                          </small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>
                Chưa có biến động phù hợp. Lịch sử trước khi nâng cấp có thể
                chưa ghi số tồn trước/sau.
              </Empty>
            )}
            <ErrorMessage error={error} />
            {before ? (
              <button
                type="button"
                className="button quiet"
                disabled={busy}
                onClick={() => more(before)}
              >
                {busy ? "Đang tải…" : "Xem biến động trước"}
              </button>
            ) : null}
          </>
        );
      }}
    </LoadState>
  );
}
function StockHistory({ partId, users }) {
  const [type, setType] = useState("");
  return (
    <div className="inventory-history">
      <h3>Lịch sử biến động</h3>
      <Field label="Lọc lịch sử kho">
        <select value={type} onChange={(event) => setType(event.target.value)}>
          <option value="">Tất cả biến động</option>
          {Object.entries(movementLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <HistoryRows
        key={partId + ":" + type}
        partId={partId}
        type={type}
        users={users}
      />
    </div>
  );
}
function PartDetail({ part, suppliers, users, onSaved, onClose }) {
  return (
    <Panel
      className="inventory-detail"
      title={part.name}
      action={
        <button className="button quiet" type="button" onClick={onClose}>
          Đóng chi tiết
        </button>
      }
    >
      <p className="muted">
        {part.sku} ·{" "}
        {part.archived
          ? "Đã ngừng bán"
          : part.low_stock
            ? "Tồn thấp: cần bổ sung"
            : "Đang bán"}
      </p>
      <ActionForm
        key={part.id + ":" + part.version}
        submit="Lưu thay đổi linh kiện"
        onSubmit={(values) =>
          api("/parts/" + part.id, {
            method: "PATCH",
            body: {
              version: part.version,
              name: values.name,
              sku: values.sku,
              price: Number(values.price),
              cost_price: amount(values.cost_price),
              low_stock_threshold: Number(values.threshold),
              supplier_id: amount(values.supplier_id),
              archived: values.state === "archived",
            },
          })
        }
        onSuccess={onSaved}
      >
        <div className="form-grid">
          <Field
            label="Tên linh kiện chỉnh sửa"
            name="name"
            required
            maxLength={120}
            defaultValue={part.name}
          />
          <Field
            label="Mã SKU chỉnh sửa"
            name="sku"
            required
            maxLength={64}
            pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
            defaultValue={part.sku}
          />
          <Field
            label="Giá bán (đ)"
            name="price"
            type="number"
            required
            min={0}
            max={1000000000}
            step={1}
            defaultValue={part.price}
          />
          <Field
            label="Giá vốn tham chiếu (đ)"
            name="cost_price"
            type="number"
            min={0}
            max={1000000000}
            step={1}
            defaultValue={part.cost_price ?? ""}
          />
          <Field
            label="Ngưỡng cảnh báo tồn thấp"
            name="threshold"
            type="number"
            required
            min={0}
            max={1000000000}
            step={1}
            defaultValue={part.low_stock_threshold}
          />
          <SupplierSelect
            suppliers={suppliers}
            selected={part.supplier_id}
            label="Nhà cung cấp mặc định"
          />
          <Field label="Trạng thái linh kiện">
            <select
              name="state"
              defaultValue={part.archived ? "archived" : "active"}
            >
              <option value="active">Đang bán</option>
              <option value="archived">Ngừng bán</option>
            </select>
          </Field>
        </div>
        <p className="muted">
          Thay giá hoặc ngừng bán chỉ áp dụng cho báo giá mới. Báo giá đã phát
          hành giữ nguyên đơn giá và vẫn có thể được duyệt.
        </p>
      </ActionForm>
      <StockOperation part={part} suppliers={suppliers} onSaved={onSaved} />
      <StockHistory partId={part.id} users={users} />
    </Panel>
  );
}
function SupplierForm({ supplier, onSaved, onClose }) {
  const [operation] = useState(() => crypto.randomUUID());
  return (
    <Panel
      title={supplier ? "Chỉnh sửa nhà cung cấp" : "Thêm nhà cung cấp"}
      action={
        supplier ? (
          <button className="button quiet" type="button" onClick={onClose}>
            Thêm mới
          </button>
        ) : null
      }
    >
      <ActionForm
        submit={supplier ? "Cập nhật nhà cung cấp" : "Lưu nhà cung cấp"}
        onSubmit={(values) =>
          api(supplier ? "/suppliers/" + supplier.id : "/suppliers", {
            method: supplier ? "PATCH" : "POST",
            body: {
              name: values.name,
              phone: values.phone,
              email: values.email,
              address: values.address,
              ...(supplier
                ? {
                    version: supplier.version,
                    archived: values.state === "archived",
                  }
                : { operation_id: operation }),
            },
          })
        }
        onSuccess={onSaved}
      >
        <Field
          label="Tên nhà cung cấp"
          name="name"
          required
          maxLength={160}
          defaultValue={supplier?.name || ""}
        />
        <Field
          label="Điện thoại nhà cung cấp"
          name="phone"
          maxLength={30}
          defaultValue={supplier?.phone || ""}
        />
        <Field
          label="Email nhà cung cấp"
          name="email"
          type="email"
          maxLength={254}
          defaultValue={supplier?.email || ""}
        />
        <Field
          label="Địa chỉ nhà cung cấp"
          name="address"
          maxLength={255}
          defaultValue={supplier?.address || ""}
        />
        {supplier ? (
          <Field label="Trạng thái nhà cung cấp">
            <select
              name="state"
              defaultValue={supplier.archived ? "archived" : "active"}
            >
              <option value="active">Đang hợp tác</option>
              <option value="archived">Ngừng hợp tác</option>
            </select>
          </Field>
        ) : null}
      </ActionForm>
    </Panel>
  );
}

export function Inventory({ users }) {
  const [version, setVersion] = useState(0),
    [view, setView] = useState("parts"),
    [selected, setSelected] = useState(null),
    [supplierId, setSupplier] = useState(null),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("active");
  const refresh = () => setVersion((value) => value + 1);
  const state = useLoad(async () => {
    const [parts, suppliers] = await Promise.all([
      api("/parts?includeArchived=1"),
      api("/suppliers"),
    ]);
    return { parts, suppliers };
  }, [version]);
  return (
    <div className="inventory-workspace">
      <div className="inventory-actions">
        <button
          type="button"
          className={"button " + (view === "parts" ? "primary" : "quiet")}
          aria-pressed={view === "parts"}
          onClick={() => setView("parts")}
        >
          Kho linh kiện
        </button>
        <button
          type="button"
          className={"button " + (view === "suppliers" ? "primary" : "quiet")}
          aria-pressed={view === "suppliers"}
          onClick={() => setView("suppliers")}
        >
          Nhà cung cấp
        </button>
        <button type="button" className="button quiet" onClick={refresh}>
          Tải lại kho
        </button>
      </div>
      <LoadState state={state}>
        {({ parts, suppliers }) => {
          const current = parts.find((row) => row.id === selected),
            supplier = suppliers.find((row) => row.id === supplierId);
          const rows = parts.filter(
            (row) =>
              (filter === "archived"
                ? row.archived
                : !row.archived && (filter !== "low" || row.low_stock)) &&
              (row.name + " " + row.sku)
                .toLocaleLowerCase("vi")
                .includes(search.toLocaleLowerCase("vi")),
          );
          return view === "parts" ? (
            <div className="inventory-layout">
              <div className="stack">
                <Panel title="Danh mục linh kiện">
                  <div className="form-grid inventory-filters">
                    <Field
                      label="Tìm linh kiện"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Tên hoặc mã SKU"
                    />
                    <Field label="Lọc linh kiện">
                      <select
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                      >
                        <option value="active">Đang bán</option>
                        <option value="low">
                          Tồn thấp (
                          {parts.filter((row) => row.low_stock).length})
                        </option>
                        <option value="archived">Ngừng bán</option>
                      </select>
                    </Field>
                  </div>
                  {rows.length ? (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Linh kiện</th>
                            <th>Giá bán / vốn</th>
                            <th>Tồn kho</th>
                            <th>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((part) => (
                            <tr key={part.id}>
                              <td>
                                <strong>{part.name}</strong>
                                <small>
                                  {part.sku}
                                  {part.supplier_name
                                    ? " · " + part.supplier_name
                                    : ""}
                                </small>
                              </td>
                              <td>
                                {money(part.price)}
                                <small>Vốn: {cost(part.cost_price)}</small>
                              </td>
                              <td>
                                <strong>{part.stock}</strong>
                                <small>
                                  {part.archived
                                    ? "Ngừng bán"
                                    : part.low_stock
                                      ? "Tồn thấp"
                                      : "Đủ theo ngưỡng"}{" "}
                                  · Ngưỡng {part.low_stock_threshold}
                                </small>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="button quiet"
                                  aria-label={"Chi tiết linh kiện " + part.name}
                                  onClick={() => setSelected(part.id)}
                                >
                                  Chi tiết
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty>Chưa có linh kiện phù hợp với bộ lọc.</Empty>
                  )}
                </Panel>
                {current ? (
                  <PartDetail
                    users={users}
                    key={current.id}
                    part={current}
                    suppliers={suppliers}
                    onSaved={refresh}
                    onClose={() => setSelected(null)}
                  />
                ) : null}
              </div>
              <PartCreate
                suppliers={suppliers}
                onSaved={(result) => {
                  setSelected(result.id);
                  refresh();
                }}
              />
            </div>
          ) : (
            <div className="inventory-layout">
              <Panel title="Nhà cung cấp đang lưu">
                {suppliers.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Nhà cung cấp</th>
                          <th>Liên hệ</th>
                          <th>Trạng thái</th>
                          <th>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {suppliers.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <strong>{row.name}</strong>
                              <small>{row.address || "Chưa có địa chỉ"}</small>
                            </td>
                            <td>
                              {row.phone || "—"}
                              <small>{row.email || ""}</small>
                            </td>
                            <td>
                              {row.archived ? "Ngừng hợp tác" : "Đang hợp tác"}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="button quiet"
                                aria-label={"Sửa nhà cung cấp " + row.name}
                                onClick={() => setSupplier(row.id)}
                              >
                                Sửa
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>
                    Chưa có nhà cung cấp. Thêm thông tin ở biểu mẫu bên cạnh.
                  </Empty>
                )}
              </Panel>
              <SupplierForm
                key={(supplier?.id || "new") + ":" + (supplier?.version || 0)}
                supplier={supplier}
                onSaved={(result) => {
                  setSupplier(result.id);
                  refresh();
                }}
                onClose={() => setSupplier(null)}
              />
            </div>
          );
        }}
      </LoadState>
    </div>
  );
}
