import { useEffect, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Plus,
  RefreshCw,
  ClipboardList,
  Clock3,
  Wrench,
  PackageCheck,
  Monitor,
  ArrowUpRight,
} from "lucide-react";
import { api } from "./api";
import {
  ActionForm,
  Field,
  Panel,
  Status,
  Empty,
  LoadState,
  useLoad,
  statuses,
  money,
  date,
  ErrorMessage,
  TicketJourney,
} from "./ui";

export function Tickets({ user }) {
  const [version, setVersion] = useState(0),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState("");
  const staff = ["ADMIN", "RECEPTION"].includes(user.role);
  const state = useLoad(async () => {
    if (user.role === "TECHNICIAN") {
      const assignments = await api("/technicians/" + user.id + "/tickets");
      return {
        tickets: await Promise.all(
          assignments.map((row) => api("/tickets/" + row.ticket_id)),
        ),
        customers: [],
        devices: [],
      };
    }
    const [tickets, customers, devices] = await Promise.all([
      api("/tickets").catch((error) => {
        if (user.role === "CUSTOMER" && error.status === 404)
          throw new Error(
            "Tài khoản chưa liên kết hồ sơ khách hàng. Vui lòng liên hệ quản lý.",
          );
        throw error;
      }),
      staff ? api("/customers") : [],
      staff ? api("/devices") : [],
    ]);
    return { tickets, customers, devices };
  }, [version, user.id]);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            {user.role === "CUSTOMER"
              ? "Phiếu của tôi"
              : user.role === "TECHNICIAN"
                ? "Phiếu được giao"
                : "Phiếu sửa chữa"}
          </h1>
          <p className="muted">
            Theo dõi thiết bị và xử lý công việc trong ngày.
          </p>
        </div>
        {staff ? (
          <Link className="button primary" to="/intake">
            <Plus size={18} aria-hidden="true" />
            Tiếp nhận thiết bị
          </Link>
        ) : null}
      </div>
      <LoadState state={state}>
        {({ tickets, customers, devices }) => {
          const customersById = new Map(customers.map((row) => [row.id, row])),
            devicesById = new Map(devices.map((row) => [row.id, row]));
          const filtered = tickets.filter((row) => {
            const customer = customersById.get(row.customer_id) || row.customer,
              device = devicesById.get(row.device_id) || row.device;
            return (
              (!status || row.status === status) &&
              [
                row.code,
                row.issue,
                customer?.name,
                device?.name,
                device?.serial,
              ]
                .join(" ")
                .toLocaleLowerCase("vi")
                .includes(search.toLocaleLowerCase("vi"))
            );
          });
          return (
            <>
              <div className="metrics">
                <button
                  type="button"
                  className={!status ? "selected" : ""}
                  aria-pressed={!status}
                  onClick={() => setStatus("")}
                >
                  <span>
                    <ClipboardList size={18} aria-hidden="true" />
                    Tất cả phiếu
                  </span>
                  <strong>{tickets.length}</strong>
                  <small>Xem tất cả phiếu</small>
                </button>
                <button
                  type="button"
                  className={status === "QUOTED" ? "selected" : ""}
                  aria-pressed={status === "QUOTED"}
                  onClick={() => setStatus("QUOTED")}
                >
                  <span>
                    <Clock3 size={18} aria-hidden="true" />
                    Chờ duyệt giá
                  </span>
                  <strong>
                    {tickets.filter((row) => row.status === "QUOTED").length}
                  </strong>
                  <small>Cần khách hàng xác nhận</small>
                </button>
                <button
                  type="button"
                  className={status === "REPAIRING" ? "selected" : ""}
                  aria-pressed={status === "REPAIRING"}
                  onClick={() => setStatus("REPAIRING")}
                >
                  <span>
                    <Wrench size={18} aria-hidden="true" />
                    Đang sửa chữa
                  </span>
                  <strong>
                    {tickets.filter((row) => row.status === "REPAIRING").length}
                  </strong>
                  <small>Đã bắt đầu thực hiện</small>
                </button>
                <button
                  type="button"
                  className={status === "DONE" ? "selected" : ""}
                  aria-pressed={status === "DONE"}
                  onClick={() => setStatus("DONE")}
                >
                  <span>
                    <PackageCheck size={18} aria-hidden="true" />
                    Chờ trả máy
                  </span>
                  <strong>
                    {tickets.filter((row) => row.status === "DONE").length}
                  </strong>
                  <small>Sẵn sàng bàn giao</small>
                </button>
              </div>
              <Panel
                title="Danh sách phiếu"
                action={
                  <button
                    className="button quiet"
                    onClick={() => setVersion(version + 1)}
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    Làm mới
                  </button>
                }
              >
                <div className="filters">
                  <Field
                    label="Tìm phiếu"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Mã phiếu, thiết bị, khách hàng…"
                  />
                  <Field label="Trạng thái">
                    <select
                      value={status}
                      onChange={(event) => setStatus(event.target.value)}
                    >
                      <option value="">Tất cả trạng thái</option>
                      {Object.entries(statuses).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <span className="result-count">{filtered.length} phiếu</span>
                </div>
                {filtered.length ? (
                  <div className="table-scroll">
                    <table
                      className="ticket-table"
                      aria-label="Danh sách phiếu sửa chữa"
                    >
                      <thead>
                        <tr>
                          <th>Mã phiếu / Tiếp nhận</th>
                          <th>Thiết bị</th>
                          <th>Khách hàng</th>
                          <th>Trạng thái</th>
                          <th>Bảo hành</th>
                          <th>
                            <span className="sr-only">Chi tiết</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((row) => (
                          <tr key={row.id}>
                            <td data-label="Mã phiếu">
                              <Link
                                className="ticket-code"
                                to={"/tickets/" + row.id}
                              >
                                #{row.id} · {row.code.slice(0, 8).toUpperCase()}
                              </Link>
                              <small>{date(row.created_at)}</small>
                            </td>
                            <td data-label="Thiết bị">
                              <div className="device-cell">
                                <span className="device-symbol">
                                  <Monitor size={19} aria-hidden="true" />
                                </span>
                                <div>
                                  <strong>
                                    {devicesById.get(row.device_id)?.name ||
                                      row.device?.name ||
                                      "Thiết bị #" + row.device_id}
                                  </strong>
                                  <small className="serial">
                                    {devicesById.get(row.device_id)?.serial ||
                                      row.device?.serial ||
                                      "Serial trên phiếu tiếp nhận"}
                                  </small>
                                  <small className="truncate">
                                    {row.issue}
                                  </small>
                                </div>
                              </div>
                            </td>
                            <td data-label="Khách hàng">
                              {customersById.get(row.customer_id)?.name ||
                                row.customer?.name ||
                                "Khách #" + row.customer_id}
                            </td>
                            <td data-label="Trạng thái">
                              <Status value={row.status} />
                            </td>
                            <td data-label="Dịch vụ">
                              {row.is_warranty
                                ? "Còn bảo hành"
                                : "Sửa tính phí"}
                            </td>
                            <td>
                              <Link
                                className="text-link"
                                to={"/tickets/" + row.id}
                                aria-label={"Mở phiếu " + row.id}
                              >
                                Mở phiếu
                                <ArrowUpRight size={15} aria-hidden="true" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>
                    {tickets.length
                      ? "Chưa có phiếu khớp bộ lọc."
                      : "Chưa có phiếu sửa chữa trong danh sách của bạn."}
                  </Empty>
                )}
              </Panel>
            </>
          );
        }}
      </LoadState>
    </>
  );
}

export function Intake() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [version, setVersion] = useState(0),
    [customerId, setCustomerId] = useState(params.get("customer") || ""),
    [deviceId, setDeviceId] = useState(params.get("device") || "");
  const state = useLoad(async () => {
    const [customers, devices] = await Promise.all([
      api("/customers"),
      api("/devices"),
    ]);
    return { customers, devices };
  }, [version]);
  const warranty = useLoad(async () => {
    if (!deviceId) return null;
    const device = await api("/devices/" + deviceId);
    return api("/warranty/check?serial=" + encodeURIComponent(device.serial));
  }, [deviceId]);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Tiếp nhận thiết bị</h1>
          <p className="muted">
            Chọn khách hàng, thiết bị và ghi nhận tình trạng ban đầu.
          </p>
        </div>
        <Link className="text-link" to="/tickets">
          Về danh sách phiếu
        </Link>
      </div>
      <LoadState state={state}>
        {({ customers, devices }) => (
          <div className="intake-grid">
            <div className="stack">
              <Panel title="Khách hàng">
                <Field label="Hồ sơ khách hàng">
                  <select
                    value={customerId}
                    onChange={(event) => {
                      setCustomerId(event.target.value);
                      setDeviceId("");
                    }}
                    required
                  >
                    <option value="">Chọn khách hàng</option>
                    {customers.map((row) => (
                      <option value={row.id} key={row.id}>
                        {row.name} · {row.phone}
                      </option>
                    ))}
                  </select>
                </Field>
                <details className="inline-details">
                  <summary>Thêm khách hàng mới</summary>
                  <ActionForm
                    submit="Lưu khách hàng"
                    onSubmit={(values) =>
                      api("/customers", {
                        method: "POST",
                        body: {
                          ...values,
                          email: values.email || null,
                          address: values.address || null,
                        },
                      })
                    }
                    onSuccess={(value) => {
                      setCustomerId(String(value.id));
                      setDeviceId("");
                      setVersion(version + 1);
                    }}
                  >
                    <div className="form-grid">
                      <Field
                        label="Họ và tên"
                        name="name"
                        required
                        maxLength={120}
                      />
                      <Field
                        label="Số điện thoại"
                        name="phone"
                        required
                        maxLength={30}
                        type="tel"
                      />
                      <Field
                        label="Email"
                        name="email"
                        type="email"
                        maxLength={254}
                      />
                      <Field label="Địa chỉ" name="address" maxLength={255} />
                    </div>
                  </ActionForm>
                </details>
              </Panel>
              <Panel title="Thiết bị">
                <Field label="Thiết bị của khách">
                  <select
                    value={deviceId}
                    disabled={!customerId}
                    onChange={(event) => setDeviceId(event.target.value)}
                  >
                    <option value="">Chọn thiết bị</option>
                    {devices
                      .filter((row) => String(row.customer_id) === customerId)
                      .map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name} · {row.serial}
                        </option>
                      ))}
                  </select>
                </Field>
                {customerId ? (
                  <details className="inline-details">
                    <summary>Đăng ký thiết bị mới</summary>
                    <ActionForm
                      submit="Lưu thiết bị"
                      onSubmit={(values) =>
                        api("/devices", {
                          method: "POST",
                          body: { ...values, customer_id: Number(customerId) },
                        })
                      }
                      onSuccess={(value) => {
                        setDeviceId(String(value.id));
                        setVersion(version + 1);
                      }}
                    >
                      <div className="form-grid">
                        <Field
                          label="Tên thiết bị"
                          name="name"
                          required
                          maxLength={120}
                        />
                        <Field
                          label="Hãng"
                          name="brand"
                          required
                          maxLength={120}
                        />
                        <Field
                          label="Serial"
                          name="serial"
                          required
                          maxLength={120}
                        />
                        <Field
                          label="Ngày mua"
                          name="purchase_date"
                          type="date"
                          required
                          max={new Date().toLocaleDateString("en-CA", {
                            timeZone: "Asia/Bangkok",
                          })}
                        />
                      </div>
                    </ActionForm>
                  </details>
                ) : (
                  <p className="muted">
                    Chọn khách hàng trước khi đăng ký thiết bị.
                  </p>
                )}
              </Panel>
              <Panel title="Tình trạng tiếp nhận">
                <ActionForm
                  submit="Tạo phiếu tiếp nhận"
                  onSubmit={(values) => {
                    if (!customerId || !deviceId)
                      throw new Error("Vui lòng chọn khách hàng và thiết bị.");
                    if (
                      !customers.some((row) => String(row.id) === customerId) ||
                      !devices.some(
                        (row) =>
                          String(row.id) === deviceId &&
                          String(row.customer_id) === customerId,
                      )
                    )
                      throw new Error(
                        "Hồ sơ hoặc thiết bị không còn phù hợp. Vui lòng chọn lại.",
                      );
                    return api("/tickets", {
                      method: "POST",
                      body: {
                        customer_id: Number(customerId),
                        device_id: Number(deviceId),
                        issue: values.issue,
                      },
                    });
                  }}
                  onSuccess={(ticket) => navigate("/tickets/" + ticket.id)}
                >
                  <Field label="Mô tả lỗi">
                    <textarea
                      name="issue"
                      required
                      maxLength={4000}
                      rows={5}
                      placeholder="Biểu hiện lỗi, tình trạng máy và yêu cầu của khách…"
                    />
                  </Field>
                </ActionForm>
              </Panel>
            </div>
            <aside className="stack">
              <Panel title="Thông tin bảo hành">
                <LoadState state={warranty}>
                  {(result) =>
                    result ? (
                      <>
                        <span
                          className={
                            "warranty-indicator " +
                            (result.is_warranty ? "covered" : "")
                          }
                        >
                          {result.is_warranty
                            ? "Còn bảo hành"
                            : "Sửa chữa tính phí"}
                        </span>
                        <p className="muted">
                          {result.reason === "NO_POLICY"
                            ? "Hãng chưa có chính sách bảo hành."
                            : result.expires_on
                              ? "Hết hạn ngày " + result.expires_on
                              : "Chưa xác định ngày hết hạn."}
                        </p>
                      </>
                    ) : (
                      <Empty>Chọn thiết bị để kiểm tra bảo hành.</Empty>
                    )
                  }
                </LoadState>
              </Panel>
              <div className="help-note">
                <strong>Hồ sơ được lưu theo từng bước</strong>
                <p>
                  Khách hàng và thiết bị đã lưu có thể chọn lại khi tiếp nhận
                  lần sau.
                </p>
              </div>
            </aside>
          </div>
        )}
      </LoadState>
    </>
  );
}

