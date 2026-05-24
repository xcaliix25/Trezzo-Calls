// backend/routes/callRoutes.js

/**
 * ---------------------------------------------------------
 *  Trezzo – CALLS ROUTES (audio/video hovory)
 *  ULTRA FULL ESM VERZE
 *
 *  File-based storage: DATA_DIR/calls.json
 *
 *  ENDPOINTY:
 *
 *  GET    /api/calls/active
 *          – seznam aktivních hovorů (RINGING/ACCEPTED) pro přihlášeného uživatele
 *
 *  GET    /api/calls/history
 *          – historie hovorů pro přihlášeného uživatele
 *            Query:
 *              ?limit=20&offset=0
 *              ?direction=incoming|outgoing|all
 *              ?type=audio|video|all
 *              ?withListingId=lst_xxx   // volitelný filtr podle inzerátu
 *
 *  GET    /api/calls/:callId
 *          – detail jednoho hovoru, pouze pokud je user caller/callee
 *
 *  POST   /api/calls/start
 *          – založení nového hovoru
 *            Body: {
 *              toEmail: "kupujici@trezzo.cz",
 *              type: "audio" | "video",
 *              threadId?: "th_..."         // volitelné – ID messenger vlákna
 *              context?: {
 *                listingId?: "lst_...",
 *                note?: "text",
 *                ...libovolné další klíče
 *              }
 *            }
 *
 *  POST   /api/calls/:callId/accept
 *          – příjem hovoru (callee)
 *
 *  POST   /api/calls/:callId/reject
 *          – odmítnutí hovoru (callee)
 *            Body: { reason?: "busy" | "no-answer" | "manual" }
 *
 *  POST   /api/calls/:callId/end
 *          – ukončení hovoru (caller nebo callee)
 *            Body: { reason?: "ended" | "network" | "other" }
 *
 *  POST   /api/calls/:callId/mark-missed
 *          – označení hovoru jako zmeškaný (typicky server-side / cron / timeout)
 *            Body: { reason?: "no-answer" | "timeout" | "other" }
 *
 *  POST   /api/calls/:callId/cancel
 *          – zrušení odchozího hovoru volajícím, dokud je ve stavu RINGING
 *            Body: { reason?: "cancelled" | "other" }
 *
 *  Datový formát – DATA_DIR/calls.json:
 *
 *  [
 *    {
 *      id: "call_...",
 *      type: "audio" | "video",
 *      status: "RINGING" | "ACCEPTED" | "REJECTED" | "ENDED" | "MISSED" | "CANCELLED",
 *      caller: "a@x.cz",
 *      callee: "b@y.cz",
 *      threadId: "th_..." | null,
 *      context: {
 *        listingId: "lst_..." | null,
 *        note: "..." | null,
 *        ...další volitelné klíče
 *      },
 *      createdAt: ISOString,
 *      startedAt: ISOString | null,
 *      endedAt: ISOString | null,
 *      durationSeconds: number | null,
 *      rejectReason: string | null,
 *      endReason: string | null,
 *      meta: {
 *        lastUpdateAt: ISOString,
 *        startedBy: "caller" | "callee" | null
 *      }
 *    }
 *  ]
 * ---------------------------------------------------------
 */

import path from "path";
import fs from "fs/promises";
import express from "express";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { getDataDir } from "../utils/paths.js";
import { getIO } from "../socket/socketServer.js";

const router = express.Router();

// ---------------------------------------------------------
// ESM __dirname
// ---------------------------------------------------------
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

//
// KONSTANTY (typy, statusy, důvody)
// ---------------------------------------------------------

const CALL_TYPES = ["audio", "video"];

export const CALL_STATUS = {
  RINGING: "RINGING",
  ACCEPTED: "ACCEPTED",
  REJECTED: "REJECTED",
  ENDED: "ENDED",
  MISSED: "MISSED",
  CANCELLED: "CANCELLED",
};

const HISTORY_STATUSES = [
  CALL_STATUS.REJECTED,
  CALL_STATUS.ENDED,
  CALL_STATUS.MISSED,
  CALL_STATUS.CANCELLED,
];

