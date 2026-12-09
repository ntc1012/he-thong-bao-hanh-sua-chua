import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  NavLink,
  Link,
  Routes,
  Route,
  Navigate,
  useNavigate,
} from "react-router-dom";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./style.css";
import "./theme.css";
import "./auth.css";
import {
  Wrench,
  ShieldCheck,
  ClipboardList,
  PackagePlus,
  Settings2,
  Search,
  LogOut,
  ArrowRight,
  Eye,
  EyeOff,
  ScanLine,
  UsersRound,
} from "lucide-react";
import { api } from "./api";
import { ActionForm, Field, ErrorMessage, Panel, Status, roles } from "./ui";
import { Tickets, Intake, TicketDetail } from "./tickets";
import { Administration } from "./management";
import { AccountPage } from "./accounts";
import { CustomerRecords } from "./records";

function Tracking() {
  const [result, setResult] = useState(null);
  return (
    <div className="public-page">
      <Link to="/" className="wordmark">
        <span className="brand-symbol">
          <Wrench size={22} aria-hidden="true" />
        </span>
        <span className="brand-copy">
          Trạm sửa chữa<small>Tiếp nhận & bảo hành</small>
        </span>
      </Link>
      <div className="public-card">
        <div className="surface-symbol">
          <ScanLine size={26} aria-hidden="true" />
        </div>
        <h1>Tra cứu phiếu sửa chữa</h1>
        <p className="muted">
          Nhập mã trên phiếu tiếp nhận để xem trạng thái sửa chữa.
        </p>
        <ActionForm
          submit="Tra cứu phiếu"
          reset={false}
          onSubmit={async ({ code }) => {
            setResult(null);
            setResult(
              await api("/tickets/track/" + encodeURIComponent(code.trim()), {
                token: null,
              }),
            );
          }}
        >
          <Field
            label="Mã phiếu"
            name="code"
            required
            minLength={32}
            maxLength={32}
            autoComplete="off"
            placeholder="Mã gồm 32 ký tự"
          />
        </ActionForm>
        {result ? (
          <div className="tracking-result">
            <Status value={result.status} />
            <p className="code">{result.code}</p>
          </div>
        ) : null}
        <Link className="text-link" to="/">
          Về trang đăng nhập
        </Link>
      </div>
    </div>
  );
}

function Login({ onLogin, notice, onAttempt }) {
  const [register, setRegister] = useState(false),
    [created, setCreated] = useState(false),
    [showPassword, setShowPassword] = useState(false);
  return (
    <div className="login-page">
      <a
        className="skip-link"
        href="#login"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("login")?.focus();
        }}
      >
        Đến form đăng nhập
      </a>
      <div className="auth-shell">
        <aside
          className="auth-art-panel"
          aria-label="Bảo hành và sửa chữa thiết bị"
        >
          <img
            className="auth-illustration"
            src="/images/repair-technician.png"
            alt=""
            width="1122"
            height="1402"
            fetchPriority="high"
          />
          <div className="auth-art-caption">
            <h2>Bảo hành & sửa chữa thiết bị</h2>
            <p>Tiếp nhận, bảo hành và sửa chữa trong cùng một hệ thống.</p>
          </div>
        </aside>
        <main className="auth-content" id="login" tabIndex={-1}>
          <header className="auth-header">
            <div className="wordmark">
              <span className="brand-symbol">
                <Wrench size={22} aria-hidden="true" />
              </span>
              <span className="brand-copy">
                Trạm sửa chữa<small>Tiếp nhận & bảo hành</small>
              </span>
            </div>
            <button
              className="text-link auth-switch"
              onClick={() => {
                setRegister(!register);
                setCreated(false);
                setShowPassword(false);
              }}
            >
              {register
                ? "Đã có tài khoản? Đăng nhập"
                : "Tạo tài khoản khách hàng"}
            </button>
          </header>
          <div className="login-box">
            <h1>
              {register ? "Tạo tài khoản khách hàng" : "Đăng nhập hệ thống"}
            </h1>
            <p className="muted">
              {register
                ? "Sau khi đăng ký, liên hệ quản lý để liên kết hồ sơ khách hàng."
                : "Tiếp tục công việc và theo dõi các phiếu của bạn."}
            </p>
            <ErrorMessage error={notice} />
            {created ? (
              <p className="message success" role="status">
                Đã tạo tài khoản. Bạn có thể đăng nhập.
              </p>
            ) : null}
            <ActionForm
              key={String(register)}
              reset={false}
              submit={register ? "Tạo tài khoản" : "Đăng nhập"}
              onSubmit={async (values) => {
                onAttempt();
                if (register) {
                  await api("/auth/register", {
                    method: "POST",
                    body: values,
                    token: null,
                  });
                  setRegister(false);
                  setCreated(true);
                } else {
                  const { token } = await api("/auth/login", {
                    method: "POST",
                    body: values,
                    token: null,
                  });
                  const user = await api("/auth/session", { token });
                  onLogin(user, token);
                }
              }}
            >
              <Field
                label="Tên đăng nhập"
                name="username"
                required
                minLength={3}
                maxLength={80}
                autoComplete="username"
                placeholder="Nhập tên đăng nhập"
              />
              <div className="password-field">
                <Field
                  label="Mật khẩu"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete={register ? "new-password" : "current-password"}
                  placeholder={register ? "Tối thiểu 8 ký tự" : "Nhập mật khẩu"}
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
            </ActionForm>
          </div>
          <footer className="auth-footer">
            <span>Bạn đã có mã phiếu?</span>
            <Link className="text-link" to="/track">
              Tra cứu phiếu bằng mã
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </footer>
        </main>
      </div>
    </div>
  );
}

