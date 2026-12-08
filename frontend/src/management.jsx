import { useState } from "react";
import { api } from "./api";
import {
  ActionForm,
  Field,
  Panel,
  Empty,
  LoadState,
  useLoad,
  roles,
  money,
} from "./ui";

export function Administration() {
  const [tab, setTab] = useState("users"),
    [version, setVersion] = useState(0),
    [userSearch, setUserSearch] = useState("");
  const refresh = () => setVersion((value) => value + 1);
  const state = useLoad(async () => {
    const [users, parts, policies, customers] = await Promise.all([
      api("/auth/users"),
      api("/parts"),
      api("/warranty/policies"),
      api("/customers"),
    ]);
    return { users, parts, policies, customers };
  }, [version]);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Quản lý hệ thống</h1>
          <p className="muted">Tài khoản, linh kiện và chính sách bảo hành.</p>
        </div>
        <button className="button quiet" onClick={refresh}>
          Làm mới
        </button>
      </div>
      <div className="tabs" aria-label="Nhóm quản lý">
        {[
          ["users", "Tài khoản & khách hàng"],
          ["parts", "Linh kiện"],
          ["warranty", "Chính sách bảo hành"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? "selected" : ""}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <LoadState state={state}>
        {({ users, parts, policies, customers }) => (
          <>
            {tab === "users" ? (
              <div className="management-grid">
                <div className="stack">
                  <Panel title="Người dùng">
                    <div className="user-search">
                      <Field
                        label="Tìm tài khoản"
                        value={userSearch}
                        onChange={(event) => setUserSearch(event.target.value)}
                        placeholder="Tên đăng nhập hoặc vai trò"
                      />
                    </div>
                    <div className="table-scroll user-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Tài khoản</th>
                            <th>Vai trò</th>
                            <th>ID</th>
                          </tr>
                        </thead>
                        <tbody>
                          {users
                            .filter((user) =>
                              (user.username + " " + roles[user.role])
                                .toLocaleLowerCase("vi")
                                .includes(userSearch.toLocaleLowerCase("vi")),
                            )
                            .map((user) => (
                              <tr key={user.id}>
                                <td>
                                  <strong>{user.username}</strong>
                                </td>
                                <td>{roles[user.role]}</td>
                                <td>#{user.id}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>
                  <Panel title="Liên kết hồ sơ khách hàng">
                    <p className="muted">
                      Cho phép khách đăng nhập để xem phiếu và duyệt báo giá của
                      mình.
                    </p>
                    <ActionForm
                      submit="Liên kết hồ sơ"
                      onSubmit={(values) =>
                        api("/customer-accounts", {
                          method: "POST",
                          body: {
                            user_id: Number(values.user_id),
                            customer_id: Number(values.customer_id),
                          },
                        })
                      }
                    >
                      <div className="form-grid">
                        <Field label="Tài khoản khách hàng">
                          <select name="user_id" required defaultValue="">
                            <option value="" disabled>
                              Chọn tài khoản
                            </option>
                            {users
                              .filter((user) => user.role === "CUSTOMER")
                              .map((user) => (
                                <option key={user.id} value={user.id}>
                                  {user.username}
                                </option>
                              ))}
                          </select>
                        </Field>
                        <Field label="Hồ sơ khách hàng">
                          <select name="customer_id" required defaultValue="">
                            <option value="" disabled>
                              Chọn hồ sơ
                            </option>
                            {customers.map((customer) => (
                              <option key={customer.id} value={customer.id}>
                                {customer.name} · {customer.phone}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                    </ActionForm>
                  </Panel>
                </div>
                <Panel title="Tạo tài khoản">
                  <ActionForm
                    submit="Tạo tài khoản"
                    onSubmit={(values) =>
                      api("/auth/users", { method: "POST", body: values })
                    }
                    onSuccess={refresh}
                  >
                    <Field
                      label="Tên đăng nhập"
                      name="username"
                      required
                      minLength={3}
                      maxLength={80}
                      pattern="[A-Za-z0-9_.\-]{3,80}"
                      autoComplete="off"
                    />
                    <Field
                      label="Mật khẩu ban đầu"
                      name="password"
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                    />
                    <Field label="Vai trò">
                      <select name="role" defaultValue="TECHNICIAN">
                        {Object.entries(roles).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </ActionForm>
                </Panel>
              </div>
            ) : null}
            {tab === "parts" ? (
              <div className="management-grid">
                <Panel title="Danh mục linh kiện">
                  {parts.length ? (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Linh kiện</th>
                            <th>Đơn giá</th>
                            <th>Tồn kho</th>
                          </tr>
                        </thead>
                        <tbody>
                          {parts.map((part) => (
                            <tr key={part.id}>
                              <td>
                                <strong>{part.name}</strong>
                                <small>#{part.id}</small>
                              </td>
                              <td>{money(part.price)}</td>
                              <td>
                                <span
                                  className={
                                    part.stock === 0 ? "stock-empty" : ""
                                  }
                                >
                                  {part.stock}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty>Chưa có linh kiện trong danh mục.</Empty>
                  )}
                </Panel>
                <Panel title="Thêm linh kiện">
                  <ActionForm
                    submit="Lưu linh kiện"
                    onSubmit={(values) =>
                      api("/parts", {
                        method: "POST",
                        body: {
                          name: values.name,
                          price: Number(values.price),
                          stock: Number(values.stock),
                        },
                      })
                    }
                    onSuccess={refresh}
                  >
                    <Field
                      label="Tên linh kiện"
                      name="name"
                      required
                      maxLength={120}
                    />
                    <Field
                      label="Đơn giá (đồng)"
                      name="price"
                      type="number"
                      min={0}
                      max={1000000000}
                      step={1}
                      required
                    />
                    <Field
                      label="Số lượng tồn"
                      name="stock"
                      type="number"
                      min={0}
                      max={1000000}
                      step={1}
                      required
                    />
                  </ActionForm>
                </Panel>
              </div>
            ) : null}
            {tab === "warranty" ? (
              <div className="management-grid">
                <Panel title="Chính sách hiện tại">
                  {policies.length ? (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Hãng</th>
                            <th>Thời hạn bảo hành</th>
                          </tr>
                        </thead>
                        <tbody>
                          {policies.map((policy) => (
                            <tr key={policy.id}>
                              <td>
                                <strong>{policy.brand}</strong>
                              </td>
                              <td>{policy.months} tháng</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty>Chưa thiết lập chính sách bảo hành.</Empty>
                  )}
                </Panel>
                <Panel title="Thiết lập chính sách">
                  <p className="muted">
                    Nhập đúng tên hãng để thêm mới hoặc cập nhật thời hạn.
                  </p>
                  <ActionForm
                    submit="Lưu chính sách"
                    onSubmit={(values) =>
                      api("/warranty/policies", {
                        method: "POST",
                        body: {
                          brand: values.brand,
                          months: Number(values.months),
                        },
                      })
                    }
                    onSuccess={refresh}
                  >
                    <Field
                      label="Hãng thiết bị"
                      name="brand"
                      required
                      maxLength={120}
                    />
                    <Field
                      label="Thời hạn (tháng)"
                      name="months"
                      type="number"
                      min={1}
                      max={120}
                      step={1}
                      required
                    />
                  </ActionForm>
                </Panel>
              </div>
            ) : null}
          </>
        )}
      </LoadState>
    </>
  );
}
