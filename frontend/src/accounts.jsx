import { api } from "./api";
import { ActionForm, Field, Panel, Empty, roles, date } from "./ui";

function PasswordForm({ onChanged }) {
  return (
    <ActionForm
      submit="Lưu mật khẩu mới"
      onSubmit={(values) => {
        if (values.new_password !== values.confirm_password)
          throw Error("Mật khẩu mới và phần nhập lại không khớp.");
        return api("/auth/password", {
          method: "POST",
          body: {
            current_password: values.current_password,
            new_password: values.new_password,
          },
        });
      }}
      onSuccess={(result) => onChanged(result.user, result.token)}
    >
      <Field
        label="Mật khẩu hiện tại"
        name="current_password"
        type="password"
        required
        minLength={8}
        maxLength={128}
        autoComplete="current-password"
      />
      <Field
        label="Mật khẩu mới"
        name="new_password"
        type="password"
        required
        minLength={8}
        maxLength={128}
        autoComplete="new-password"
      />
      <Field
        label="Nhập lại mật khẩu mới"
        name="confirm_password"
        type="password"
        required
        minLength={8}
        maxLength={128}
        autoComplete="new-password"
      />
    </ActionForm>
  );
}
export function AccountPage({ user, onChanged, onLogout }) {
  const forced = user.must_change_password;
  const content = (
    <>
      <div className="page-heading">
        <div>
          <h1>{forced ? "Đổi mật khẩu bắt buộc" : "Tài khoản của tôi"}</h1>
          <p className="muted">
            {user.username} · {roles[user.role]}
          </p>
        </div>
      </div>
      <Panel title="Đổi mật khẩu">
        <p className="muted">
          {forced
            ? "Bạn đang dùng mật khẩu tạm thời. Hãy chọn mật khẩu mới trước khi tiếp tục."
            : "Dùng mật khẩu từ 8–128 ký tự, khác mật khẩu hiện tại."}{" "}
          Sau khi đổi, các phiên đăng nhập khác sẽ bị thu hồi.
        </p>
        <PasswordForm onChanged={onChanged} />
      </Panel>
      {forced ? (
        <button className="button quiet" onClick={onLogout}>
          Đăng xuất
        </button>
      ) : null}
    </>
  );
  return forced ? (
    <main className="public-page">
      <div className="account-gate">{content}</div>
    </main>
  ) : (
    <div className="account-page">{content}</div>
  );
}

export function UserManagement({
  users,
  search,
  setSearch,
  selectedId,
  setSelected,
  onSaved,
}) {
  const selected = users.find((user) => user.id === selectedId);
  const filtered = users.filter((user) =>
    (user.username + " " + roles[user.role])
      .toLocaleLowerCase("vi")
      .includes(search.toLocaleLowerCase("vi")),
  );
  return (
    <>
      <Panel title="Người dùng">
        <div className="user-search">
          <Field
            label="Tìm tài khoản"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tên đăng nhập hoặc vai trò"
          />
        </div>
        {filtered.length ? (
          <div className="table-scroll user-table">
            <table>
              <thead>
                <tr>
                  <th>Tài khoản</th>
                  <th>Vai trò / trạng thái</th>
                  <th>Đăng nhập gần nhất</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.username}</strong>
                      <small>#{user.id}</small>
                    </td>
                    <td>
                      {roles[user.role]}
                      <small>
                        {user.disabled ? "Đã khóa" : "Đang hoạt động"}
                        {user.must_change_password
                          ? " · Phải đổi mật khẩu"
                          : ""}
                      </small>
                    </td>
                    <td>
                      {user.last_login_at
                        ? date(user.last_login_at)
                        : "Chưa ghi nhận"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button quiet"
                        aria-label={"Quản lý tài khoản " + user.username}
                        aria-expanded={selectedId === user.id}
                        onClick={() => setSelected(user.id)}
                      >
                        Quản lý
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Không tìm thấy tài khoản phù hợp.</Empty>
        )}
      </Panel>
      {selected ? (
        <Panel
          className="account-user-panel"
          title={"Tài khoản " + selected.username}
          action={
            <button
              type="button"
              className="button quiet"
              onClick={() => setSelected(null)}
            >
              Đóng
            </button>
          }
        >
          <div
            className="account-editor"
            key={[
              selected.id,
              selected.role,
              selected.disabled,
              selected.must_change_password,
            ].join(":")}
          >
            <p className="muted">
              Đăng nhập gần nhất:{" "}
              {selected.last_login_at
                ? date(selected.last_login_at)
                : "Chưa ghi nhận"}
              .{" "}
              {selected.must_change_password ? (
                <strong>Phải đổi mật khẩu</strong>
              ) : null}
            </p>
            <ActionForm
              submit="Lưu quyền truy cập"
              onSubmit={(values) =>
                api("/auth/users/" + selected.id, {
                  method: "PATCH",
                  body: {
                    role: values.role,
                    disabled: values.state === "locked",
                  },
                })
              }
              onSuccess={onSaved}
            >
              <Field label="Vai trò tài khoản">
                <select name="role" defaultValue={selected.role}>
                  {Object.entries(roles).map(([role, label]) => (
                    <option key={role} value={role}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Trạng thái tài khoản">
                <select
                  name="state"
                  defaultValue={selected.disabled ? "locked" : "active"}
                >
                  <option value="active">Đang hoạt động</option>
                  <option value="locked">Đã khóa</option>
                </select>
              </Field>
              <p className="muted">
                Đổi vai trò hoặc khóa tài khoản sẽ thu hồi tất cả phiên hiện
                tại. Không thể khóa hoặc hạ quyền quản lý cuối cùng.
              </p>
            </ActionForm>
            <details>
              <summary>Đặt lại mật khẩu</summary>
              <p className="muted">
                Giao mật khẩu tạm thời cho đúng người dùng. Người dùng phải đổi
                mật khẩu ở lần đăng nhập tiếp theo; các phiên cũ bị thu hồi.
              </p>
              <ActionForm
                submit="Đặt lại mật khẩu"
                onSubmit={(values) =>
                  api("/auth/users/" + selected.id + "/reset-password", {
                    method: "POST",
                    body: { password: values.password },
                  })
                }
                onSuccess={onSaved}
              >
                <Field
                  label="Mật khẩu tạm thời"
                  name="password"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </ActionForm>
            </details>
            <details>
              <summary>Thu hồi phiên đăng nhập</summary>
              <p className="muted">
                Buộc tài khoản đăng nhập lại trên tất cả thiết bị. Mật khẩu hiện
                tại vẫn dùng được.
              </p>
              <ActionForm
                submit="Xác nhận thu hồi tất cả phiên"
                onSubmit={() =>
                  api("/auth/users/" + selected.id + "/revoke-sessions", {
                    method: "POST",
                    body: {},
                  })
                }
                onSuccess={onSaved}
              />
            </details>
          </div>
        </Panel>
      ) : null}
    </>
  );
}