function Workspace({ user, onLogout, onSession }) {
  const staff = ["ADMIN", "RECEPTION"].includes(user.role);
  return (
    <div className="workspace">
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Đến nội dung chính
      </a>
      <aside className="sidebar">
        <Link to="/tickets" className="wordmark">
          <span className="brand-symbol">
            <Wrench size={22} aria-hidden="true" />
          </span>
          <span className="brand-copy">
            Trạm sửa chữa<small>Tiếp nhận & bảo hành</small>
          </span>
        </Link>
        <p className="nav-label">CÔNG VIỆC</p>
        <nav aria-label="Điều hướng chính">
          <NavLink to="/tickets">
            <ClipboardList size={19} aria-hidden="true" />
            {user.role === "CUSTOMER"
              ? "Phiếu của tôi"
              : user.role === "TECHNICIAN"
                ? "Phiếu được giao"
                : "Phiếu sửa chữa"}
          </NavLink>
          {staff ? (
            <NavLink to="/intake">
              <PackagePlus size={19} aria-hidden="true" />
              Tiếp nhận thiết bị
            </NavLink>
          ) : null}
          {user.role === "ADMIN" ? (
            <NavLink to="/management">
              <Settings2 size={19} aria-hidden="true" />
              Quản lý hệ thống
            </NavLink>
          ) : null}
          {staff ? (
            <NavLink to="/customers">
              <UsersRound size={19} aria-hidden="true" />
              Khách hàng & thiết bị
            </NavLink>
          ) : null}
          <NavLink to="/account">
            <UsersRound size={19} aria-hidden="true" />
            Tài khoản của tôi
          </NavLink>
          <NavLink to="/track">
            <Search size={19} aria-hidden="true" />
            Tra cứu bằng mã
          </NavLink>
        </nav>
        <div className="sidebar-bottom">
          <span className="avatar">
            {user.username.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <strong>{user.username}</strong>
            <small>{roles[user.role]}</small>
          </div>
          <button className="logout" onClick={onLogout}>
            <LogOut size={15} aria-hidden="true" />
            Đăng xuất
          </button>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <span>
            <ShieldCheck size={17} aria-hidden="true" />
            Trung tâm bảo hành & sửa chữa
          </span>
          <time>
            {new Date().toLocaleDateString("vi-VN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </time>
        </header>
        <main id="main" className="content" tabIndex={-1}>
          <Routes>
            <Route
              path="/account"
              element={<AccountPage user={user} onChanged={onSession} />}
            />
            <Route path="/tickets" element={<Tickets user={user} />} />
            <Route path="/tickets/:id" element={<TicketDetail user={user} />} />
            <Route
              path="/customers/:id?"
              element={
                staff ? <CustomerRecords /> : <Navigate to="/tickets" replace />
              }
            />
            <Route
              path="/intake"
              element={staff ? <Intake /> : <Navigate to="/tickets" replace />}
            />
            <Route
              path="/management"
              element={
                user.role === "ADMIN" ? (
                  <Administration />
                ) : (
                  <Navigate to="/tickets" replace />
                )
              }
            />
            <Route path="*" element={<Navigate to="/tickets" replace />} />
          </Routes>
        </main>
        <footer className="workspace-footer">
          Trạm sửa chữa<span>Tiếp nhận · Bảo hành · Sửa chữa</span>
        </footer>
      </div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [notice, setNotice] = useState("");
  const navigate = useNavigate();
  function session(identity, token) {
    sessionStorage.setItem("repair.token", token);
    setUser(identity);
    setNotice("");
  }
  function logout() {
    sessionStorage.removeItem("repair.token");
    setUser(null);
    navigate("/");
  }
  useEffect(() => {
    let active = true;
    const expired = () => {
      sessionStorage.removeItem("repair.token");
      setUser(null);
      setNotice("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    };
    window.addEventListener("repair-session-expired", expired);
    if (sessionStorage.getItem("repair.token"))
      api("/auth/session")
        .then((value) => {
          if (active) setUser(value);
        })
        .catch((error) => {
          if (active) setNotice(error.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    else setLoading(false);
    return () => {
      active = false;
      window.removeEventListener("repair-session-expired", expired);
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    let active = true;
    const check = () => {
      const token = sessionStorage.getItem("repair.token");
      api("/auth/session", { token })
        .then((identity) => {
          if (active && token === sessionStorage.getItem("repair.token"))
            setUser(identity);
        })
        .catch(() => {});
    };
    const timer = setInterval(check, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user?.id]);
  if (loading) return <p className="loading">Đang mở không gian làm việc…</p>;
  return (
    <Routes>
      <Route path="/track" element={<Tracking />} />
      <Route
        path="*"
        element={
          user ? (
            user.must_change_password ? (
              <AccountPage user={user} onChanged={session} onLogout={logout} />
            ) : (
              <Workspace user={user} onLogout={logout} onSession={session} />
            )
          ) : (
            <Login
              notice={notice}
              onAttempt={() => setNotice("")}
              onLogin={(identity, token) => {
                session(identity, token);
                navigate("/tickets");
              }}
            />
          )
        }
      />
    </Routes>
  );
}

class ErrorBoundary extends React.Component {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div className="public-page">
        <Panel title="Trang gặp sự cố">
          <p>Vui lòng tải lại để tiếp tục.</p>
          <button className="button primary" onClick={() => location.reload()}>
            Tải lại trang
          </button>
        </Panel>
      </div>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById("root")).render(
  <ErrorBoundary>
    <HashRouter>
      <App />
    </HashRouter>
  </ErrorBoundary>,
);
