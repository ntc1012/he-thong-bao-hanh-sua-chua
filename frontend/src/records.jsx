import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Pencil, Plus, Monitor } from "lucide-react";
import { api } from "./api";
import {
  ActionForm,
  Field,
  Panel,
  Empty,
  LoadState,
  Status,
  date,
  useLoad,
} from "./ui";

const activeTicket = (ticket) =>
  !["DELIVERED", "CANCELLED"].includes(ticket.status);

function CustomerFields({ customer = {} }) {
  return (
    <div className="form-grid">
      <Field
        label="Họ và tên"
        name="name"
        required
        maxLength={120}
        defaultValue={customer.name}
      />
      <Field
        label="Số điện thoại"
        name="phone"
        type="tel"
        required
        maxLength={30}
        defaultValue={customer.phone}
      />
      <Field
        label="Email"
        name="email"
        type="email"
        maxLength={254}
        defaultValue={customer.email || ""}
      />
      <Field
        label="Địa chỉ"
        name="address"
        maxLength={255}
        defaultValue={customer.address || ""}
      />
    </div>
  );
}

function DeviceFields({ device = {} }) {
  return (
    <div className="form-grid">
      <Field
        label="Tên thiết bị"
        name="name"
        required
        maxLength={120}
        defaultValue={device.name}
      />
      <Field
        label="Hãng"
        name="brand"
        required
        maxLength={120}
        defaultValue={device.brand}
      />
      <Field
        label="Serial"
        name="serial"
        required
        maxLength={120}
        defaultValue={device.serial}
      />
      <Field
        label="Ngày mua"
        name="purchase_date"
        type="date"
        required
        defaultValue={device.purchase_date}
        max={new Date().toLocaleDateString("en-CA", {
          timeZone: "Asia/Bangkok",
        })}
      />
    </div>
  );
}

function Warranty({ serial }) {
  const state = useLoad(
    () => api("/warranty/check?serial=" + encodeURIComponent(serial)),
    [serial],
  );
  return (
    <LoadState state={state}>
      {(result) => (
        <p className="profile-warranty">
          <strong>
            {result.is_warranty ? "Còn bảo hành" : "Sửa chữa tính phí"}
          </strong>
          <span>
            {result.reason === "NO_POLICY"
              ? "Hãng chưa có chính sách bảo hành"
              : result.expires_on
                ? "Hết hạn ngày " + result.expires_on
                : "Chưa xác định ngày hết hạn"}
          </span>
        </p>
      )}
    </LoadState>
  );
}

function DeviceRecord({ device, tickets, onSaved }) {
  const [editing, setEditing] = useState(false),
    [checking, setChecking] = useState(false);
  const ownTickets = tickets.filter((ticket) => ticket.device_id === device.id);
  return (
    <article className="device-record">
      <div className="record-heading">
        <div className="device-cell">
          <span className="device-symbol">
            <Monitor size={20} aria-hidden="true" />
          </span>
          <div>
            <h3>{device.name}</h3>
            <p className="muted">
              {device.brand} · {device.serial}
            </p>
          </div>
        </div>
        <button
          className="button quiet"
          aria-label={"Sửa thiết bị " + device.serial}
          onClick={() => setEditing(!editing)}
        >
          <Pencil size={15} aria-hidden="true" />
          {editing ? "Đóng chỉnh sửa" : "Chỉnh sửa"}
        </button>
      </div>
      {editing ? (
        <ActionForm
          submit="Lưu thay đổi thiết bị"
          reset={false}
          onSubmit={(values) =>
            api("/devices/" + device.id, {
              method: "PUT",
              body: { ...values, customer_id: device.customer_id },
            })
          }
          onSuccess={onSaved}
        >
          <DeviceFields device={device} />
        </ActionForm>
      ) : (
        <>
          <p className="muted">
            Ngày mua {device.purchase_date} · {ownTickets.length} lần tiếp nhận
            · {ownTickets.filter(activeTicket).length} phiếu chưa đóng
          </p>
          <div className="record-actions">
            <Link
              className="button primary"
              aria-label={"Tiếp nhận lại " + device.serial}
              to={
                "/intake?customer=" +
                device.customer_id +
                "&device=" +
                device.id
              }
            >
              <Plus size={16} aria-hidden="true" />
              Tiếp nhận lại
            </Link>
            <button
              className="button quiet"
              onClick={() => setChecking(!checking)}
              aria-expanded={checking}
            >
              {checking ? "Ẩn bảo hành" : "Kiểm tra bảo hành"}
            </button>
          </div>
          {checking ? <Warranty serial={device.serial} /> : null}
        </>
      )}
    </article>
  );
}