const REJECT_REASONS = ["busy", "no-answer", "manual"];
const END_REASONS = ["ended", "network", "other"];
const MISSED_REASONS = ["no-answer", "timeout", "other"];
const CANCEL_REASONS = ["cancelled", "other"];

//
// KONFIGURACE FILE-BASED STORAGE
// ---------------------------------------------------------
// Soubory sdílíme s hlavním serverem (SSoT DATA_DIR)
const DATA_DIR = getDataDir();
const CALLS_FILE = path.join(DATA_DIR, "calls.json");

//
// HELPERY
// ---------------------------------------------------------
function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

async function ensureCallsFile() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(CALLS_FILE);
  } catch (err) {
    if (err.code === "ENOENT") {
      await fs.writeFile(CALLS_FILE, JSON.stringify([], null, 2), "utf-8");
      console.log(`📄 Vytvořen soubor pro hovory: ${CALLS_FILE}`);
    } else {
      throw err;
    }
  }
}

async function readJsonSafe(filePath, defaultValue = []) {
  try {
    const content = await fs.readFile(filePath, "utf-8");
    if (!content.trim()) return defaultValue;
    return JSON.parse(content);
  } catch (err) {
    if (err.code === "ENOENT") return defaultValue;
    console.error(`❌ Chyba čtení souboru ${filePath}:`, err);
    throw err;
  }
}

async function writeJsonSafe(filePath, data) {
  const json = JSON.stringify(data, null, 2);
  await fs.writeFile(filePath, json, "utf-8");
}

function generateId(prefix) {
  const rand = crypto.randomUUID
    ? crypto.randomUUID()
    : crypto.randomBytes(8).toString("hex");
  return `${prefix}_${Date.now()}_${rand.slice(0, 8)}`;
}

function safeParseInt(value, defaultValue) {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? defaultValue : n;
}

/**
 * Limity hovorů podle typu účtu
 * - můžeš později zpřísnit FREE apod.
 */

// TM_CALLS_READ_SAFE_V2
async function readCallsSafe() {
  await ensureCallsFile();
  const calls = await readJsonSafe(CALLS_FILE, []);
  const nowMs = Date.now();
  const nowIso = new Date().toISOString();
  let changed = false;

  const normalized = Array.isArray(calls)
    ? calls.map((c) => {
        if (!c) return c;
        if (String(c.status || "") !== CALL_STATUS.RINGING) return c;

        const ageMs = nowMs - getCallActivityTs(c);
        if (ageMs < STALE_RINGING_MS) return c;

        changed = true;
        return {
          ...c,
          status: CALL_STATUS.CANCELLED,
          endedAt: c?.endedAt || nowIso,
          durationSeconds: null,
          endReason: c?.endReason || "stale_ringing_timeout",
          meta: {
            ...(c?.meta || {}),
            autoClosed: true,
            autoClosedReason: "stale_ringing_timeout",
            lastUpdateAt: nowIso,
          },
        };
      })
    : [];

  if (changed) {
    await writeJsonSafe(CALLS_FILE, normalized);
  }

  return normalized;
}


function getMaxActiveOutgoingCalls(accountType) {
  switch (accountType) {
    case "PLUS":
      return 3;
    case "BIZ":
      return 10;
    case "ADMIN":
      return 999;
    case "FREE":
    default:
      return 1;
  }
}

/**
 * Vrátí, zda je stav hovoru "aktivní" (z pohledu UI)
 */
function isActiveStatus(status) {
  return status === CALL_STATUS.RINGING || status === CALL_STATUS.ACCEPTED;
}

// TM_CALL_STALE_RINGING_GUARD_V1
const STALE_RINGING_MS = 45 * 1000;

function getCallActivityTs(call) {
  const ts =
    call?.meta?.lastUpdateAt ||
    call?.startedAt ||
    call?.createdAt ||
    call?.endedAt ||
    null;
  const n = ts ? new Date(ts).getTime() : NaN;
  return Number.isFinite(n) ? n : 0;
}