function QuoteBuilder({ ticket, parts, onSaved }) {
  const [lines, setLines] = useState([{ key: 0 }]),
    [counter, setCounter] = useState(1);
  return (
    <ActionForm
      submit="Phát hành báo giá"
      onSubmit={(values) =>
        api("/quotes", {
          method: "POST",
          body: {
            ticket_id: ticket.id,
            items: lines.map((line) => ({
              part_id: Number(values["part-" + line.key]),
              qty: Number(values["qty-" + line.key]),
            })),
          },
        })
      }
      onSuccess={onSaved}
    >
      <p className="muted">
        {ticket.is_warranty
          ? "Linh kiện trong bảo hành được tính 0 đồng."
          : "Đơn giá lấy từ danh mục linh kiện, tính bằng đồng Việt Nam."}
      </p>
      {lines.map((line, index) => (
        <div className="quote-line" key={line.key}>
          <Field label={"Linh kiện " + (index + 1)}>
            <select name={"part-" + line.key} required defaultValue="">
              <option value="" disabled>
                Chọn linh kiện
              </option>
              {parts.map((part) => (
                <option value={part.id} key={part.id}>
                  {part.name} · {money(part.price)} · Còn {part.stock}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label={"Số lượng " + (index + 1)}
            name={"qty-" + line.key}
            type="number"
            min={1}
            max={1000000}
            step={1}
            required
            defaultValue={1}
          />
          <button
            type="button"
            className="button quiet"
            aria-label={"Bỏ linh kiện " + (index + 1)}
            onClick={() =>
              setLines(lines.filter((row) => row.key !== line.key))
            }
          >
            Bỏ
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button quiet"
        disabled={lines.length >= 50}
        onClick={() => {
          setLines([...lines, { key: counter }]);
          setCounter(counter + 1);
        }}
      >
        + Thêm linh kiện
      </button>
      {lines.length === 0 ? (
        <p className="muted">
          Báo giá không dùng linh kiện có tổng tiền 0 đồng.
        </p>
      ) : null}
    </ActionForm>
  );
}

export function TicketDetail({ user }) {
  const { id } = useParams();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((value) => value + 1);
  const staff = ["ADMIN", "RECEPTION"].includes(user.role);
  const state = useLoad(async () => {
    const ticket = await api("/tickets/" + id);
    const [history, quotes, notifications] = await Promise.all([
      api("/tickets/" + id + "/history"),
      api("/quotes?ticketId=" + id).catch((error) => {
        if (ticket.status === "CANCELLING" && error.status === 503) return null;
        throw error;
      }),
      api("/notifications?ticketId=" + id)
        .then((rows) => ({ rows, error: null }))
        .catch((error) => ({ rows: [], error })),
    ]);
    const [quote, parts, technicians, assignment, notes] = await Promise.all([
      quotes?.length
        ? api("/quotes/" + quotes[0].id).catch((error) => {
            if (ticket.status === "CANCELLING" && error.status === 503)
              return null;
            throw error;
          })
        : null,
      user.role !== "CUSTOMER"
        ? api("/parts").catch((error) => {
            if (ticket.status === "CANCELLING" && error.status === 503)
              return [];
            throw error;
          })
        : [],
      staff ? api("/auth/technicians") : [],
      user.role !== "CUSTOMER"
        ? api("/assignments/" + id).catch((err) => {
            if (
              err.status === 404 ||
              (ticket.assignment_pending && err.status === 503)
            )
              return null;
            throw err;
          })
        : null,
      api("/technician-tickets/" + id).catch((err) => {
        if (
          err.status === 403 ||
          err.status === 404 ||
          (ticket.assignment_pending && err.status === 503)
        )
          return null;
        throw err;
      }),
    ]);
    return {
      ticket,
      history,
      quote,
      quoteUnavailable:
        quotes === null || (Boolean(quotes?.length) && quote === null),
      notifications: notifications.rows,
      notificationError: notifications.error,
      parts,
      technicians,
      assignment,
      notes,
      customer: ticket.customer,
      device: ticket.device,
    };
  }, [id, version, user.id]);
  useEffect(() => {
    if (
      state.data?.ticket.status !== "CANCELLING" &&
      !state.data?.ticket.assignment_pending
    )
      return;
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [state.data?.ticket.status, state.data?.ticket.assignment_pending]);
  return (
    <>
      <Link className="text-link back-link" to="/tickets">
        Về danh sách phiếu
      </Link>
      <LoadState state={state}>
        {({
          ticket,
          history,
          quote,
          quoteUnavailable,
          notifications,
          notificationError,
          parts,
          technicians,
          assignment,
          notes,
          customer,
          device,
        }) => {
          const technician = user.role === "TECHNICIAN";
          const nextStatus = ticket.actions?.transitions.find(
            (status) => status !== "CANCELLED",
          );
          const next = nextStatus
            ? [
                nextStatus,
                {
                  DIAGNOSING: "Bắt đầu chẩn đoán",
                  REPAIRING: "Bắt đầu sửa chữa",
                  DONE: "Hoàn tất sửa chữa",
                  DELIVERED:
                    ticket.status === "REJECTED"
                      ? "Trả máy cho khách"
                      : "Xác nhận trả máy",
                }[nextStatus],
              ]
            : null;
          return (
            <>
              <div className="page-heading">
                <div>
                  <h1>Phiếu #{ticket.id}</h1>
                  <p className="code full-code">{ticket.code}</p>
                </div>
                <div className="heading-actions">
                  <Status value={ticket.status} />
                  <button className="button quiet" onClick={refresh}>
                    Tải lại phiếu
                  </button>
                </div>
              </div>
              <TicketJourney status={ticket.status} history={history} />
              {ticket.status === "CANCELLING" ? (
                <p className="message" role="status">
                  Yêu cầu hủy đã được ghi nhận. Hệ thống đang hoàn tất xử lý kho
                  và sẽ tự cập nhật phiếu.
                </p>
              ) : null}
              {ticket.assignment_pending ? (
                <p className="message" role="status">
                  Yêu cầu phân công đã được ghi nhận. Vui lòng chờ hoàn tất bàn
                  giao trước khi tiếp tục xử lý phiếu.
                </p>
              ) : null}
              <div className="detail-grid">
                <div className="stack">
                  <Panel title="Thông tin tiếp nhận">
                    <div className="info-grid">
                      <div>
                        <span>Khách hàng</span>
                        <strong>
                          {customer?.name || "Khách #" + ticket.customer_id}
                        </strong>
                      </div>
                      <div>
                        <span>Thiết bị</span>
                        <strong>
                          {device?.name || "Thiết bị #" + ticket.device_id}
                        </strong>
                      </div>
                      <div>
                        <span>Serial</span>
                        <strong>{device?.serial || "—"}</strong>
                      </div>
                      <div>
                        <span>Bảo hành</span>
                        <strong>
                          {ticket.is_warranty
                            ? "Còn bảo hành"
                            : "Sửa chữa tính phí"}
                        </strong>
                      </div>
                      <div>
                        <span>Tiếp nhận lúc</span>
                        <strong>{date(ticket.created_at)}</strong>
                      </div>
                      <div>
                        <span>Kỹ thuật viên</span>
                        <strong>
                          {technicians.find(
                            (row) => row.id === assignment?.technician_id,
                          )?.username ||
                            (assignment
                              ? "KTV #" + assignment.technician_id
                              : "Chưa hiển thị")}
                        </strong>
                      </div>
                    </div>
                    <div className="issue">
                      <span>Mô tả lỗi</span>
                      <p>{ticket.issue}</p>
                    </div>
                  </Panel>
                  {ticket.actions?.can_reassign ? (
                    <Panel title="Phân công kỹ thuật viên">
                      <ActionForm
                        submit="Lưu phân công"
                        onSubmit={(values) =>
                          api("/tickets/" + ticket.id + "/assignment", {
                            method: "POST",
                            body: {
                              ticket_id: ticket.id,
                              technician_id: Number(values.technician_id),
                              reason: values.reason || null,
                            },
                          })
                        }
                        onSuccess={refresh}
                      >
                        <Field label="Kỹ thuật viên">
                          <select
                            name="technician_id"
                            required
                            defaultValue={assignment?.technician_id || ""}
                          >
                            <option value="" disabled>
                              Chọn kỹ thuật viên
                            </option>
                            {technicians.map((row) => (
                              <option key={row.id} value={row.id}>
                                {row.username}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {assignment ? (
                          <Field
                            label="Lý do phân công lại"
                            name="reason"
                            required
                            maxLength={1000}
                            placeholder="Ví dụ: kỹ thuật viên đổi ca, cần chuyển người xử lý"
                          />
                        ) : null}
                      </ActionForm>
                    </Panel>
                  ) : null}
                  {assignment?.history?.length ? (
                    <Panel title="Lịch sử phân công">
                      <ol className="timeline">
                        {assignment.history.map((event) => (
                          <li key={event.id}>
                            <strong>
                              {event.from_technician_id
                                ? (event.from_username ||
                                    "KTV #" + event.from_technician_id) + " → "
                                : "Giao cho "}
                              {event.to_username ||
                                technicians.find(
                                  (row) => row.id === event.to_technician_id,
                                )?.username ||
                                "KTV #" + event.to_technician_id}
                            </strong>
                            <time>{date(event.assigned_at)}</time>
                            {event.assigned_by_username ? (
                              <p>
                                Người phân công: {event.assigned_by_username}
                              </p>
                            ) : null}
                            {event.reason ? <p>{event.reason}</p> : null}
                          </li>
                        ))}
                      </ol>
                    </Panel>
                  ) : null}
                  {next ? (
                    <Panel title="Cập nhật công việc">
                      <ActionForm
                        submit={next[1]}
                        onSubmit={(values) =>
                          api("/tickets/" + id + "/status", {
                            method: "PATCH",
                            body: {
                              status: next[0],
                              note: values.note || null,
                            },
                          })
                        }
                        onSuccess={refresh}
                      >
                        <Field label="Ghi chú" name="note" maxLength={1000} />
                      </ActionForm>
                    </Panel>
                  ) : null}
                  <Panel title="Chẩn đoán & tiến độ">
                    {notes?.diagnoses.length ? (
                      notes.diagnoses.map((row) => (
                        <div className="note-item" key={row.id}>
                          <strong>{row.content}</strong>
                          <p className="muted">
                            Dự kiến {row.est_days} ngày · {date(row.created_at)}
                          </p>
                        </div>
                      ))
                    ) : (
                      <p className="muted">Chưa có chẩn đoán.</p>
                    )}
                    {notes?.progress.map((row) => (
                      <div className="note-item" key={row.id}>
                        <p>{row.note}</p>
                        <small>{date(row.created_at)}</small>
                      </div>
                    ))}
                    {technician &&
                    !ticket.assignment_pending &&
                    ticket.status === "DIAGNOSING" ? (
                      <ActionForm
                        submit="Lưu chẩn đoán"
                        onSubmit={(values) =>
                          api("/diagnoses", {
                            method: "POST",
                            body: {
                              ticket_id: ticket.id,
                              content: values.content,
                              est_days: Number(values.est_days),
                            },
                          })
                        }
                        onSuccess={refresh}
                      >
                        <Field label="Nội dung chẩn đoán">
                          <textarea
                            name="content"
                            rows={3}
                            maxLength={4000}
                            required
                          />
                        </Field>
                        <Field
                          label="Số ngày dự kiến"
                          name="est_days"
                          type="number"
                          min={0}
                          max={365}
                          step={1}
                          required
                          defaultValue={1}
                        />
                      </ActionForm>
                    ) : null}
                    {technician &&
                    !ticket.assignment_pending &&
                    ["DIAGNOSING", "REPAIRING"].includes(ticket.status) ? (
                      <ActionForm
                        submit="Ghi tiến độ"
                        onSubmit={(values) =>
                          api("/progress", {
                            method: "POST",
                            body: { ticket_id: ticket.id, note: values.note },
                          })
                        }
                        onSuccess={refresh}
                      >
                        <Field label="Tiến độ thực hiện">
                          <textarea
                            name="note"
                            maxLength={1000}
                            rows={3}
                            required
                          />
                        </Field>
                      </ActionForm>
                    ) : null}
                  </Panel>
                  <Panel title="Báo giá">
                    {quoteUnavailable ? (
                      <Empty>
                        Đang chờ kết nối lại dịch vụ kho để cập nhật báo giá.
                      </Empty>
                    ) : quote ? (
                      <>
                        <div className="quote-summary">
                          <div>
                            <span>Báo giá #{quote.id}</span>
                            <strong>{money(quote.total)}</strong>
                          </div>
                          <span className="status">
                            {
                              {
                                PENDING: "Chờ khách duyệt",
                                APPROVED: "Đã duyệt",
                                REJECTED: "Đã từ chối",
                                CANCELLED: "Đã hủy báo giá",
                              }[quote.status]
                            }
                          </span>
                        </div>
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>Linh kiện</th>
                                <th>Số lượng</th>
                                <th>Đơn giá</th>
                                <th>Thành tiền</th>
                              </tr>
                            </thead>
                            <tbody>
                              {quote.items.map((item) => (
                                <tr key={item.part_id}>
                                  <td>
                                    {parts.find(
                                      (row) => row.id === item.part_id,
                                    )?.name ||
                                      item.name ||
                                      "Linh kiện #" + item.part_id}
                                  </td>
                                  <td>{item.qty}</td>
                                  <td>{money(item.price)}</td>
                                  <td>{money(item.price * item.qty)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {user.role === "CUSTOMER" &&
                        ticket.status === "QUOTED" &&
                        !ticket.assignment_pending ? (
                          <div className="decision-forms">
                            {quote.status !== "REJECTED" ? (
                              <ActionForm
                                submit={
                                  quote.status === "APPROVED"
                                    ? "Đồng bộ duyệt giá"
                                    : "Đồng ý báo giá"
                                }
                                onSubmit={() =>
                                  api("/quotes/" + quote.id + "/approve", {
                                    method: "PATCH",
                                    body: {},
                                  })
                                }
                                onSuccess={refresh}
                              />
                            ) : null}
                            {quote.status !== "APPROVED" ? (
                              <ActionForm
                                submit={
                                  quote.status === "REJECTED"
                                    ? "Đồng bộ từ chối"
                                    : "Từ chối báo giá"
                                }
                                onSubmit={() =>
                                  api("/quotes/" + quote.id + "/reject", {
                                    method: "PATCH",
                                    body: {},
                                  })
                                }
                                onSuccess={refresh}
                              />
                            ) : null}
                          </div>
                        ) : null}
                        {staff &&
                        quote.status === "PENDING" &&
                        ticket.status === "DIAGNOSING" ? (
                          <ActionForm
                            submit="Đồng bộ phát hành báo giá"
                            onSubmit={() =>
                              api("/quotes", {
                                method: "POST",
                                body: {
                                  ticket_id: ticket.id,
                                  items: quote.items.map(
                                    ({ part_id, qty }) => ({ part_id, qty }),
                                  ),
                                },
                              })
                            }
                            onSuccess={refresh}
                          />
                        ) : null}
                      </>
                    ) : staff &&
                      !ticket.assignment_pending &&
                      ticket.status === "DIAGNOSING" ? (
                      <QuoteBuilder
                        ticket={ticket}
                        parts={parts}
                        onSaved={refresh}
                      />
                    ) : (
                      <Empty>Chưa có báo giá cho phiếu này.</Empty>
                    )}
                  </Panel>
                  {ticket.actions?.transitions.includes("CANCELLED") ? (
                    <details className="cancel-section">
                      <summary>Hủy phiếu sửa chữa</summary>
                      <p>
                        Phiếu sẽ chuyển sang trạng thái đã hủy. Lịch sử được lưu
                        lại. Linh kiện của báo giá đã duyệt sẽ được hoàn lại kho
                        một lần.
                      </p>
                      <ActionForm
                        submit="Xác nhận hủy phiếu"
                        onSubmit={(values) =>
                          api("/tickets/" + id + "/status", {
                            method: "PATCH",
                            body: { status: "CANCELLED", note: values.note },
                          })
                        }
                        onSuccess={refresh}
                      >
                        <Field
                          label="Lý do hủy"
                          name="note"
                          required
                          maxLength={1000}
                        />
                      </ActionForm>
                    </details>
                  ) : null}
                </div>
                <aside className="stack">
                  <Panel title="Lịch sử phiếu">
                    <ol className="timeline">
                      {history.map((row) => (
                        <li key={row.id}>
                          <Status value={row.to_status} />
                          <time>{date(row.changed_at)}</time>
                          {row.note ? <p>{row.note}</p> : null}
                        </li>
                      ))}
                    </ol>
                  </Panel>
                  <Panel title="Thông báo">
                    <ErrorMessage error={notificationError} />
                    {notifications.length ? (
                      notifications.map((row) => (
                        <div className="notification" key={row.id}>
                          <p>
                            {row.content.replace(
                              /\b[A-Z_]+\b/g,
                              (code) => statuses[code] || code,
                            )}
                          </p>
                          <small>{date(row.sent_at)}</small>
                        </div>
                      ))
                    ) : (
                      <p className="muted">
                        Chưa có thông báo. Dùng “Tải lại phiếu” để cập nhật.
                      </p>
                    )}
                  </Panel>
                </aside>
              </div>
            </>
          );
        }}
      </LoadState>
    </>
  );
}
