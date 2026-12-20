import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 5 * 60_000;
const FG_CACHE_TTL_MS = 400;
const FG_PROBE_TIMEOUT_MS = 1200;

export function encodeToastPayload(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

export function parseJsonLine(raw) {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // Skip non-JSON diagnostic lines.
    }
  }
  return null;
}

export class DesktopNotifier {
  constructor({
    platform = process.platform,
    spawnFn = spawn,
    probeForegroundFn = null,
    toastScriptPath = '',
    foregroundScriptPath = '',
    onAction = () => {},
    log = () => {},
    now = Date.now,
    parentPid = process.pid,
  } = {}) {
    this.platform = platform;
    this.spawnFn = spawnFn;
    this.probeForegroundFn = probeForegroundFn;
    this.toastScriptPath = toastScriptPath;
    this.foregroundScriptPath = foregroundScriptPath;
    this.onAction = onAction;
    this.log = log;
    this.now = now;
    this.parentPid = parentPid;

    this.active = null; // { child, alertId, extraCount, intentionalClose, stdout, handledAction }
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;

    this.fgCache = { value: null, updatedAt: 0 };
    this.fgInflight = null;
  }

  get supported() {
    if (this.platform !== 'win32') return false;
    if (this.toastScriptPath) return existsSync(this.toastScriptPath);
    return true;
  }

  isCircuitOpen() {
    return this.circuitOpenUntil > this.now();
  }

  recordFailure(reason = 'unknown') {
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      this.circuitOpenUntil = this.now() + CIRCUIT_COOLDOWN_MS;
      this.log(`desktop toast circuit opened (${reason}); cooling down 5m`);
    }
  }

  recordSuccess() {
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }

  async isAntigravityForeground() {
    if (this.probeForegroundFn) {
      try {
        const res = await this.probeForegroundFn();
        return typeof res === 'boolean' ? res : null;
      } catch {
        return null;
      }
    }

    if (this.platform !== 'win32' || !this.foregroundScriptPath || !existsSync(this.foregroundScriptPath)) {
      return null;
    }

    const t = this.now();
    if (t - this.fgCache.updatedAt < FG_CACHE_TTL_MS) {
      return this.fgCache.value;
    }
    if (this.fgInflight) return this.fgInflight;

    this.fgInflight = new Promise((resolve) => {
      let stdout = '';
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.fgCache = { value: val, updatedAt: this.now() };
        this.fgInflight = null;
        resolve(val);
      };

      let child;
      try {
        child = this.spawnFn(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', this.foregroundScriptPath],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
        );
      } catch {
        done(null);
        return;
      }

      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        done(null);
      }, FG_PROBE_TIMEOUT_MS);
      timer.unref?.();

      child.stdout?.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      child.once('error', () => done(null));
      child.once('close', () => {
        const parsed = parseJsonLine(stdout);
        done(typeof parsed?.antigravityForeground === 'boolean' ? parsed.antigravityForeground : null);
      });
    });

    return this.fgInflight;
  }

  buildPayload(alert, { extraCount = 0, corner = 'bottom-right', language = 'zh-CN', ttlSec = 300 } = {}) {
    return {
      id: String(alert?.id || ''),
      conversationId: String(alert?.conversationId || ''),
      conversationTitle: String(alert?.conversationTitle || 'Background Chat'),
      toolName: String(alert?.toolName || 'tool'),
      riskLevel: String(alert?.risk?.level || 'medium'),
      summary: String(alert?.risk?.summary || ''),
      detail: String(alert?.risk?.detail || '').slice(0, 300),
      warnings: Array.isArray(alert?.risk?.warnings) ? alert.risk.warnings.slice(0, 2).map(String) : [],
      startedAt: Number(alert?.startedAt) || this.now(),
      extraCount: Math.max(0, Number(extraCount) || 0),
      parentPid: this.parentPid,
      ttlSec: Math.max(15, Number(ttlSec) || 300),
      corner: ['bottom-right', 'top-right', 'bottom-left', 'top-left'].includes(corner) ? corner : 'bottom-right',
      language: language === 'en' ? 'en' : 'zh-CN',
    };
  }

  show(alert, opts = {}) {
    if (!alert || !alert.id) return false;
    if (this.platform !== 'win32') return false;
    if (this.toastScriptPath && !existsSync(this.toastScriptPath) && this.spawnFn === spawn) return false;
    if (this.isCircuitOpen()) return false;

    const extraCount = Math.max(0, Number(opts.extraCount) || 0);
    if (this.active && this.active.alertId === alert.id && this.active.extraCount === extraCount) {
      return true;
    }

    // Single-instance guarantee: cleanly close any existing toast before launching the new one.
    this.closeAll();

    const payload = this.buildPayload(alert, opts);
    const payloadB64 = encodeToastPayload(payload);

    let child;
    try {
      child = this.spawnFn(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-STA',
          '-WindowStyle',
          'Hidden',
          '-File',
          this.toastScriptPath,
        ],
        {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env,
            AGY_TOAST_PAYLOAD_B64: payloadB64,
          },
        }
      );
    } catch (err) {
      this.recordFailure(err?.message || 'spawn_error');
      return false;
    }

    const entry = {
      child,
      alertId: alert.id,
      extraCount,
      intentionalClose: false,
      stdout: '',
      handledAction: false,
    };
    this.active = entry;

    child.stdout?.on('data', (chunk) => {
      entry.stdout += chunk.toString('utf8');
    });

    child.once('error', (err) => {
      if (this.active === entry) this.active = null;
      if (!entry.intentionalClose) {
        this.recordFailure(err?.message || 'child_error');
      }
    });

    child.once('close', (code) => {
      if (this.active === entry) this.active = null;
      if (entry.intentionalClose) return;

      const parsed = parseJsonLine(entry.stdout);
      if (parsed && (parsed.action === 'jump' || parsed.action === 'dismiss')) {
        this.recordSuccess();
        if (!entry.handledAction) {
          entry.handledAction = true;
          try {
            this.onAction({
              action: parsed.action,
              id: String(parsed.id || alert.id),
              conversationId: String(parsed.conversationId || alert.conversationId || ''),
            });
          } catch {
            // Isolate action callback failures.
          }
        }
        return;
      }

      if (code === 0) {
        this.recordSuccess();
      } else {
        this.recordFailure(`exit_${code}`);
      }
    });

    return true;
  }

  closeAll() {
    const entry = this.active;
    if (!entry) return;
    this.active = null;
    entry.intentionalClose = true;
    try {
      entry.child?.kill?.();
    } catch {
      // Child may have already exited.
    }
  }

  getHealth() {
    return {
      supported: this.platform === 'win32' && (!this.toastScriptPath || existsSync(this.toastScriptPath)),
      active: Boolean(this.active),
      activeAlertId: this.active?.alertId || '',
      circuitOpen: this.isCircuitOpen(),
      consecutiveFailures: this.consecutiveFailures,
    };
  }
}