function isBlockingActiveCall(call) {
  if (!call || !isActiveStatus(call.status)) return false;

  if (call.status === CALL_STATUS.ACCEPTED) return true;

  if (call.status === CALL_STATUS.RINGING) {
    const ageMs = Date.now() - getCallActivityTs(call);
    return ageMs >= 0 && ageMs < STALE_RINGING_MS;
  }

  return false;
}

/**
 * Bezpečné získání emailu přihlášeného usera
 */
function getCurrentUserEmail(req) {
  if (!req.user || !req.user.email) return null;
  return normalizeEmail(req.user.email);
}

function emitCallEventToUsers(eventName, call, extra = {}) {
  try {
    const io = getIO();
    if (!io || !call || !eventName) return false;

    const nsp = io.of("/calls");
    if (!nsp) return false;

    const caller = normalizeEmail(call.caller || "");
    const callee = normalizeEmail(call.callee || "");
    const payload = {
      ok: true,
      event: eventName,
      call,
      ...extra,
    };

    if (caller) nsp.to(caller).emit(eventName, payload);
    if (callee) nsp.to(callee).emit(eventName, payload);

    return true;
  } catch (_e) {
    return false;
  }
}

/**
 * Sanitizace důvodu (reason) do whitelistu
 */
function sanitizeReason(reason, allowed, fallback) {
  if (!reason || typeof reason !== "string") {
    return fallback;
  }
  const r = reason.trim().toLowerCase();
  return allowed.includes(r) ? r : fallback;
}

/**
 * Najde hovor podle id a ověří, že uživatel je účastník (caller/callee)
 */
async function findCallByIdForUser(callId, currentEmail) {
  const calls = await readCallsSafe();

  const index = calls.findIndex((c) => c.id === callId);
  if (index === -1) {
    return { calls, index: -1, call: null };
  }

  const call = calls[index];
  const caller = normalizeEmail(call.caller);
  const callee = normalizeEmail(call.callee);

  if (caller !== currentEmail && callee !== currentEmail) {
    return { calls, index: -1, call: null };
  }

  return { calls, index, call };
}

/**
 * Pomocná funkce pro výpočet durationSeconds
 */
function computeDurationSeconds(startedAt, endedAt) {
  if (!startedAt || !endedAt) return null;
  const start = new Date(startedAt).getTime();
  const end = new Date(endedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - start) / 1000));
}

//
// GET /api/calls/active
// ---------------------------------------------------------
// Aktivní hovory pro přihlášeného uživatele
// ---------------------------------------------------------
router.get("/active", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const calls = await readCallsSafe();

    const nowActive = calls.filter(
      (c) =>
        isActiveStatus(c.status) &&
        (normalizeEmail(c.caller) === current ||
          normalizeEmail(c.callee) === current),
    );

    res.json({
      activeCalls: nowActive,
      total: nowActive.length,
    });
  } catch (err) {
    next(err);
  }
});

//
// GET /api/calls/history
// ---------------------------------------------------------
// Historie hovorů pro přihlášeného usera
// Query:
//   ?limit=20&offset=0
//   ?direction=incoming|outgoing|all
//   ?type=audio|video|all
//   ?withListingId=lst_.... (volitelný filtr)
// ---------------------------------------------------------
router.get("/history", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const calls = await readCallsSafe();

    const limit = Math.min(safeParseInt(req.query.limit, 20), 100);
    const offset = safeParseInt(req.query.offset, 0);

    const direction = (req.query.direction || "all").toLowerCase();
    const typeFilter = (req.query.type || "all").toLowerCase();
    const withListingId = (req.query.withListingId || "").trim() || null;

    let myCalls = calls.filter((c) => {
      const caller = normalizeEmail(c.caller);
      const callee = normalizeEmail(c.callee);
      const involved = caller === current || callee === current;

      if (!involved) return false;
      if (!HISTORY_STATUSES.includes(c.status)) return false;

      // direction filter
      if (direction === "incoming" && callee !== current) return false;
      if (direction === "outgoing" && caller !== current) return false;

      // type filter
      if (typeFilter !== "all" && c.type !== typeFilter) return false;

      // filtr dle listingId
      if (withListingId) {
        const ctx = c.context || {};
        if ((ctx.listingId || null) !== withListingId) return false;
      }

      return true;
    });

    // seřadit dle createdAt desc
    myCalls.sort((a, b) => {
      const da = new Date(a.createdAt || 0);
      const db = new Date(b.createdAt || 0);
      return db - da;
    });

    const paged = myCalls.slice(offset, offset + limit);

    res.json({
      calls: paged,
      total: myCalls.length,
      limit,
      offset,
    });
  } catch (err) {
    next(err);
  }
});

