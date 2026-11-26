import {
  Bell, ChartNoAxesColumnIncreasing, ChevronDown, CircleHelp, FileText, FolderClosed, FolderPlus,
  House, Menu, Moon, ReceiptText, Settings, Sun,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ProjectSummary, Snapshot } from "../../shared/contracts.ts";
import { useLanguage } from "../language.tsx";
import { BrandMark } from "./UI.tsx";

export type Page = "pregled" | "troskovi" | "dokumenti" | "ugovor" | "izvestaji" | "projekti" | "proces" | "pomoc" | "podesavanja";
export type Theme = "light" | "dark";

const links = [
  { page: "pregled", label: ["Pregled", "Overview"], Icon: House },
  { page: "troskovi", label: ["Troškovi", "Expenses"], Icon: ReceiptText },
  { page: "dokumenti", label: ["Dokumenti", "Documents"], Icon: FolderClosed },
  { page: "ugovor", label: ["Ugovor i limiti", "Agreement and limits"], Icon: FileText },
  { page: "izvestaji", label: ["Izveštaji", "Reports"], Icon: ChartNoAxesColumnIncreasing },
  { page: "projekti", label: ["Projekti", "Projects"], Icon: FolderPlus },
] as const;

interface Props {
  page: Page;
  snapshot: Snapshot;
  projects: ProjectSummary[];
  theme: Theme;
  busy: boolean;
  hasUnreadActivity: boolean;
  onProject: (id: string) => void;
  onTheme: () => void;
  onActivity: () => void;
  children: ReactNode;
}

export function Shell({ page, snapshot, projects, theme, busy, hasUnreadActivity, onProject, onTheme, onActivity, children }: Props) {
  const { t, language, setLanguage } = useLanguage();
  const [menu, setMenu] = useState<"projects" | "profile" | null>(null);
  const [mobileNav, setMobileNav] = useState(false);
  const header = useRef<HTMLElement>(null);
  const menuId = useId();

  useEffect(() => {
    function closeOnOutside(event: PointerEvent) {
      if (!header.current?.contains(event.target as Node)) setMenu(null);
    }
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") { setMenu(null); setMobileNav(false); }
    }
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, []);

  return (
    <div className={`workspace-shell page-${page}`}>
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <a href="#pregled" className="brand" onClick={() => setMobileNav(false)}><BrandMark /><span>Evidera</span></a>
        <nav className="main-nav" aria-label={t("Glavni meni", "Main navigation")}>
          {links.map(({ page: href, label, Icon }) => (
            <a key={href} href={`#${href}`} onClick={() => setMobileNav(false)}
              aria-current={page === href ? "page" : undefined}>
              <Icon size={22} strokeWidth={1.7} /><span>{t(label[0], label[1])}</span>
            </a>
          ))}
        </nav>
        <nav className="main-nav sidebar-bottom" aria-label={t("Podrška", "Support")}>
          <a href="#pomoc" aria-current={page === "pomoc" ? "page" : undefined} onClick={() => setMobileNav(false)}>
            <CircleHelp size={22} strokeWidth={1.7} /><span>{t("Pomoć", "Help")}</span>
          </a>
          <a href="#podesavanja" aria-current={page === "podesavanja" ? "page" : undefined} onClick={() => setMobileNav(false)}>
            <Settings size={22} strokeWidth={1.7} /><span>{t("Podešavanja", "Settings")}</span>
          </a>
        </nav>
      </aside>
      {mobileNav && <button type="button" className="mobile-scrim" aria-label={t("Zatvori meni", "Close menu")} onClick={() => setMobileNav(false)} />}
      <div className="workspace-main">
        {page === "pregled" && (
          <svg className="dashboard-hills" viewBox="0 0 670 245" preserveAspectRatio="none" aria-hidden="true">
            <path className="hill-far" d="M0 245C116 203 183 141 254 84C333 19 389 9 461 31C526 51 600 83 670 123V245Z" />
            <path className="hill-near" d="M174 245C261 198 306 151 390 100C499 34 572 17 670 29V245Z" />
          </svg>
        )}
        <header className="topbar" ref={header}>
          <div className="topbar-project">
            <button type="button" className="icon-button mobile-menu" aria-label={t("Otvori meni", "Open menu")}
              aria-expanded={mobileNav} onClick={() => setMobileNav(open => !open)}><Menu size={22} /></button>
            <div className="menu-wrap">
              <button type="button" className="project-select" disabled={busy} aria-expanded={menu === "projects"}
                aria-controls={menuId + "-projects"} onClick={() => setMenu(menu === "projects" ? null : "projects")}>
                <span>{t("Projekat:", "Project:")}</span> <strong>{t(snapshot.grant.title, snapshot.grant.titleEn)}</strong><ChevronDown size={15} />
              </button>
              {menu === "projects" && (
                <div className="dropdown project-menu" id={menuId + "-projects"}>
                  {projects.map(item => <button type="button" key={item.id} aria-pressed={item.id === snapshot.projectId}
                    onClick={() => { onProject(item.id); setMenu(null); }}>{t(item.grant.title, item.grant.titleEn)}</button>)}
                </div>
              )}
            </div>
          </div>
          <div className="topbar-controls">
            <button type="button" className="icon-button notification" aria-label={t("Poslednje aktivnosti", "Recent activity")}
              aria-haspopup="dialog" aria-describedby={hasUnreadActivity ? menuId + "-unread-activity" : undefined} onClick={onActivity}>
              <Bell size={21} strokeWidth={1.7} />
              {hasUnreadActivity && <>
                <i aria-hidden="true" />
                <span className="sr-only" id={menuId + "-unread-activity"}>{t("Nepročitana obaveštenja", "Unread notifications")}</span>
              </>}
            </button>
            <div className="topbar-preferences">
              <button type="button" className="icon-button theme-toggle"
                aria-label={theme === "light" ? t("Uključi tamnu temu", "Switch to dark theme") : t("Uključi svetlu temu", "Switch to light theme")}
                title={theme === "light" ? t("Uključi tamnu temu", "Switch to dark theme") : t("Uključi svetlu temu", "Switch to light theme")}
                onClick={onTheme}>
                {theme === "light" ? <Moon size={19} strokeWidth={1.8} /> : <Sun size={19} strokeWidth={1.8} />}
              </button>
              <div className="topbar-language" role="group" aria-label={t("Jezik", "Language")}>
                <button type="button" lang="sr-Latn" aria-label="Srpski" aria-pressed={language === "sr"} onClick={() => setLanguage("sr")}>SR</button>
                <button type="button" lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
              </div>
            </div>
            <span className="topbar-divider" />
            <div className="menu-wrap">
              <button type="button" className="profile" aria-label={t("Korisnički meni", "Profile menu")} aria-expanded={menu === "profile"}
                aria-controls={menuId + "-profile"} onClick={() => setMenu(menu === "profile" ? null : "profile")}>
                <span>SM</span><ChevronDown size={15} />
              </button>
              {menu === "profile" && (
                <div className="dropdown profile-menu" id={menuId + "-profile"}>
                  <a href="#podesavanja" onClick={() => setMenu(null)}><Settings size={16} /> {t("Podešavanja", "Settings")}</a>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="main-content" id="glavni-sadrzaj">{children}</main>
      </div>
    </div>
  );
}
