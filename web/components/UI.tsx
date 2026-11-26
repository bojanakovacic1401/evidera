import { CircleAlert, CircleCheck, Clock3, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import type { Status } from "../../shared/contracts.ts";
import { useLanguage } from "../language.tsx";

export function BrandMark() {
  return (
    <svg className="brand-mark" width="31" height="39" viewBox="0 0 31 39" fill="none" aria-hidden="true">
      <path d="M6 36C6.1 20.2 15.4 9.2 28 2.8C27.2 13.2 19.5 24.5 9.7 28.1L9.6 36.5Z" fill="#78bc7f"/>
      <path d="M6 25.8C12 15.4 16 4.5 28 2.8C26.5 12.7 17.7 21.4 6 25.8Z" fill="#e2f4dd"/>
      <path d="M4 31C4.7 25.4 9.7 21.5 15.5 20.1C15 27 11.4 34.8 4 37Z" fill="#43ad6e"/>
      <path d="M8.7 32.7C9.6 26 13.1 21.4 18.2 17.3C17.5 24 14.6 29.5 8.7 32.7Z" fill="#ace0a3"/>
    </svg>
  );
}

export function ProjectIcon({ className = "" }: { className?: string }) {
  return (
    <span className={`project-icon ${className}`} aria-hidden="true">
      <svg width="29" height="31" viewBox="0 0 30 32" fill="none">
        <path d="M5 8.3L15 4.3L25 8.1V26.9C25 28 24.2 29 23 29H7C5.9 29 5 28 5 26.9Z" fill="#116447"/>
        <path d="M5 8.3L15 4.3V20.2L5 16.2Z" fill="#8bc680"/>
        <path d="M15 4.3L25 8.1V16.1L15 20.2Z" fill="#4c9d66"/>
        <path d="M13 5L17 4.8V17.1L15 18.1L13 17.4Z" fill="#d9edcd"/>
        <path d="M7.7 21.5H12.8" stroke="#a7d3aa" strokeWidth="1.4" strokeLinecap="round"/>
      </svg>
    </span>
  );
}

export function PageTitle({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <header className="page-title">
      <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
      {action}
    </header>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  const { statusLabels } = useLanguage();
  const Icon = status === "approved" ? CircleCheck : status === "needs_review" || status === "inflow" ? Clock3 : CircleAlert;
  return <span className={`status-badge ${status}`}><Icon size={13} />{statusLabels[status]}</span>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} className="modal" aria-labelledby={heading} onClose={onClose}>
      <header className="modal-heading">
        <h2 id={heading}>{title}</h2>
        <button type="button" className="icon-button" aria-label={t("Zatvori", "Close")} onClick={() => ref.current?.close()}><X size={19} /></button>
      </header>
      {children}
    </dialog>
  );
}