//
// GET /api/calls/:callId
// ---------------------------------------------------------
// Detail jednoho hovoru – vidí ho pouze účastník
// ---------------------------------------------------------
router.get("/:callId", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const { callId } = req.params;
    const calls = await readCallsSafe();

    const call = calls.find((c) => c.id === callId);
    if (!call) {
      return res.status(404).json({ message: "Hovor nenalezen." });
    }

    const caller = normalizeEmail(call.caller);
    const callee = normalizeEmail(call.callee);

    if (caller !== current && callee !== current) {
      return res
        .status(403)
        .json({ message: "K tomuto hovoru nemáš přístup." });
    }

    res.json({ call });
  } catch (err) {
    next(err);
  }
});

//
// POST /api/calls/start
// ---------------------------------------------------------
// Založení nového hovoru
// Body:
//   { toEmail, type: "audio"|"video", threadId?, context? }
// ---------------------------------------------------------
router.post("/start", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    const accountType = req.user?.accountType || "FREE";

    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    let { toEmail, type, threadId, context } = req.body || {};

    toEmail = normalizeEmail(toEmail || "");
    type = (type || "audio").toLowerCase();

    if (!toEmail) {
      return res
        .status(400)
        .json({ message: "Chybí e-mail příjemce (toEmail)." });
    }

    if (toEmail === current) {
      return res
        .status(400)
        .json({ message: "Nemůžeš volat sám sobě. Zkus raději chat 😉." });
    }

    if (!CALL_TYPES.includes(type)) {
      return res.status(400).json({
        message: 'Neplatný typ hovoru. Povolené hodnoty: "audio" nebo "video".',
      });
    }

    // Context může být libovolný objekt (listingId, poznámka,...)
    context = context && typeof context === "object" ? context : {};
    context.listingId = context.listingId || null;
    context.note = context.note || null;

    const calls = await readCallsSafe();

    // Kontrola limitu aktivních odchozích hovorů pro daný typ účtu
    const maxActive = getMaxActiveOutgoingCalls(accountType);
    const activeOutgoing = calls.filter(
      (c) => isActiveStatus(c.status) && normalizeEmail(c.caller) === current,
    );

    if (activeOutgoing.length >= maxActive) {
      return res.status(403).json({
        message: `Dosáhl jsi limitu aktivních hovorů pro typ účtu ${accountType}.`,
        maxActiveOutgoingCalls: maxActive,
      });
    }

    // Kontrola, že už neexistuje aktivní hovor mezi stejnými účastníky
    const existingActiveBetween = calls.find((c) => {
        if (!isBlockingActiveCall(c)) return false;
      const caller = normalizeEmail(c.caller);
      const callee = normalizeEmail(c.callee);
      const samePair =
        (caller === current && callee === toEmail) ||
        (caller === toEmail && callee === current);
      return samePair;
    });

    if (existingActiveBetween) {
      return res.status(409).json({
        message: "Už existuje aktivní hovor mezi těmito účastníky.",
        callId: existingActiveBetween.id,
        status: existingActiveBetween.status,
      });
    }

    const nowIso = new Date().toISOString();

    const newCall = {
      id: generateId("call"),
      type,
      status: CALL_STATUS.RINGING, // RINGING → ACCEPTED/REJECTED/MISSED/CANCELLED
      caller: current,
      callee: toEmail,
      threadId: threadId || null, // propojení s messenger vlákem
      context,
      createdAt: nowIso,
      startedAt: null,
      endedAt: null,
      durationSeconds: null,
      rejectReason: null,
      endReason: null,
      meta: {
        lastUpdateAt: nowIso,
        startedBy: "caller",
      },
    };

    calls.push(newCall);
    await writeJsonSafe(CALLS_FILE, calls);

    emitCallEventToUsers("call:incoming", newCall, {
      by: current,
      target: toEmail,
    });
    res.status(201).json({
      message: "Hovor zahájen – voláme druhé straně.",
      call: newCall,
    });
  } catch (err) {
    next(err);
  }
});