function CustomerProfile({ customer, devices, tickets, onSaved }) {
  const [editing, setEditing] = useState(false),
    [addingDevice, setAddingDevice] = useState(false),
    [deviceFilter, setDeviceFilter] = useState("");
  const history = tickets
    .filter(
      (ticket) => !deviceFilter || String(ticket.device_id) === deviceFilter,
    )
    .toSorted((a, b) => b.id - a.id);
  return (
    <>
      <div className="page-heading">
        <div>
          <Link className="text-link" to="/customers">
            <ArrowLeft size={15} aria-hidden="true" />
            Danh bạ khách hàng
          </Link>
          <h1>{customer.name}</h1>
          <p className="muted">
            Hồ sơ #{customer.id} · {customer.phone}
          </p>
        </div>
        <Link className="button primary" to={"/intake?customer=" + customer.id}>
          <Plus size={17} aria-hidden="true" />
          Tiếp nhận cho khách này
        </Link>
      </div>
      <div className="profile-layout">
        <aside className="stack">
          <Panel
            title="Thông tin liên hệ"
            action={
              <button
                className="button quiet"
                onClick={() => setEditing(!editing)}
                aria-label="Sửa thông tin khách hàng"
              >
                <Pencil size={15} aria-hidden="true" />
                {editing ? "Đóng" : "Chỉnh sửa"}
              </button>
            }
          >
            {editing ? (
              <ActionForm
                submit="Lưu hồ sơ khách hàng"
                reset={false}
                onSubmit={(values) =>
                  api("/customers/" + customer.id, {
                    method: "PUT",
                    body: {
                      ...values,
                      email: values.email.trim() || null,
                      address: values.address.trim() || null,
                    },
                  })
                }
                onSuccess={onSaved}
              >
                <CustomerFields customer={customer} />
              </ActionForm>
            ) : (
              <dl className="profile-contact">
                <dt>Điện thoại</dt>
                <dd>
                  <a href={"tel:" + customer.phone}>{customer.phone}</a>
                </dd>
                <dt>Email</dt>
                <dd>{customer.email || "Chưa cung cấp"}</dd>
                <dt>Địa chỉ</dt>
                <dd>{customer.address || "Chưa cung cấp"}</dd>
              </dl>
            )}
          </Panel>
          <Panel title="Tổng quan hồ sơ">
            <dl className="profile-counts">
              <div>
                <dt>Thiết bị đã đăng ký</dt>
                <dd>{devices.length}</dd>
              </div>
              <div>
                <dt>Lần tiếp nhận</dt>
                <dd>{tickets.length}</dd>
              </div>
              <div>
                <dt>Phiếu chưa đóng</dt>
                <dd>{tickets.filter(activeTicket).length}</dd>
              </div>
            </dl>
          </Panel>
        </aside>
        <div className="stack">
          <Panel
            title="Thiết bị của khách"
            action={
              <button
                className="button quiet"
                onClick={() => setAddingDevice(!addingDevice)}
                aria-expanded={addingDevice}
              >
                <Plus size={15} aria-hidden="true" />
                {addingDevice ? "Đóng" : "Đăng ký thiết bị"}
              </button>
            }
          >
            {addingDevice ? (
              <ActionForm
                submit="Đăng ký thiết bị"
                onSubmit={(values) =>
                  api("/devices", {
                    method: "POST",
                    body: { ...values, customer_id: customer.id },
                  })
                }
                onSuccess={onSaved}
              >
                <DeviceFields />
              </ActionForm>
            ) : null}
            {devices.length ? (
              devices.map((device) => (
                <DeviceRecord
                  key={device.id}
                  device={device}
                  tickets={tickets}
                  onSaved={onSaved}
                />
              ))
            ) : (
              <Empty>
                Chưa có thiết bị. Đăng ký thiết bị để bắt đầu tiếp nhận.
              </Empty>
            )}
          </Panel>
          <Panel title="Lịch sử sửa chữa">
            <Field label="Lọc lịch sử theo thiết bị">
              <select
                value={deviceFilter}
                onChange={(event) => setDeviceFilter(event.target.value)}
              >
                <option value="">Tất cả thiết bị</option>
                {devices.map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.name} · {device.serial}
                  </option>
                ))}
              </select>
            </Field>
            {history.length ? (
              <ol className="profile-history">
                {history.map((ticket) => (
                  <li key={ticket.id}>
                    <div>
                      <Link
                        className="ticket-code"
                        aria-label={"Mở phiếu " + ticket.id}
                        to={"/tickets/" + ticket.id}
                      >
                        #{ticket.id} · {ticket.code.slice(0, 8).toUpperCase()}
                      </Link>
                      <small>{date(ticket.created_at)}</small>
                      <p>{ticket.issue}</p>
                      <small>
                        {devices.find(
                          (device) => device.id === ticket.device_id,
                        )?.name || "Thiết bị #" + ticket.device_id}
                      </small>
                    </div>
                    <Status value={ticket.status} />
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>Chưa có lần tiếp nhận phù hợp.</Empty>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

export function CustomerRecords() {
  const { id } = useParams();
  const [version, setVersion] = useState(0),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [creating, setCreating] = useState(false);
  const refresh = () => setVersion((value) => value + 1);
  const state = useLoad(async () => {
    const [customers, devices, tickets] = await Promise.all([
      api("/customers"),
      api("/devices"),
      api("/tickets"),
    ]);
    return { customers, devices, tickets };
  }, [version]);
  return (
    <LoadState state={state}>
      {({ customers, devices, tickets }) => {
        if (id) {
          const customer = customers.find((row) => String(row.id) === id);
          return customer ? (
            <CustomerProfile
              key={id + "-" + version}
              customer={customer}
              devices={devices.filter((row) => row.customer_id === customer.id)}
              tickets={tickets.filter((row) => row.customer_id === customer.id)}
              onSaved={refresh}
            />
          ) : (
            <Panel title="Không tìm thấy hồ sơ">
              <p>Hồ sơ không còn trong danh bạ đang sử dụng.</p>
              <Link to="/customers" className="text-link">
                Về danh bạ khách hàng
              </Link>
            </Panel>
          );
        }
        const query = search.trim().toLocaleLowerCase("vi");
        const matchingOwners = new Set(
          devices
            .filter((device) =>
              [device.name, device.brand, device.serial]
                .join(" ")
                .toLocaleLowerCase("vi")
                .includes(query),
            )
            .map((device) => device.customer_id),
        );
        const filtered = customers
          .filter(
            (customer) =>
              matchingOwners.has(customer.id) ||
              [customer.name, customer.phone, customer.email, customer.address]
                .join(" ")
                .toLocaleLowerCase("vi")
                .includes(query),
          )
          .toSorted((a, b) => b.id - a.id);
        const pages = Math.max(1, Math.ceil(filtered.length / 15)),
          currentPage = Math.min(page, pages);
        return (
          <>
            <div className="page-heading">
              <div>
                <h1>Khách hàng & thiết bị</h1>
                <p className="muted">
                  Tra hồ sơ, cập nhật liên hệ và xem toàn bộ các lần sửa chữa.
                </p>
              </div>
              <button
                className="button primary"
                onClick={() => setCreating(!creating)}
                aria-expanded={creating}
              >
                <Plus size={17} aria-hidden="true" />
                {creating ? "Đóng tạo hồ sơ" : "Thêm khách hàng"}
              </button>
            </div>
            {creating ? (
              <Panel title="Hồ sơ khách hàng mới">
                <ActionForm
                  submit="Tạo hồ sơ khách hàng"
                  onSubmit={(values) =>
                    api("/customers", {
                      method: "POST",
                      body: {
                        ...values,
                        email: values.email.trim() || null,
                        address: values.address.trim() || null,
                      },
                    })
                  }
                  onSuccess={() => {
                    setCreating(false);
                    setSearch("");
                    setPage(1);
                    refresh();
                  }}
                >
                  <CustomerFields />
                </ActionForm>
              </Panel>
            ) : null}
            <Panel
              title="Danh bạ khách hàng"
              action={
                <button className="button quiet" onClick={refresh}>
                  Làm mới
                </button>
              }
            >
              <div className="filters">
                <Field
                  label="Tìm khách hàng hoặc thiết bị"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Tên, điện thoại, email, tên máy hoặc serial"
                />
                <span className="result-count">
                  {filtered.length} khách hàng
                </span>
              </div>
              {filtered.length ? (
                <div className="table-scroll">
                  <table aria-label="Danh bạ khách hàng">
                    <thead>
                      <tr>
                        <th>Khách hàng</th>
                        <th>Liên hệ</th>
                        <th>Thiết bị</th>
                        <th>Phiếu chưa đóng</th>
                        <th>Lần tiếp nhận gần nhất</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered
                        .slice((currentPage - 1) * 15, currentPage * 15)
                        .map((customer) => {
                          const ownTickets = tickets.filter(
                              (ticket) => ticket.customer_id === customer.id,
                            ),
                            latest = ownTickets.toSorted(
                              (a, b) => b.id - a.id,
                            )[0];
                          return (
                            <tr key={customer.id}>
                              <td>
                                <Link
                                  className="text-link"
                                  to={"/customers/" + customer.id}
                                >
                                  {customer.name}
                                </Link>
                                <small>Hồ sơ #{customer.id}</small>
                              </td>
                              <td>
                                {customer.phone}
                                <small>
                                  {customer.email || "Chưa có email"}
                                </small>
                              </td>
                              <td>
                                {
                                  devices.filter(
                                    (device) =>
                                      device.customer_id === customer.id,
                                  ).length
                                }
                              </td>
                              <td>{ownTickets.filter(activeTicket).length}</td>
                              <td>
                                {latest
                                  ? date(latest.created_at)
                                  : "Chưa tiếp nhận"}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  {customers.length
                    ? "Không có hồ sơ khớp tìm kiếm. Thử số điện thoại hoặc serial khác."
                    : "Chưa có khách hàng. Thêm hồ sơ để bắt đầu."}
                </Empty>
              )}
              <nav
                className="record-pagination"
                aria-label="Phân trang khách hàng"
              >
                <span>
                  Trang {currentPage} / {pages}
                </span>
                <div>
                  <button
                    className="button quiet"
                    disabled={currentPage === 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Trang trước
                  </button>
                  <button
                    className="button quiet"
                    disabled={currentPage === pages}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Trang sau
                  </button>
                </div>
              </nav>
            </Panel>
          </>
        );
      }}
    </LoadState>
  );
}
