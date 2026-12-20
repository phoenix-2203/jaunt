"use client";

export function ThemeToggle() {
  function flip() {
    const d = document.documentElement;
    d.dataset.theme = d.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem("jaunt:theme", d.dataset.theme);
    } catch {
      /* ignore */
    }
  }
  return (
    <button className="btn ghost icon keep" aria-label="Switch between light and dark" onClick={flip}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 1.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
      </svg>
    </button>
  );
}