//
// POST /api/calls/:callId/accept
// ---------------------------------------------------------
// Příjem hovoru – může provést pouze callee
// ---------------------------------------------------------
router.post("/:callId/accept", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const { callId } = req.params;
    const { calls, index, call } = await findCallByIdForUser(callId, current);

    if (!call) {
      return res.status(index === -1 ? 404 : 403).json({
        message:
          index === -1 ? "Hovor nenalezen." : "K tomuto hovoru nemáš přístup.",
      });
    }

    const callee = normalizeEmail(call.callee);
    if (callee !== current) {
      return res.status(403).json({
        message: "Hovor může přijmout pouze příjemce (callee).",
      });
    }

    if (call.status !== CALL_STATUS.RINGING) {
      return res.status(400).json({
        message: `Hovor nelze přijmout ve stavu: ${call.status}.`,
      });
    }

    const nowIso = new Date().toISOString();
    call.status = CALL_STATUS.ACCEPTED;
    call.startedAt = nowIso;
    call.meta = call.meta || {};
    call.meta.lastUpdateAt = nowIso;

    calls[index] = call;
    await writeJsonSafe(CALLS_FILE, calls);

    emitCallEventToUsers("call:accepted", call, {
      by: current,
    });
    res.json({
      message: "Hovor přijat.",
      call,
    });
  } catch (err) {
    next(err);
  }
});

//
// POST /api/calls/:callId/reject
// ---------------------------------------------------------
// Odmítnutí hovoru – může provést pouze callee
// Body: { reason?: "busy" | "no-answer" | "manual" }
// ---------------------------------------------------------
router.post("/:callId/reject", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const { callId } = req.params;
    const { reason } = req.body || {};

    const { calls, index, call } = await findCallByIdForUser(callId, current);

    if (!call) {
      return res.status(index === -1 ? 404 : 403).json({
        message:
          index === -1 ? "Hovor nenalezen." : "K tomuto hovoru nemáš přístup.",
      });
    }

    const callee = normalizeEmail(call.callee);
    if (callee !== current) {
      return res.status(403).json({
        message: "Hovor může odmítnout pouze příjemce (callee).",
      });
    }

    if (call.status !== CALL_STATUS.RINGING) {
      return res.status(400).json({
        message: `Hovor nelze odmítnout ve stavu: ${call.status}.`,
      });
    }

    const nowIso = new Date().toISOString();
    call.status = CALL_STATUS.REJECTED;
    call.startedAt = call.startedAt || null;
    call.endedAt = nowIso;
    call.durationSeconds = null;
    call.rejectReason = sanitizeReason(reason, REJECT_REASONS, "manual");
    call.meta = call.meta || {};
    call.meta.lastUpdateAt = nowIso;

    calls[index] = call;
    await writeJsonSafe(CALLS_FILE, calls);

    emitCallEventToUsers("call:rejected", call, {
      by: current,
    });
    res.json({
      message: "Hovor odmítnut.",
      call,
    });
  } catch (err) {
    next(err);
  }
});

//
// POST /api/calls/:callId/end
// ---------------------------------------------------------
// Ukončení hovoru – může provést caller i callee
// Body: { reason?: "ended" | "network" | "other" }
// ---------------------------------------------------------
router.post("/:callId/end", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const { callId } = req.params;
    const { reason } = req.body || {};

    const { calls, index, call } = await findCallByIdForUser(callId, current);

    if (!call) {
      return res.status(index === -1 ? 404 : 403).json({
        message:
          index === -1 ? "Hovor nenalezen." : "K tomuto hovoru nemáš přístup.",
      });
    }

    if (!isActiveStatus(call.status)) {
      return res.status(400).json({
        message: `Hovor nelze ukončit ve stavu: ${call.status}.`,
      });
    }

    const nowIso = new Date().toISOString();

    call.status = CALL_STATUS.ENDED;
    call.endedAt = nowIso;
    call.durationSeconds = computeDurationSeconds(call.startedAt, nowIso);
    call.endReason = sanitizeReason(reason, END_REASONS, "ended");
    call.meta = call.meta || {};
    call.meta.lastUpdateAt = nowIso;

    calls[index] = call;
    await writeJsonSafe(CALLS_FILE, calls);

    emitCallEventToUsers("call:ended", call, {
      by: current,
    });
    res.json({
      message: "Hovor ukončen.",
      call,
    });
  } catch (err) {
    next(err);
  }
});

