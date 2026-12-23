export function renderPanelHtml({ version = '', mode = 'aux' } = {}) {
  const safeVersion = String(version || '').replace(/[^0-9A-Za-z._-]/g, '');
  const safeMode = mode === 'full' ? 'full' : 'aux';
  return `<!doctype html>
<html lang="zh-CN" data-mode="${safeMode}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Smart Open 设置面板</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23059669' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z'/%3E%3Cpolyline points='14 2 14 8 20 8'/%3E%3Cpath d='M9 15l6-6'/%3E%3Cpolyline points='11 9 15 9 15 13'/%3E%3C/svg%3E" />
  <script src="/preload.js"></script>
  <style>
    :root {
      color-scheme: light dark;
      --so-bg: var(--background, #f8f9fb);
      --so-surface: var(--card, #ffffff);
      --so-card-alt: var(--secondary, rgba(15, 23, 42, 0.045));
      --so-border: var(--border, rgba(15, 23, 42, 0.12));
      --so-border-strong: rgba(15, 23, 42, 0.22);
      --so-fg: var(--foreground, #18181b);
      --so-muted: var(--muted-foreground, #52525b);
      --so-primary: var(--primary, #2563eb);
      --so-primary-fg: var(--primary-foreground, #ffffff);
      --so-open: #059669;
      --so-open-bg: rgba(16, 185, 129, 0.12);
      --so-open-bd: rgba(16, 185, 129, 0.34);
      --so-reveal: #d97706;
      --so-reveal-bg: rgba(245, 158, 11, 0.13);
      --so-reveal-bd: rgba(245, 158, 11, 0.35);
      --so-native: #2563eb;
      --so-native-bg: rgba(59, 130, 246, 0.12);
      --so-native-bd: rgba(59, 130, 246, 0.32);
      --so-prompt: #7c3aed;
      --so-prompt-bg: rgba(139, 92, 246, 0.12);
      --so-prompt-bd: rgba(139, 92, 246, 0.32);
      --so-err: #dc2626;
      --so-err-bg: rgba(239, 68, 68, 0.12);
      --so-radius: 12px;
      --so-font: "PingFang SC", "Microsoft YaHei UI", "HarmonyOS Sans SC", "Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --so-mono: ui-monospace, SFMono-Regular, "Cascadia Code", Menlo, Consolas, monospace;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --so-bg: var(--background, #141518);
        --so-surface: var(--card, #1b1d22);
        --so-card-alt: var(--secondary, rgba(255, 255, 255, 0.05));
        --so-border: var(--border, rgba(255, 255, 255, 0.11));
        --so-border-strong: rgba(255, 255, 255, 0.22);
        --so-fg: var(--foreground, #f3f4f6);
        --so-muted: var(--muted-foreground, #9ca3af);
        --so-open: #34d399;
        --so-open-bg: rgba(16, 185, 129, 0.16);
        --so-open-bd: rgba(52, 211, 153, 0.36);
        --so-reveal: #fbbf24;
        --so-reveal-bg: rgba(245, 158, 11, 0.16);
        --so-reveal-bd: rgba(251, 191, 36, 0.36);
        --so-native: #60a5fa;
        --so-native-bg: rgba(59, 130, 246, 0.16);
        --so-native-bd: rgba(96, 165, 250, 0.36);
        --so-prompt: #a78bfa;
        --so-prompt-bg: rgba(139, 92, 246, 0.16);
        --so-prompt-bd: rgba(167, 139, 250, 0.36);
        --so-err: #f87171;
        --so-err-bg: rgba(239, 68, 68, 0.16);
      }
    }

    :root[data-theme="dark"] {
      --so-bg: var(--background, #141518);
      --so-surface: var(--card, #1b1d22);
      --so-card-alt: var(--secondary, rgba(255, 255, 255, 0.05));
      --so-border: var(--border, rgba(255, 255, 255, 0.11));
      --so-border-strong: rgba(255, 255, 255, 0.22);
      --so-fg: var(--foreground, #f3f4f6);
      --so-muted: var(--muted-foreground, #9ca3af);
      --so-open: #34d399;
      --so-open-bg: rgba(16, 185, 129, 0.16);
      --so-open-bd: rgba(52, 211, 153, 0.36);
      --so-reveal: #fbbf24;
      --so-reveal-bg: rgba(245, 158, 11, 0.16);
      --so-reveal-bd: rgba(251, 191, 36, 0.36);
      --so-native: #60a5fa;
      --so-native-bg: rgba(59, 130, 246, 0.16);
      --so-native-bd: rgba(96, 165, 250, 0.36);
      --so-prompt: #a78bfa;
      --so-prompt-bg: rgba(139, 92, 246, 0.16);
      --so-prompt-bd: rgba(167, 139, 250, 0.36);
      --so-err: #f87171;
      --so-err-bg: rgba(239, 68, 68, 0.16);
    }

    :root[data-theme="light"] {
      --so-bg: var(--background, #f8f9fb);
      --so-surface: var(--card, #ffffff);
      --so-card-alt: var(--secondary, rgba(15, 23, 42, 0.045));
      --so-border: var(--border, rgba(15, 23, 42, 0.12));
      --so-border-strong: rgba(15, 23, 42, 0.22);
      --so-fg: var(--foreground, #18181b);
      --so-muted: var(--muted-foreground, #52525b);
      --so-open: #059669;
      --so-reveal: #d97706;
      --so-native: #2563eb;
      --so-prompt: #7c3aed;
      --so-err: #dc2626;
    }

    * { box-sizing: border-box; }
    [hidden] { display: none !important; }

    body {
      margin: 0;
      padding: 0;
      background: var(--so-bg);
      color: var(--so-fg);
      font-family: var(--so-font);
      font-size: 13px;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }

    .app {
      width: 100%;
      margin: 0 auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    html[data-mode="full"] .app {
      max-width: 1140px;
      padding: 22px 24px 36px;
      gap: 16px;
    }

    /* Header */
    .topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      border-radius: var(--so-radius);
      border: 1px solid var(--so-border);
      background: var(--so-surface);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 11px;
      min-width: 0;
    }
    .brand-icon {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      background: var(--so-open-bg);
      border: 1px solid var(--so-open-bd);
      color: var(--so-open);
      display: flex;
      align-items: center;
      justify-content: center;
      flex: none;
    }
    .brand-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .brand-title {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      line-height: 1.3;
      letter-spacing: -0.01em;
    }
    .ver-pill {
      font-family: var(--so-mono);
      font-size: 11px;
      padding: 1px 7px;
      border-radius: 999px;
      border: 1px solid var(--so-border);
      color: var(--so-muted);
      font-variant-numeric: tabular-nums;
    }
    .conn-line {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--so-muted);
      margin-top: 2px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--so-reveal);
      flex: none;
    }
    .dot[data-connected="true"] {
      background: var(--so-open);
      box-shadow: 0 0 0 3px var(--so-open-bg);
    }

    .topbar-controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .sync-badge {
      font-size: 11.5px;
      color: var(--so-muted);
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--so-card-alt);
      transition: opacity 0.2s ease;
    }
    .sync-badge[data-tone="ok"] { color: var(--so-open); background: var(--so-open-bg); }
    .sync-badge[data-tone="err"] { color: var(--so-err); background: var(--so-err-bg); }
    .sync-badge[data-tone="warn"] { color: var(--so-reveal); background: var(--so-reveal-bg); }

    /* Switch control */
    .switch-wrap {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      user-select: none;
      font-size: 12.5px;
      font-weight: 600;
    }
    .switch-input {
      position: relative;
      appearance: none;
      -webkit-appearance: none;
      width: 36px;
      height: 20px;
      margin: 0;
      border-radius: 999px;
      background: rgba(127, 127, 127, 0.34);
      border: 1px solid transparent;
      cursor: pointer;
      flex: none;
      transition: background 0.16s ease;
    }
    .switch-input::after {
      content: "";
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
      transition: transform 0.16s ease;
    }
    .switch-input:checked {
      background: var(--so-open);
    }
    .switch-input:checked::after {
      transform: translateX(16px);
    }
    .switch-input:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .switch-input:focus-visible,
    button:focus-visible,
    input[type="text"]:focus-visible {
      outline: 2px solid var(--so-primary);
      outline-offset: 2px;
    }

    /* Buttons */
    button {
      appearance: none;
      border: 1px solid var(--so-border);
      background: var(--so-card-alt);
      color: var(--so-fg);
      border-radius: 8px;
      padding: 6px 11px;
      font-family: var(--so-font);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.3;
      cursor: pointer;
      transition: background 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
    }
    button:hover:not(:disabled) {
      border-color: var(--so-border-strong);
      background: rgba(127, 127, 127, 0.18);
    }
    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    button.btn-primary {
      background: var(--so-primary);
      border-color: transparent;
      color: var(--so-primary-fg);
    }
    button.btn-primary:hover:not(:disabled) {
      opacity: 0.92;
      background: var(--so-primary);
    }
    button.btn-danger {
      color: var(--so-err);
      border-color: rgba(239, 68, 68, 0.36);
      background: var(--so-err-bg);
    }
    button.btn-sm {
      padding: 4px 9px;
      font-size: 11.5px;
      border-radius: 7px;
    }

    /* Cards & Layout */
    .card {
      border: 1px solid var(--so-border);
      background: var(--so-surface);
      border-radius: var(--so-radius);
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .card-title {
      margin: 0;
      font-size: 13px;
      font-weight: 700;
      color: var(--so-fg);
    }
    .card-sub {
      margin: 0;
      font-size: 12px;
      color: var(--so-muted);
    }

    /* Route badges */
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      line-height: 1.4;
      border: 1px solid transparent;
      white-space: nowrap;
    }
    .badge.open { color: var(--so-open); background: var(--so-open-bg); border-color: var(--so-open-bd); }
    .badge.reveal { color: var(--so-reveal); background: var(--so-reveal-bg); border-color: var(--so-reveal-bd); }
    .badge.native { color: var(--so-native); background: var(--so-native-bg); border-color: var(--so-native-bd); }
    .badge.prompt { color: var(--so-prompt); background: var(--so-prompt-bg); border-color: var(--so-prompt-bd); }
    .badge.err { color: var(--so-err); background: var(--so-err-bg); border-color: rgba(239, 68, 68, 0.34); }
    .badge.neutral { color: var(--so-muted); background: var(--so-card-alt); border-color: var(--so-border); }

    /* Signature: Live Rule Simulator */
    .sim-card {
      border-color: var(--so-border-strong);
      background: linear-gradient(180deg, rgba(16, 185, 129, 0.06), transparent 72%), var(--so-surface);
    }
    .sim-input-row {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
    }
    .text-input {
      flex: 1;
      min-width: 180px;
      padding: 8px 11px;
      border-radius: 9px;
      border: 1px solid var(--so-border);
      background: var(--so-bg);
      color: var(--so-fg);
      font-family: var(--so-mono);
      font-size: 12.5px;
      line-height: 1.4;
    }
    .sample-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .sample-label {
      font-size: 11.5px;
      color: var(--so-muted);
    }
    .sample-btn {
      font-family: var(--so-mono);
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--so-card-alt);
      border: 1px solid var(--so-border);
      color: var(--so-fg);
      font-weight: 500;
    }
    .sim-result {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid var(--so-border);
      background: var(--so-card-alt);
    }
    .sim-result-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .sim-route-flow {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .sim-target {
      font-family: var(--so-mono);
      font-size: 12.5px;
      font-weight: 600;
      word-break: break-all;
    }
    .sim-arrow {
      color: var(--so-muted);
      font-size: 12px;
    }
    .sim-reason {
      font-size: 12px;
      color: var(--so-muted);
    }
    .sim-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    /* Aux Mode Tabs (hidden on wide full view) */
    .tab-bar {
      display: flex;
      gap: 4px;
      padding: 4px;
      border-radius: 10px;
      border: 1px solid var(--so-border);
      background: var(--so-card-alt);
    }
    .tab-btn {
      flex: 1;
      border: 0;
      background: transparent;
      color: var(--so-muted);
      padding: 6px 8px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: 600;
    }
    .tab-btn[aria-selected="true"] {
      background: var(--so-bg);
      color: var(--so-fg);
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
    }

    /* Workspace Grid */
    .workspace {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .col-main,
    .col-side {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    html[data-mode="full"] .tab-bar {
      display: none;
    }
    @media (min-width: 880px) {
      html[data-mode="full"] .workspace {
        display: grid;
        grid-template-columns: minmax(0, 1.55fr) minmax(300px, 0.95fr);
        align-items: start;
        gap: 16px;
      }
    }
    @media (max-width: 879px) {
      html[data-mode="full"] .tab-bar {
        display: flex;
      }
    }

    /* Unknown Extension 4-card selector */
    .mode-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    @media (max-width: 440px) {
      .mode-grid {
        grid-template-columns: 1fr;
      }
    }
    .mode-card {
      text-align: left;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--so-border);
      background: var(--so-card-alt);
      display: flex;
      flex-direction: column;
      gap: 3px;
      cursor: pointer;
    }
    .mode-card[aria-pressed="true"] {
      background: var(--so-bg);
      border-color: var(--so-primary);
      box-shadow: inset 0 0 0 1px var(--so-primary);
    }
    .mode-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .mode-card-title {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--so-fg);
    }
    .mode-card-desc {
      font-size: 11.5px;
      color: var(--so-muted);
      font-weight: 400;
      line-height: 1.45;
    }
    .mode-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex: none;
    }
    .mode-dot.prompt { background: var(--so-prompt); }
    .mode-dot.open { background: var(--so-open); }
    .mode-dot.reveal { background: var(--so-reveal); }
    .mode-dot.native { background: var(--so-native); }

    /* Custom Extension Lanes */
    .lanes-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
    }
    @media (min-width: 720px) {
      html[data-mode="full"] .lanes-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    .lane {
      border: 1px solid var(--so-border);
      border-radius: 10px;
      padding: 11px 12px;
      background: var(--so-card-alt);
      display: flex;
      flex-direction: column;
      gap: 9px;
      min-width: 0;
    }
    .lane.open { border-top: 2px solid var(--so-open); }
    .lane.reveal { border-top: 2px solid var(--so-reveal); }
    .lane.native { border-top: 2px solid var(--so-native); }
    .lane-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .lane-title {
      font-size: 12.5px;
      font-weight: 700;
    }
    .lane-count {
      font-family: var(--so-mono);
      font-size: 11px;
      color: var(--so-muted);
      font-variant-numeric: tabular-nums;
    }
    .lane-hint {
      font-size: 11px;
      color: var(--so-muted);
      margin-top: -5px;
    }
    .chip-pool {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      min-height: 28px;
      align-content: flex-start;
    }
    .chip-empty {
      font-size: 11.5px;
      color: var(--so-muted);
      opacity: 0.78;
    }
    .ext-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border-radius: 7px;
      padding: 2px 4px 2px 8px;
      font-family: var(--so-mono);
      font-size: 11.5px;
      font-weight: 600;
      border: 1px solid var(--so-border);
      background: var(--so-bg);
      color: var(--so-fg);
    }
    .ext-chip.open { border-color: var(--so-open-bd); color: var(--so-open); }
    .ext-chip.reveal { border-color: var(--so-reveal-bd); color: var(--so-reveal); }
    .ext-chip.native { border-color: var(--so-native-bd); color: var(--so-native); }
    .ext-chip-label {
      cursor: pointer;
    }
    .ext-chip-del {
      border: 0;
      background: transparent;
      color: var(--so-muted);
      padding: 0 4px;
      font-size: 13px;
      line-height: 1;
      border-radius: 4px;
    }
    .ext-chip-del:hover:not(:disabled) {
      background: var(--so-err-bg);
      color: var(--so-err);
    }
    .lane-add-form {
      display: flex;
      gap: 6px;
      margin-top: auto;
    }
    .lane-add-form button {
      flex: none;
      white-space: nowrap;
      padding: 5px 8px;
    }
    .lane-input {
      flex: 1;
      min-width: 0;
      padding: 5px 8px;
      border-radius: 7px;
      border: 1px solid var(--so-border);
      background: var(--so-bg);
      color: var(--so-fg);
      font-family: var(--so-mono);
      font-size: 11.5px;
    }

    /* Built-in Categories */
    .cat-list {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .cat-item {
      border: 1px solid var(--so-border);
      border-radius: 10px;
      padding: 11px 12px;
      background: var(--so-card-alt);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cat-item-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .cat-info {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }
    .cat-title-row {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
    .cat-title {
      font-size: 12.5px;
      font-weight: 700;
    }
    .cat-desc {
      font-size: 11.5px;
      color: var(--so-muted);
    }
    .cat-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      align-items: center;
    }
    .builtin-chip {
      font-family: var(--so-mono);
      font-size: 11px;
      padding: 1px 7px;
      border-radius: 6px;
      border: 1px solid var(--so-border);
      background: var(--so-bg);
      color: var(--so-muted);
      font-weight: 500;
    }
    .builtin-chip:hover:not(:disabled) {
      color: var(--so-fg);
      border-color: var(--so-primary);
    }
    .builtin-chip.match {
      color: var(--so-fg);
      border-color: var(--so-primary);
      background: rgba(37, 99, 235, 0.14);
    }
    .sub-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px dashed var(--so-border);
      background: var(--so-bg);
    }

    /* Stats KPIs */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .stat-box {
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid var(--so-border);
      background: var(--so-card-alt);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .stat-val {
      font-family: var(--so-mono);
      font-size: 18px;
      font-weight: 700;
      line-height: 1.25;
      font-variant-numeric: tabular-nums;
    }
    .stat-label {
      font-size: 11px;
      color: var(--so-muted);
    }

    /* Scope rows */
    .scope-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 10px;
      border-radius: 9px;
      border: 1px solid var(--so-border);
      background: var(--so-card-alt);
    }
    .shortcut-tip {
      font-size: 11.5px;
      color: var(--so-muted);
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--so-card-alt);
      border-left: 3px solid var(--so-native);
    }
    kbd {
      font-family: var(--so-mono);
      font-size: 10.5px;
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--so-border-strong);
      background: var(--so-bg);
      color: var(--so-fg);
    }

    /* Logs */
    .filter-row {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
    }
    .filter-pill {
      font-size: 11px;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid var(--so-border);
      background: transparent;
      color: var(--so-muted);
    }
    .filter-pill[aria-pressed="true"] {
      background: var(--so-fg);
      color: var(--so-bg);
      border-color: transparent;
    }
    .log-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 300px;
      overflow-y: auto;
    }
    .log-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 9px;
      border-radius: 8px;
      background: var(--so-card-alt);
      border: 1px solid var(--so-border);
      font-size: 11.5px;
    }
    .log-main {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .log-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: var(--so-mono);
      font-size: 11.5px;
    }
    .log-src {
      font-size: 10.5px;
      color: var(--so-muted);
      flex: none;
    }
    .log-time {
      font-family: var(--so-mono);
      font-size: 11px;
      color: var(--so-muted);
      flex: none;
      font-variant-numeric: tabular-nums;
    }

    /* Reset bar */
    .reset-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .reset-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
  </style>
</head>
<body>
  <div class="app">
    <header class="topbar">
      <div class="brand">
        <div class="brand-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <path d="M9 15l6-6"></path>
            <polyline points="11 9 15 9 15 13"></polyline>
          </svg>
        </div>
        <div class="brand-text">
          <div class="brand-row">
            <h1 class="brand-title">Smart Open</h1>
            <span class="ver-pill">v${safeVersion}</span>
          </div>
          <div class="conn-line">
            <span class="dot" id="conn-dot" data-connected="false"></span>
            <span id="conn-text">正在连接 Antigravity 窗口...</span>
          </div>
        </div>
      </div>
      <div class="topbar-controls">
        <span class="sync-badge" id="save-feedback">等待同步</span>
        <label class="switch-wrap">
          <input type="checkbox" class="switch-input" id="toggle-enabled" />
          <span>启用智能单击</span>
        </label>
        <button type="button" class="btn-sm" id="btn-refresh">刷新</button>
      </div>
    </header>

    <section class="card sim-card" aria-label="实时规则模拟测试器">
      <div class="card-head">
        <div>
          <h2 class="card-title">实时规则模拟与快捷改派</h2>
          <p class="card-sub">输入任意文件名、路径或后缀，立即预览单击后的实际路由，并可一键调整该后缀的打开方式。</p>
        </div>
      </div>
      <div class="sim-input-row">
        <input type="text" class="text-input" id="sim-input" placeholder="输入文件名或后缀，如 design.fy、README.md、report.pdf、setup.exe、C:\\Work\\" />
      </div>
      <div class="sample-row" id="sim-samples">
        <span class="sample-label">快捷试测：</span>
      </div>
      <div class="sim-result" id="sim-result">
        <div class="sim-result-top">
          <div class="sim-route-flow">
            <span class="sim-target" id="sim-target">design.fy</span>
            <span class="sim-arrow">→</span>
            <span class="badge prompt" id="sim-badge">首次点击弹窗</span>
          </div>
          <span class="sim-reason" id="sim-reason">正在加载规则...</span>
        </div>
        <div class="sim-actions" id="sim-actions"></div>
      </div>
    </section>

    <nav class="tab-bar" role="tablist" aria-label="设置分区">
      <button type="button" class="tab-btn" role="tab" data-tab="rules" aria-selected="true">规则与分类</button>
      <button type="button" class="tab-btn" role="tab" data-tab="custom" aria-selected="false">自定义后缀</button>
      <button type="button" class="tab-btn" role="tab" data-tab="activity" aria-selected="false">范围与日志</button>
    </nav>

    <div class="workspace">
      <div class="col-main">
        <section class="card" data-section="rules">
          <div class="card-head">
            <div>
              <h2 class="card-title">未列出后缀的默认行为</h2>
              <p class="card-sub">针对未归入下方内置分类、也未加入自定义名单的格式（如 .fy、.json 等）。</p>
            </div>
          </div>
          <div class="mode-grid" id="unknown-mode-grid" role="radiogroup" aria-label="未列出后缀默认行为"></div>
        </section>

        <section class="card" data-section="custom">
          <div class="card-head">
            <div>
              <h2 class="card-title">自定义后缀可视化标签池</h2>
              <p class="card-sub">添加或删除后缀立即热生效；同后缀移入新池时自动清理旧池冲突，高危可执行脚本仍强制定位文件夹。</p>
            </div>
          </div>
          <div class="lanes-grid" id="custom-lanes"></div>
        </section>

        <section class="card" data-section="rules">
          <div class="card-head">
            <div>
              <h2 class="card-title">内置文件分类规则</h2>
              <p class="card-sub">点击任意后缀标签可快速载入上方测试器做单独覆盖；关闭分类后对应格式保留内置打开。</p>
            </div>
            <input type="text" class="lane-input" id="cat-search" style="max-width: 200px;" placeholder="搜索后缀 (如 .md / .pdf)" />
          </div>
          <div class="cat-list" id="cat-list"></div>
        </section>
      </div>

      <div class="col-side">
        <section class="card" data-section="activity">
          <div class="card-head">
            <h2 class="card-title">规则概览</h2>
          </div>
          <div class="stats-grid" id="stats-grid"></div>
          <div class="shortcut-tip">
            临时内置打开：按住 <kbd>Alt</kbd> / <kbd>Ctrl</kbd> / <kbd>Shift</kbd> 单击任意文件链接，可临时跳过外跳规则直接走内置页面。
          </div>
        </section>

        <section class="card" data-section="activity">
          <div class="card-head">
            <h2 class="card-title">拦截范围与反馈</h2>
          </div>
          <label class="scope-row">
            <span class="cat-info">
              <span class="cat-title">拦截对话区文件与文件夹链接</span>
              <span class="cat-desc">覆盖回答正文与用户消息里的本地文件链接。</span>
            </span>
            <input type="checkbox" class="switch-input" id="toggle-chat-links" />
          </label>
          <label class="scope-row">
            <span class="cat-info">
              <span class="cat-title">拦截右侧文件树条目</span>
              <span class="cat-desc">覆盖工作区侧栏本地文件条目（SSH 远端窗口自动跳过）。</span>
            </span>
            <input type="checkbox" class="switch-input" id="toggle-file-tree" />
          </label>
          <label class="scope-row">
            <span class="cat-info">
              <span class="cat-title">显示右下角轻量状态提示</span>
              <span class="cat-desc">触发外跳打开、安全降级定位或发生错误时短暂提示。</span>
            </span>
            <input type="checkbox" class="switch-input" id="toggle-toast" />
          </label>
        </section>

        <section class="card" data-section="activity">
          <div class="card-head">
            <h2 class="card-title">最近操作记录</h2>
            <div class="filter-row" id="log-filters"></div>
          </div>
          <div class="log-list" id="log-list"></div>
        </section>

        <section class="card" data-section="activity">
          <div class="reset-row">
            <div class="cat-info">
              <span class="cat-title">恢复默认配置</span>
              <span class="cat-desc">重置所有分类开关与自定义后缀名单。</span>
            </div>
            <div class="reset-actions">
              <button type="button" class="btn-sm" id="btn-reset-arm">恢复默认</button>
              <button type="button" class="btn-sm btn-danger" id="btn-reset-confirm" hidden>确认重置</button>
              <button type="button" class="btn-sm" id="btn-reset-cancel" hidden>取消</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>

  <script>
    (() => {
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      const rawSearch = typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string'
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : location.search;
      const token = (injected && typeof injected.token === 'string' && injected.token)
        || new URLSearchParams(rawSearch).get('token')
        || '';

      const SAFE_EXT_RE = /^\\.[a-z0-9][a-z0-9+-]{0,23}$/;
      const el = id => document.getElementById(id);
      const feedback = el('save-feedback');

      let saveChain = Promise.resolve();
      let stateData = null;
      let lastRenderedSettingsVersion = -1;
      let activeTab = 'rules';
      let logFilter = 'all';
      let catSearch = '';
      const expandedCats = new Set();

      const UNKNOWN_MODES = [
        { value: 'prompt', title: '首次点击弹窗', desc: '首次点击未列出后缀时弹窗选择并记住规则', tone: 'prompt' },
        { value: 'open', title: '全部默认打开', desc: '未知后缀直开默认应用，可执行/脚本仍仅定位文件夹', tone: 'open' },
        { value: 'reveal', title: '全部打开文件夹', desc: '未知后缀统一在系统文件管理器中定位选中', tone: 'reveal' },
        { value: 'native', title: '全部内置打开', desc: '未知后缀保持在 Antigravity 原生页面打开', tone: 'native' }
      ];

      const CUSTOM_LANES = [
        {
          key: 'customOpenExtensions',
          title: '默认应用打开',
          hint: '强制用系统默认程序打开（高危可执行除外）',
          tone: 'open',
          placeholder: '如 .fy 或 .zip'
        },
        {
          key: 'customRevealExtensions',
          title: '打开所在文件夹',
          hint: '单击改为打开目录并定位选中该文件',
          tone: 'reveal',
          placeholder: '如 .iso 或 .rar'
        },
        {
          key: 'alwaysNativeExtensions',
          title: '始终内置打开',
          hint: '最高优先级，永远在 Antigravity 内打开',
          tone: 'native',
          placeholder: '如 .svg 或 .txt'
        }
      ];

      const SIM_SAMPLES = [
        { label: 'design.fy', value: 'design.fy' },
        { label: 'README.md', value: 'README.md' },
        { label: 'report.pdf', value: 'report.pdf' },
        { label: 'photo.png', value: 'photo.png' },
        { label: 'setup.exe', value: 'setup.exe' },
        { label: 'script.py', value: 'script.py' },
        { label: '项目文件夹/', value: 'C:\\\\Work\\\\Assets\\\\' }
      ];

      function clearNode(node) {
        while (node.firstChild) node.removeChild(node.firstChild);
      }

      function setFeedback(text, tone = '') {
        feedback.textContent = text;
        if (tone) feedback.setAttribute('data-tone', tone);
        else feedback.removeAttribute('data-tone');
      }

      function headers(isJson) {
        const h = {};
        if (token) h['x-sidecar-token'] = token;
        if (isJson) h['Content-Type'] = 'application/json';
        return h;
      }

      async function apiGet(path) {
        const res = await fetch(path, { method: 'GET', headers: headers(false) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data;
      }

      async function apiPost(path, body) {
        const res = await fetch(path, {
          method: 'POST',
          headers: headers(true),
          body: JSON.stringify(body || {})
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data;
      }

      function enqueueSave(task) {
        const next = saveChain.then(task, task);
        saveChain = next.catch(() => {});
        return next;
      }

      function savePatch(patch, okMsg) {
        return enqueueSave(async () => {
          setFeedback('保存中...', '');
          try {
            const data = await apiPost('/api/settings', patch);
            applyState(data, { forceSettingsRender: true });
            setFeedback(okMsg || '已同步生效', 'ok');
          } catch (err) {
            setFeedback('保存失败: ' + err.message, 'err');
          }
        });
      }

      function normalizeExt(raw) {
        if (typeof raw !== 'string') return '';
        let s = raw.trim().toLowerCase();
        if (!s) return '';
        while (s.startsWith('*')) s = s.slice(1).trim();
        if (!s.startsWith('.')) s = '.' + s;
        return SAFE_EXT_RE.test(s) ? s : '';
      }

      function parseInputExts(raw) {
        const parts = String(raw || '').split(/[\\s,;，；]+/).filter(Boolean);
        const out = [];
        const seen = new Set();
        for (const p of parts) {
          const ext = normalizeExt(p);
          if (ext && !seen.has(ext)) {
            seen.add(ext);
            out.push(ext);
          }
        }
        return out;
      }

      function extractSampleExt(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed) return { isDirectory: false, ext: '', display: '' };
        if (/[\\\\/]$/.test(trimmed)) {
          const cleanDir = trimmed.replace(/[\\\\/]+$/, '');
          const idx = Math.max(cleanDir.lastIndexOf('/'), cleanDir.lastIndexOf('\\\\'));
          const base = idx >= 0 ? cleanDir.slice(idx + 1) : cleanDir;
          const dot = base.lastIndexOf('.');
          const ext = dot > 0 ? base.slice(dot).toLowerCase() : '';
          return { isDirectory: true, ext: SAFE_EXT_RE.test(ext) ? ext : '', display: trimmed };
        }
        if (/^\\.?[a-z0-9][a-z0-9+-]{0,23}$/i.test(trimmed) && !trimmed.includes('/') && !trimmed.includes('\\\\')) {
          if (trimmed.startsWith('.')) {
            return { isDirectory: false, ext: trimmed.toLowerCase(), display: '示例' + trimmed.toLowerCase() };
          }
        }
        const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\\\'));
        const base = (idx >= 0 ? trimmed.slice(idx + 1) : trimmed).replace(/[. ]+$/, '');
        if (!base || base === '.' || base === '..') return { isDirectory: false, ext: '', display: trimmed };
        const dot = base.lastIndexOf('.');
        if (dot <= 0) return { isDirectory: false, ext: '', display: trimmed };
        const ext = base.slice(dot).toLowerCase();
        return { isDirectory: false, ext: SAFE_EXT_RE.test(ext) ? ext : '', display: trimmed };
      }

      function simulateInput(raw) {
        const s = stateData?.settings || {};
        const b = stateData?.builtinExtensions || {};
        const cats = s.categories || {};
        const parsed = extractSampleExt(raw);
        const ext = parsed.ext;

        if (!parsed.display) {
          return { action: 'native', label: '等待输入', reason: '在上方输入文件名或后缀即可实时预览路由结果', ext: '', isDirectory: false, isHardForbidden: false };
        }
        if (s.enabled === false) {
          return { action: 'native', label: 'Antigravity 内置打开', reason: '总开关「启用智能单击」已关闭', ext, isDirectory: parsed.isDirectory, isHardForbidden: false };
        }

        const alwaysNative = new Set(s.alwaysNativeExtensions || []);
        const customReveal = new Set(s.customRevealExtensions || []);
        const customOpen = new Set(s.customOpenExtensions || []);
        const docs = new Set(b.documents || []);
        const plain = new Set(b.plainText || []);
        const markdown = new Set(b.markdown || []);
        const images = new Set(b.images || []);
        const media = new Set(b.media || []);
        const execs = new Set(b.executables || []);
        const hardForbidden = new Set(b.hardForbiddenOpen || b.executables || []);
        const bundleDirs = new Set(b.bundleDirectories || []);
        const isHard = Boolean(ext && hardForbidden.has(ext));

        if (parsed.isDirectory && bundleDirs.has(ext)) {
          if (alwaysNative.has(ext)) return { action: 'native', label: 'Antigravity 内置打开', reason: '命中自定义「始终内置打开」规则', ext, isDirectory: true, isHardForbidden: true };
          if (customReveal.has(ext) || cats.executables !== false || customOpen.has(ext)) {
            return { action: 'reveal', label: '打开所在文件夹', reason: '应用包目录安全保护：仅定位所在文件夹', ext, isDirectory: true, isHardForbidden: true };
          }
          return { action: 'native', label: 'Antigravity 内置打开', reason: '可执行保护分类已关闭', ext, isDirectory: true, isHardForbidden: true };
        }
        if (parsed.isDirectory) {
          if (cats.folders === false) {
            return { action: 'native', label: 'Antigravity 内置打开', reason: '内置「文件夹」分类已关闭', ext, isDirectory: true, isHardForbidden: false };
          }
          return { action: 'open', label: '默认文件管理器打开', reason: '命中内置「文件夹」规则（文件树目录' + (s.openFileTreeFolders ? '也会直开' : '默认保留展开折叠') + '）', ext, isDirectory: true, isHardForbidden: false };
        }
        if (!ext) {
          return { action: 'native', label: 'Antigravity 内置打开', reason: '无后缀文件默认保留内置打开', ext: '', isDirectory: false, isHardForbidden: false };
        }
        if (alwaysNative.has(ext)) {
          return { action: 'native', label: 'Antigravity 内置打开', reason: '命中自定义「始终内置打开」(最高优先级)', ext, isDirectory: false, isHardForbidden: isHard };
        }
        if (customReveal.has(ext)) {
          return { action: 'reveal', label: '打开所在文件夹', reason: '命中自定义「打开所在文件夹」名单', ext, isDirectory: false, isHardForbidden: isHard };
        }
        if (cats.executables !== false && execs.has(ext)) {
          return { action: 'reveal', label: '打开所在文件夹', reason: '命中内置「可执行与安装包」安全保护，绝不直接运行', ext, isDirectory: false, isHardForbidden: isHard };
        }
        if (customOpen.has(ext)) {
          if (isHard) return { action: 'reveal', label: '打开所在文件夹', reason: '安全上限生效：该后缀可被系统执行，已强制降级为定位文件夹', ext, isDirectory: false, isHardForbidden: true };
          return { action: 'open', label: '默认应用打开', reason: '命中自定义「默认应用打开」名单', ext, isDirectory: false, isHardForbidden: false };
        }
        if (docs.has(ext)) {
          return cats.documents !== false
            ? { action: 'open', label: '默认应用打开', reason: '命中内置「办公与便携文档」分类', ext, isDirectory: false, isHardForbidden: false }
            : { action: 'native', label: 'Antigravity 内置打开', reason: '「办公与便携文档」分类已关闭，保留内置打开', ext, isDirectory: false, isHardForbidden: false };
        }
        if (plain.has(ext)) {
          return cats.plainText !== false
            ? { action: 'open', label: '默认应用打开', reason: '命中内置「纯文本文件」分类', ext, isDirectory: false, isHardForbidden: false }
            : { action: 'native', label: 'Antigravity 内置打开', reason: '「纯文本文件」分类已关闭，保留内置打开', ext, isDirectory: false, isHardForbidden: false };
        }
        if (markdown.has(ext)) {
          return cats.markdown === true
            ? { action: 'open', label: '默认应用打开', reason: '已开启「Markdown 文档」外跳开关', ext, isDirectory: false, isHardForbidden: false }
            : { action: 'native', label: 'Antigravity 内置打开', reason: 'Markdown 默认在 Antigravity 内置页面渲染打开', ext, isDirectory: false, isHardForbidden: false };
        }
        if (images.has(ext)) {
          return cats.images !== false
            ? { action: 'open', label: '默认应用打开', reason: '命中内置「图片类文件」分类', ext, isDirectory: false, isHardForbidden: false }
            : { action: 'native', label: 'Antigravity 内置打开', reason: '「图片类文件」分类已关闭，保留内置打开', ext, isDirectory: false, isHardForbidden: false };
        }
        if (media.has(ext)) {
          return cats.media !== false
            ? { action: 'open', label: '默认应用打开', reason: '命中内置「音频与视频」分类', ext, isDirectory: false, isHardForbidden: false }
            : { action: 'native', label: 'Antigravity 内置打开', reason: '「音频与视频」分类已关闭，保留内置打开', ext, isDirectory: false, isHardForbidden: false };
        }
        if (execs.has(ext)) {
          return { action: 'native', label: 'Antigravity 内置打开', reason: '「可执行与安装包」分类已关闭，保留内置打开', ext, isDirectory: false, isHardForbidden: isHard };
        }

        const unknown = s.unknownExtensionAction || 'prompt';
        if (unknown === 'open') {
          if (isHard) return { action: 'reveal', label: '打开所在文件夹', reason: '当前为全部外跳模式，但高危可执行/脚本仍强制仅定位文件夹', ext, isDirectory: false, isHardForbidden: true };
          return { action: 'open', label: '默认应用打开', reason: '未列出后缀，按「全部默认打开」策略直开系统默认应用', ext, isDirectory: false, isHardForbidden: false };
        }
        if (unknown === 'reveal') {
          return { action: 'reveal', label: '打开所在文件夹', reason: '未列出后缀，按「全部打开文件夹」策略定位文件', ext, isDirectory: false, isHardForbidden: isHard };
        }
        if (unknown === 'prompt') {
          return { action: 'prompt', label: '首次点击弹窗', reason: isHard ? '未列出高危脚本，首次点击将弹窗供选择定位文件夹或内置打开' : '未列出后缀，首次点击将弹出规则选择框', ext, isDirectory: false, isHardForbidden: isHard };
        }
        return { action: 'native', label: 'Antigravity 内置打开', reason: '未列出后缀，按「全部内置打开」策略处理', ext, isDirectory: false, isHardForbidden: isHard };
      }

      function routeExtensionToLane(exts, targetKey) {
        const s = stateData?.settings || {};
        const hard = new Set(stateData?.builtinExtensions?.hardForbiddenOpen || []);
        let openList = [...(s.customOpenExtensions || [])];
        let revealList = [...(s.customRevealExtensions || [])];
        let nativeList = [...(s.alwaysNativeExtensions || [])];

        let downgraded = [];
        for (const ext of exts) {
          openList = openList.filter(x => x !== ext);
          revealList = revealList.filter(x => x !== ext);
          nativeList = nativeList.filter(x => x !== ext);
          if (targetKey === 'customOpenExtensions') {
            if (hard.has(ext)) {
              revealList.push(ext);
              downgraded.push(ext);
            } else {
              openList.push(ext);
            }
          } else if (targetKey === 'customRevealExtensions') {
            revealList.push(ext);
          } else if (targetKey === 'alwaysNativeExtensions') {
            nativeList.push(ext);
          }
        }

        const msg = downgraded.length
          ? downgraded.join(', ') + ' 为高危可执行格式，已自动归入「打开所在文件夹」'
          : (targetKey ? '后缀规则已保存并同步' : '已清除该后缀自定义覆盖');
        void savePatch({
          customOpenExtensions: openList,
          customRevealExtensions: revealList,
          alwaysNativeExtensions: nativeList
        }, msg);
      }

      function renderSimulator() {
        const raw = el('sim-input').value;
        const sim = simulateInput(raw);
        el('sim-target').textContent = raw.trim() || '未输入目标';
        const badge = el('sim-badge');
        badge.className = 'badge ' + sim.action;
        badge.textContent = sim.label;
        el('sim-reason').textContent = sim.reason;

        const actWrap = el('sim-actions');
        clearNode(actWrap);
        if (!sim.ext || sim.isDirectory) return;

        const s = stateData?.settings || {};
        const inOpen = (s.customOpenExtensions || []).includes(sim.ext);
        const inReveal = (s.customRevealExtensions || []).includes(sim.ext);
        const inNative = (s.alwaysNativeExtensions || []).includes(sim.ext);

        const mkBtn = (text, onClick, { disabled = false, title = '' } = {}) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn-sm';
          b.textContent = text;
          b.disabled = disabled;
          if (title) b.title = title;
          b.addEventListener('click', onClick);
          actWrap.appendChild(b);
        };

        mkBtn(
          sim.isHardForbidden ? '禁止直开 (安全保护)' : ('设为默认应用打开 ' + sim.ext),
          () => routeExtensionToLane([sim.ext], 'customOpenExtensions'),
          { disabled: sim.isHardForbidden || inOpen, title: sim.isHardForbidden ? '高危可执行或脚本后缀不允许直接运行' : '' }
        );
        mkBtn(
          '设为打开所在文件夹 ' + sim.ext,
          () => routeExtensionToLane([sim.ext], 'customRevealExtensions'),
          { disabled: inReveal }
        );
        mkBtn(
          '设为始终内置打开 ' + sim.ext,
          () => routeExtensionToLane([sim.ext], 'alwaysNativeExtensions'),
          { disabled: inNative }
        );
        if (inOpen || inReveal || inNative) {
          mkBtn('清除自定义覆盖', () => routeExtensionToLane([sim.ext], ''));
        }
      }

      function renderUnknownModes(currentVal) {
        const grid = el('unknown-mode-grid');
        clearNode(grid);
        for (const item of UNKNOWN_MODES) {
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'mode-card';
          card.setAttribute('data-unknown-mode', item.value);
          card.setAttribute('aria-pressed', currentVal === item.value ? 'true' : 'false');

          const head = document.createElement('div');
          head.className = 'mode-card-head';
          const title = document.createElement('span');
          title.className = 'mode-card-title';
          title.textContent = item.title;
          const dot = document.createElement('span');
          dot.className = 'mode-dot ' + item.tone;
          head.appendChild(title);
          head.appendChild(dot);

          const desc = document.createElement('span');
          desc.className = 'mode-card-desc';
          desc.textContent = item.desc;

          card.appendChild(head);
          card.appendChild(desc);
          card.addEventListener('click', () => {
            if (currentVal === item.value) return;
            void savePatch({ unknownExtensionAction: item.value }, '已切换未列出后缀策略：' + item.title);
          });
          grid.appendChild(card);
        }
      }

      function renderCustomLanes(settings) {
        const grid = el('custom-lanes');
        const focusedKey = document.activeElement?.getAttribute?.('data-lane-input') || '';
        const draftValues = {};
        for (const inp of grid.querySelectorAll('input[data-lane-input]')) {
          draftValues[inp.getAttribute('data-lane-input')] = inp.value;
        }
        clearNode(grid);

        for (const lane of CUSTOM_LANES) {
          const list = Array.isArray(settings[lane.key]) ? settings[lane.key] : [];
          const box = document.createElement('div');
          box.className = 'lane ' + lane.tone;
          box.setAttribute('data-lane', lane.key);

          const head = document.createElement('div');
          head.className = 'lane-head';
          const title = document.createElement('span');
          title.className = 'lane-title';
          title.textContent = lane.title;
          const count = document.createElement('span');
          count.className = 'lane-count';
          count.textContent = list.length + ' / 128';
          head.appendChild(title);
          head.appendChild(count);

          const hint = document.createElement('div');
          hint.className = 'lane-hint';
          hint.textContent = lane.hint;

          const pool = document.createElement('div');
          pool.className = 'chip-pool';
          if (!list.length) {
            const empty = document.createElement('span');
            empty.className = 'chip-empty';
            empty.textContent = '暂无自定义后缀';
            pool.appendChild(empty);
          } else {
            for (const ext of list) {
              const chip = document.createElement('span');
              chip.className = 'ext-chip ' + lane.tone;
              const lbl = document.createElement('span');
              lbl.className = 'ext-chip-label';
              lbl.textContent = ext;
              lbl.title = '点击在测试器中查看 ' + ext;
              lbl.addEventListener('click', () => {
                el('sim-input').value = '示例' + ext;
                renderSimulator();
                el('sim-input').scrollIntoView({ behavior: 'smooth', block: 'center' });
              });
              const del = document.createElement('button');
              del.type = 'button';
              del.className = 'ext-chip-del';
              del.setAttribute('aria-label', '移除 ' + ext);
              del.textContent = '×';
              del.addEventListener('click', () => {
                const next = list.filter(x => x !== ext);
                void savePatch({ [lane.key]: next }, '已移除 ' + ext);
              });
              chip.appendChild(lbl);
              chip.appendChild(del);
              pool.appendChild(chip);
            }
          }

          const form = document.createElement('form');
          form.className = 'lane-add-form';
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'lane-input';
          input.setAttribute('data-lane-input', lane.key);
          input.placeholder = lane.placeholder;
          if (draftValues[lane.key]) input.value = draftValues[lane.key];

          const addBtn = document.createElement('button');
          addBtn.type = 'submit';
          addBtn.className = 'btn-sm';
          addBtn.textContent = '+ 添加';

          form.addEventListener('submit', e => {
            e.preventDefault();
            const parsed = parseInputExts(input.value);
            if (!parsed.length) {
              setFeedback('请输入有效后缀，例如 .fy 或 zip', 'warn');
              return;
            }
            input.value = '';
            routeExtensionToLane(parsed, lane.key);
          });

          form.appendChild(input);
          form.appendChild(addBtn);

          box.appendChild(head);
          box.appendChild(hint);
          box.appendChild(pool);
          box.appendChild(form);
          grid.appendChild(box);
        }

        if (focusedKey) {
          const toFocus = grid.querySelector('input[data-lane-input="' + focusedKey + '"]');
          if (toFocus) toFocus.focus();
        }
      }

      function renderCategories(settings, builtins) {
        const container = el('cat-list');
        clearNode(container);
        const cats = settings.categories || {};
        const q = catSearch.trim().toLowerCase();

        const defs = [
          {
            key: 'documents',
            title: '办公与便携文档',
            checked: cats.documents !== false,
            onTone: 'open',
            onLabel: '默认应用打开',
            offLabel: '保留内置打开',
            desc: 'Word / Excel / PowerPoint / PDF / 思维导图等常用文档',
            exts: builtins.documents || []
          },
          {
            key: 'plainText',
            title: '纯文本文件',
            checked: cats.plainText !== false,
            onTone: 'open',
            onLabel: '默认应用打开',
            offLabel: '保留内置打开',
            desc: '普通纯文本说明与日志文件',
            exts: builtins.plainText || []
          },
          {
            key: 'markdown',
            title: 'Markdown 文档',
            checked: cats.markdown === true,
            onTone: 'open',
            onLabel: '默认应用打开',
            offLabel: '默认内置打开',
            desc: '默认关闭以保留 Antigravity 内置 Markdown 预览与锚点跳转；勾选后改为系统默认应用打开',
            exts: builtins.markdown || []
          },
          {
            key: 'images',
            title: '图片与设计稿',
            checked: cats.images !== false,
            onTone: 'open',
            onLabel: '默认应用打开',
            offLabel: '保留内置打开',
            desc: '常见位图、矢量图、RAW 与设计源文件',
            exts: builtins.images || []
          },
          {
            key: 'media',
            title: '音频与视频文件',
            checked: cats.media !== false,
            onTone: 'open',
            onLabel: '默认应用打开',
            offLabel: '保留内置打开',
            desc: '直接交由系统默认播放器打开（已排除 .ts / .mts 代码文件）',
            exts: builtins.media || []
          },
          {
            key: 'folders',
            title: '本地文件夹',
            checked: cats.folders !== false,
            onTone: 'open',
            onLabel: '默认文件管理器打开',
            offLabel: '保留内置处理',
            desc: '对话中的本地目录链接单击直接打开（悬停自动识别无后缀目录）',
            exts: [],
            hasTreeFolderSub: true
          },
          {
            key: 'executables',
            title: '可执行、脚本与安装包',
            checked: cats.executables !== false,
            onTone: 'reveal',
            onLabel: '打开所在文件夹',
            offLabel: '已关闭保护分类',
            desc: '安全策略：单击定位到所在文件夹并选中文件，绝不直接运行',
            exts: builtins.executables || []
          }
        ];

        let shownCount = 0;
        for (const item of defs) {
          const matchedExts = q ? item.exts.filter(x => x.includes(q)) : item.exts;
          const titleHit = !q || item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q);
          if (q && !titleHit && !matchedExts.length) continue;
          shownCount += 1;

          const card = document.createElement('div');
          card.className = 'cat-item';

          const top = document.createElement('div');
          top.className = 'cat-item-top';

          const info = document.createElement('div');
          info.className = 'cat-info';
          const titleRow = document.createElement('div');
          titleRow.className = 'cat-title-row';

          const title = document.createElement('span');
          title.className = 'cat-title';
          title.textContent = item.title;
          const badge = document.createElement('span');
          badge.className = 'badge ' + (item.checked ? item.onTone : 'native');
          badge.textContent = item.checked ? item.onLabel : item.offLabel;
          titleRow.appendChild(title);
          titleRow.appendChild(badge);

          const desc = document.createElement('span');
          desc.className = 'cat-desc';
          desc.textContent = item.desc;

          info.appendChild(titleRow);
          info.appendChild(desc);

          const sw = document.createElement('input');
          sw.type = 'checkbox';
          sw.className = 'switch-input';
          sw.id = 'cat-' + item.key;
          sw.checked = item.checked;
          sw.setAttribute('aria-label', item.title);
          sw.addEventListener('change', e => {
            void savePatch({ categories: { [item.key]: Boolean(e.target.checked) } }, item.title + (e.target.checked ? ' 已开启' : ' 已改为内置打开'));
          });

          top.appendChild(info);
          top.appendChild(sw);
          card.appendChild(top);

          if (item.exts.length) {
            const chipsWrap = document.createElement('div');
            chipsWrap.className = 'cat-chips';
            const isExpanded = expandedCats.has(item.key) || Boolean(q);
            const visible = isExpanded ? item.exts : item.exts.slice(0, 12);
            for (const ext of visible) {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'builtin-chip' + (q && ext.includes(q) ? ' match' : '');
              btn.textContent = ext;
              btn.title = '点击在规则测试器中预览或单独覆盖 ' + ext;
              btn.addEventListener('click', () => {
                el('sim-input').value = '示例' + ext;
                renderSimulator();
                el('sim-input').scrollIntoView({ behavior: 'smooth', block: 'center' });
              });
              chipsWrap.appendChild(btn);
            }
            if (!q && item.exts.length > 12) {
              const moreBtn = document.createElement('button');
              moreBtn.type = 'button';
              moreBtn.className = 'builtin-chip';
              moreBtn.textContent = isExpanded ? '收起' : ('+' + (item.exts.length - 12) + ' 更多');
              moreBtn.addEventListener('click', () => {
                if (expandedCats.has(item.key)) expandedCats.delete(item.key);
                else expandedCats.add(item.key);
                renderCategories(stateData.settings, stateData.builtinExtensions);
              });
              chipsWrap.appendChild(moreBtn);
            }
            card.appendChild(chipsWrap);
          }

          if (item.hasTreeFolderSub) {
            const sub = document.createElement('label');
            sub.className = 'sub-row';
            const subInfo = document.createElement('span');
            subInfo.className = 'cat-info';
            const subT = document.createElement('span');
            subT.className = 'cat-title';
            subT.textContent = '文件树中的文件夹也单击直接打开';
            const subD = document.createElement('span');
            subD.className = 'cat-desc';
            subD.textContent = '默认关闭以保留侧栏展开/折叠体验；开启后点击目录名直开文件夹（点箭头仍可展开）';
            subInfo.appendChild(subT);
            subInfo.appendChild(subD);

            const subSw = document.createElement('input');
            subSw.type = 'checkbox';
            subSw.className = 'switch-input';
            subSw.id = 'toggle-tree-folders';
            subSw.checked = settings.openFileTreeFolders === true;
            subSw.disabled = cats.folders === false;
            subSw.addEventListener('change', e => {
              void savePatch({ openFileTreeFolders: Boolean(e.target.checked) }, '文件树文件夹规则已更新');
            });

            sub.appendChild(subInfo);
            sub.appendChild(subSw);
            card.appendChild(sub);
          }

          container.appendChild(card);
        }

        if (!shownCount) {
          const empty = document.createElement('p');
          empty.className = 'card-sub';
          empty.textContent = '未在内置分类中找到「' + catSearch + '」，可直接在上方测试器中输入并添加到自定义标签池。';
          container.appendChild(empty);
        }
      }

      function renderStats(settings) {
        const grid = el('stats-grid');
        clearNode(grid);
        const cats = settings.categories || {};
        const enabledCats = ['documents', 'plainText', 'markdown', 'images', 'media', 'folders', 'executables']
          .filter(k => k === 'markdown' ? cats[k] === true : cats[k] !== false).length;

        const items = [
          { val: enabledCats + ' / 7', label: '已启用的内置外跳分类' },
          { val: String((settings.customOpenExtensions || []).length), label: '自定义默认打开后缀' },
          { val: String((settings.customRevealExtensions || []).length), label: '自定义定位文件夹后缀' },
          { val: String((settings.alwaysNativeExtensions || []).length), label: '始终内置打开后缀' }
        ];
        for (const it of items) {
          const box = document.createElement('div');
          box.className = 'stat-box';
          const v = document.createElement('span');
          v.className = 'stat-val';
          v.textContent = it.val;
          const l = document.createElement('span');
          l.className = 'stat-label';
          l.textContent = it.label;
          box.appendChild(v);
          box.appendChild(l);
          grid.appendChild(box);
        }
      }

      function renderLogFilters() {
        const wrap = el('log-filters');
        clearNode(wrap);
        const filters = [
          ['all', '全部'],
          ['open', '默认打开'],
          ['reveal', '定位文件夹'],
          ['blocked', '拦截/异常']
        ];
        for (const [val, label] of filters) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'filter-pill';
          b.textContent = label;
          b.setAttribute('aria-pressed', logFilter === val ? 'true' : 'false');
          b.addEventListener('click', () => {
            logFilter = val;
            renderLogFilters();
            renderLogs(stateData?.bridge?.recentLogs || []);
          });
          wrap.appendChild(b);
        }
      }

      function renderLogs(logs) {
        const box = el('log-list');
        clearNode(box);
        const list = (Array.isArray(logs) ? logs : []).filter(item => {
          if (logFilter === 'all') return true;
          if (logFilter === 'open') return item.status === 'submitted' && item.action === 'open';
          if (logFilter === 'reveal') return item.status === 'submitted' && item.action === 'reveal';
          return item.status !== 'submitted';
        });

        if (!list.length) {
          const empty = document.createElement('p');
          empty.className = 'card-sub';
          empty.textContent = logFilter === 'all'
            ? '暂无操作记录。单击本地文件或文件夹后会实时显示在这里。'
            : '当前筛选条件下暂无记录。';
          box.appendChild(empty);
          return;
        }

        for (const item of list) {
          const row = document.createElement('div');
          row.className = 'log-item';

          const main = document.createElement('div');
          main.className = 'log-main';

          const pill = document.createElement('span');
          const cls = item.status === 'submitted'
            ? (item.action === 'reveal' ? 'reveal' : 'open')
            : 'err';
          pill.className = 'badge ' + cls;
          pill.textContent = item.status === 'submitted'
            ? (item.action === 'reveal' ? '定位文件夹' : '默认打开')
            : (item.status === 'blocked' ? '已拦截' : '失败');
          main.appendChild(pill);

          const name = document.createElement('span');
          name.className = 'log-name';
          const text = (item.name || item.detail || item.code || '-') + (item.detail && item.name ? ' (' + item.detail + ')' : '');
          name.textContent = text;
          name.title = text;
          main.appendChild(name);

          if (item.source === 'chat' || item.source === 'fileTree') {
            const src = document.createElement('span');
            src.className = 'log-src';
            src.textContent = item.source === 'fileTree' ? '文件树' : '对话';
            main.appendChild(src);
          }

          const time = document.createElement('span');
          time.className = 'log-time';
          try {
            time.textContent = new Date(item.at).toLocaleTimeString([], { hour12: false });
          } catch {
            time.textContent = '';
          }

          row.appendChild(main);
          row.appendChild(time);
          box.appendChild(row);
        }
      }

      function syncTabVisibility() {
        const isWideFull = document.documentElement.getAttribute('data-mode') === 'full' && window.innerWidth >= 880;
        for (const btn of document.querySelectorAll('.tab-btn')) {
          btn.setAttribute('aria-selected', btn.getAttribute('data-tab') === activeTab ? 'true' : 'false');
        }
        for (const sec of document.querySelectorAll('[data-section]')) {
          const show = isWideFull || sec.getAttribute('data-section') === activeTab;
          sec.hidden = !show;
        }
      }

      function applyState(data, { forceSettingsRender = false } = {}) {
        stateData = data;
        const bridge = data.bridge || {};
        const s = data.settings || {};
        const builtins = data.builtinExtensions || {};

        el('conn-dot').setAttribute('data-connected', bridge.connected ? 'true' : 'false');
        if (bridge.connected) {
          const sshPart = bridge.sshSkippedWindows > 0 ? ' · 已跳过 ' + bridge.sshSkippedWindows + ' 个 SSH 窗口' : '';
          el('conn-text').textContent = '已接入 ' + bridge.attachedWindows + ' 个本地窗口 (端口 ' + bridge.debugPort + ')' + sshPart;
        } else {
          el('conn-text').textContent = bridge.lastError || '等待 Antigravity 本地调试端口就绪';
        }

        const nextVer = Number(data.settingsVersion || 0);
        if (forceSettingsRender || nextVer !== lastRenderedSettingsVersion) {
          lastRenderedSettingsVersion = nextVer;
          el('toggle-enabled').checked = s.enabled !== false;
          el('toggle-chat-links').checked = s.interceptChatLinks !== false;
          el('toggle-file-tree').checked = s.interceptFileTree !== false;
          el('toggle-toast').checked = s.showToast !== false;

          renderUnknownModes(s.unknownExtensionAction || 'prompt');
          renderCustomLanes(s);
          renderCategories(s, builtins);
          renderStats(s);
          renderSimulator();
        }
        renderLogs(bridge.recentLogs || []);
      }

      async function refresh() {
        try {
          const data = await apiGet('/api/state');
          applyState(data);
          if (feedback.textContent === '等待同步') setFeedback('已实时同步', 'ok');
        } catch (err) {
          el('conn-text').textContent = '状态读取失败: ' + err.message;
          setFeedback('连接异常', 'err');
        }
      }

      // Mount simulator sample chips
      const sampleWrap = el('sim-samples');
      for (const sm of SIM_SAMPLES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sample-btn';
        b.textContent = sm.label;
        b.addEventListener('click', () => {
          el('sim-input').value = sm.value;
          renderSimulator();
        });
        sampleWrap.appendChild(b);
      }
      el('sim-input').value = 'design.fy';
      el('sim-input').addEventListener('input', () => renderSimulator());

      el('cat-search').addEventListener('input', e => {
        catSearch = e.target.value || '';
        if (stateData) renderCategories(stateData.settings, stateData.builtinExtensions);
      });

      for (const tabBtn of document.querySelectorAll('.tab-btn')) {
        tabBtn.addEventListener('click', () => {
          activeTab = tabBtn.getAttribute('data-tab') || 'rules';
          syncTabVisibility();
        });
      }
      window.addEventListener('resize', syncTabVisibility);

      el('toggle-enabled').addEventListener('change', e => {
        void savePatch({ enabled: Boolean(e.target.checked) }, e.target.checked ? '已启用智能单击' : '已暂停智能单击');
      });
      el('toggle-chat-links').addEventListener('change', e => {
        void savePatch({ interceptChatLinks: Boolean(e.target.checked) }, '对话区拦截设置已同步');
      });
      el('toggle-file-tree').addEventListener('change', e => {
        void savePatch({ interceptFileTree: Boolean(e.target.checked) }, '文件树拦截设置已同步');
      });
      el('toggle-toast').addEventListener('change', e => {
        void savePatch({ showToast: Boolean(e.target.checked) }, '提示设置已同步');
      });

      // Two-step safe reset
      const btnResetArm = el('btn-reset-arm');
      const btnResetConfirm = el('btn-reset-confirm');
      const btnResetCancel = el('btn-reset-cancel');
      function setResetArmed(armed) {
        btnResetArm.hidden = armed;
        btnResetConfirm.hidden = !armed;
        btnResetCancel.hidden = !armed;
      }
      btnResetArm.addEventListener('click', () => setResetArmed(true));
      btnResetCancel.addEventListener('click', () => setResetArmed(false));
      btnResetConfirm.addEventListener('click', () => {
        setResetArmed(false);
        void enqueueSave(async () => {
          setFeedback('正在恢复默认...', '');
          try {
            const data = await apiPost('/api/reset', {});
            applyState(data, { forceSettingsRender: true });
            setFeedback('已恢复默认配置', 'ok');
          } catch (err) {
            setFeedback('重置失败: ' + err.message, 'err');
          }
        });
      });

      function detectThemeLuminance(rawColor) {
        const s = String(rawColor || '').trim();
        let r, g, b;
        const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
        if (hex) {
          const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
          r = parseInt(h.slice(0, 2), 16);
          g = parseInt(h.slice(2, 4), 16);
          b = parseInt(h.slice(4, 6), 16);
        } else {
          const rgb = /^rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)/i.exec(s);
          if (!rgb) return null;
          r = Number(rgb[1]); g = Number(rgb[2]); b = Number(rgb[3]);
        }
        return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      }

      function syncHostThemeAttr() {
        const bgVar = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
        const lum = detectThemeLuminance(bgVar);
        if (lum !== null) {
          document.documentElement.setAttribute('data-theme', lum < 0.45 ? 'dark' : 'light');
        }
      }

      window.addEventListener('message', ev => {
        if (ev.data?.type === 'theme-change') {
          setTimeout(syncHostThemeAttr, 0);
        }
      });
      syncHostThemeAttr();

      el('btn-refresh').addEventListener('click', () => { void refresh(); });

      renderLogFilters();
      syncTabVisibility();
      void refresh();
      setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    })();
  </script>
</body>
</html>`;
}
