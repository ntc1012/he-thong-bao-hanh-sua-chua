import { cloneElement, useEffect, useId, useState } from "react";
import {
  Check,
  Clock3,
  Search,
  Wrench,
  PackageCheck,
  X,
  ShieldCheck,
} from "lucide-react";
export const statuses = {
  RECEIVED: "Đã tiếp nhận",
  DIAGNOSING: "Đang chẩn đoán",
  QUOTED: "Chờ duyệt giá",
  APPROVED: "Đã duyệt giá",
  REPAIRING: "Đang sửa chữa",
  DONE: "Chờ trả máy",
  DELIVERED: "Đã trả máy",
  REJECTED: "Từ chối sửa",
  CANCELLED: "Đã hủy",
  CANCELLING: "Đang hủy phiếu",
};
export const roles = {
  ADMIN: "Quản lý",
  RECEPTION: "Lễ tân",
  TECHNICIAN: "Kỹ thuật viên",
  CUSTOMER: "Khách hàng",
};
export const money = (value) =>
  new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(
    Number(value),
  );
export const date = (value) =>
  value
    ? new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(
        new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z"),
      )
    : "—";
export function Status({ value }) {
  const Icon =
    {
      RECEIVED: Clock3,
      DIAGNOSING: Search,
      QUOTED: Clock3,
      APPROVED: ShieldCheck,
      REPAIRING: Wrench,
      DONE: PackageCheck,
      DELIVERED: Check,
      REJECTED: X,
      CANCELLED: X,
    }[value] || Clock3;
  return (
    <span className={"status status-" + value}>
      <Icon size={14} aria-hidden="true" />
      {statuses[value] || value}
    </span>
  );
}
export function TicketJourney({ status, history }) {
  const completed = new Set(history.map((event) => event.to_status));
  const standard = [
    "RECEIVED",
    "DIAGNOSING",
    "QUOTED",
    "APPROVED",
    "REPAIRING",
    "DONE",
    "DELIVERED",
  ];
  const steps = ["CANCELLED", "CANCELLING"].includes(status)
    ? [...new Set(history.map((event) => event.to_status))]
    : completed.has("REJECTED")
      ? ["RECEIVED", "DIAGNOSING", "QUOTED", "REJECTED", "DELIVERED"]
      : standard;
  return (
    <nav className="repair-journey" aria-label="Tiến trình sửa chữa">
      <ol>
        {steps.map((step) => (
          <li
            key={step}
            className={
              step === status
                ? "current"
                : completed.has(step)
                  ? "complete"
                  : "upcoming"
            }
            aria-current={step === status ? "step" : undefined}
          >
            <span className="journey-marker">
              {completed.has(step) && step !== status ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <span />
              )}
            </span>
            <span>{statuses[step]}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
export function Field({ label, children, ...props }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children ? cloneElement(children, { id }) : <input {...props} id={id} />}
    </div>
  );
}
export function Panel({ title, children, action, className = "" }) {
  return (
    <section className={"panel " + className}>
      <div className="panel-heading">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function ErrorMessage({ error }) {
  return error ? (
    <p className="message error" role="alert">
      {typeof error === "string" ? error : error.message}
    </p>
  ) : null;
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}
export function useLoad(loader, dependencies) {
  const [state, setState] = useState({
    data: null,
    error: null,
    loading: true,
  });
  useEffect(() => {
    let active = true;
    setState({ data: null, error: null, loading: true });
    Promise.resolve()
      .then(loader)
      .then(
        (data) => {
          if (active) setState({ data, error: null, loading: false });
        },
        (error) => {
          if (active) setState({ data: null, error, loading: false });
        },
      );
    return () => {
      active = false;
    };
  }, dependencies);
  return state;
}
export function ActionForm({
  onSubmit,
  submit = "Lưu thông tin",
  children,
  className = "",
  onSuccess,
  reset = true,
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    [success, setSuccess] = useState(false);
  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget,
      values = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError(null);
    setSuccess(false);
    try {
      const result = await onSubmit(values);
      if (reset) form.reset();
      setSuccess(true);
      await onSuccess?.(result);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={"form " + className} onSubmit={handleSubmit}>
      <fieldset disabled={busy}>{children}</fieldset>
      <ErrorMessage error={error} />
      {success ? (
        <p className="message success" role="status">
          Đã lưu thành công.
        </p>
      ) : null}
      <button className="button primary" disabled={busy}>
        {busy ? "Đang xử lý…" : submit}
      </button>
    </form>
  );
}
export function LoadState({ state, children }) {
  if (state.loading)
    return (
      <div className="loading" role="status">
        <span>Đang tải dữ liệu…</span>
        <div className="loading-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  if (state.error) return <ErrorMessage error={state.error} />;
  return children(state.data);
}