//
// POST /api/calls/:callId/mark-missed
// ---------------------------------------------------------
// Označení hovoru jako zmeškaný – typicky server-side / cron / timeout
// Body: { reason?: "no-answer" | "timeout" | "other" }
// Může volat caller i callee (nebo interní systém).
// ---------------------------------------------------------
router.post("/:callId/mark-missed", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const { callId } = req.params;
    const { reason } = req.body || {};

    const { calls, index, call } = await findCallByIdForUser(callId, current);

    if (!call) {
      return res.status(index === -1 ? 404 : 403).json({
        message:
          index === -1 ? "Hovor nenalezen." : "K tomuto hovoru nemáš přístup.",
      });
    }

    if (call.status !== CALL_STATUS.RINGING) {
      return res.status(400).json({
        message: `Hovor lze jako zmeškaný označit pouze ze stavu RINGING. Aktuální: ${call.status}.`,
      });
    }

    const nowIso = new Date().toISOString();

    call.status = CALL_STATUS.MISSED;
    call.endedAt = nowIso;
    call.durationSeconds = null;
    call.endReason = sanitizeReason(reason, MISSED_REASONS, "no-answer");
    call.meta = call.meta || {};
    call.meta.lastUpdateAt = nowIso;

    calls[index] = call;
    await writeJsonSafe(CALLS_FILE, calls);

    emitCallEventToUsers("call:missed", call, {
      by: current,
    });
    res.json({
      message: "Hovor označen jako zmeškaný.",
      call,
    });
  } catch (err) {
    next(err);
  }
});

//
// POST /api/calls/:callId/cancel
// ---------------------------------------------------------
// Zrušení odchozího hovoru volajícím, dokud je ve stavu RINGING.
// Body: { reason?: "cancelled" | "other" }
// ---------------------------------------------------------
router.post("/:callId/cancel", async (req, res, next) => {
  try {
    const current = getCurrentUserEmail(req);
    if (!current) {
      return res.status(401).json({ message: "Neautorizovaný přístup." });
    }

    const { callId } = req.params;
    const { reason } = req.body || {};

    const { calls, index, call } = await findCallByIdForUser(callId, current);

    if (!call) {
      return res.status(index === -1 ? 404 : 403).json({
        message:
          index === -1 ? "Hovor nenalezen." : "K tomuto hovoru nemáš přístup.",
      });
    }

    const caller = normalizeEmail(call.caller);
    if (caller !== current) {
      return res.status(403).json({
        message: "Hovor může zrušit pouze volající (caller).",
      });
    }

    if (call.status !== CALL_STATUS.RINGING) {
      return res.status(400).json({
        message: `Hovor lze zrušit pouze ve stavu RINGING. Aktuální: ${call.status}.`,
      });
    }

    const nowIso = new Date().toISOString();

    call.status = CALL_STATUS.CANCELLED;
    call.endedAt = nowIso;
    call.durationSeconds = null;
    call.endReason = sanitizeReason(reason, CANCEL_REASONS, "cancelled");
    call.meta = call.meta || {};
    call.meta.lastUpdateAt = nowIso;

    calls[index] = call;
    await writeJsonSafe(CALLS_FILE, calls);

    emitCallEventToUsers("call:cancelled", call, {
      by: current,
    });
    res.json({
      message: "Hovor byl zrušen volajícím.",
      call,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------
// ESM default export – aby fungoval import callRoutes from ...
// ---------------------------------------------------------
export default router;
