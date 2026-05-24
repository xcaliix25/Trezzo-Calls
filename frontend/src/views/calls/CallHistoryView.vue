<template>
    <div class="tm-page">
      <!-- Header -->
      <header class="tm-header">
        <div class="title-wrap">
          <h1 class="title">Historie hovorů</h1>
          <p class="subtitle">
            Přehled posledních hovorů (připraveno na napojení na backend).
          </p>
        </div>
  
        <div class="header-actions">
          <router-link class="btn" to="/">Domů</router-link>
          <router-link class="btn btn-primary" to="/messenger">Messenger</router-link>
        </div>
      </header>
  
      <!-- Card -->
      <section class="tm-card">
        <!-- Toolbar -->
        <div class="toolbar">
          <div class="search">
            <input
              v-model="q"
              class="input"
              type="search"
              placeholder="Hledat podle jména, čísla, poznámky…"
              autocomplete="off"
            />
          </div>
  
          <div class="filters">
            <select v-model="direction" class="select">
              <option value="all">Vše</option>
              <option value="in">Příchozí</option>
              <option value="out">Odchozí</option>
              <option value="missed">Zmeškané</option>
            </select>
  
            <select v-model="period" class="select">
              <option value="7d">Posledních 7 dní</option>
              <option value="30d">Posledních 30 dní</option>
              <option value="90d">Posledních 90 dní</option>
              <option value="all">Celá historie</option>
            </select>
  
            <button class="btn" type="button" :disabled="loading" @click="refresh">
              {{ loading ? "Načítám…" : "Obnovit" }}
            </button>
          </div>
        </div>
  
        <!-- Alerts -->
        <div v-if="error" class="alert alert-error">
          <strong>Chyba:</strong> {{ error }}
          <button class="link" type="button" @click="refresh">Zkusit znovu</button>
        </div>
  
        <div v-if="isUnauthorized" class="alert alert-warn">
          <strong>Přístup odepřen:</strong> Nejsi přihlášený.
          <span class="muted-inline">
            (cookie-only auth – přihlas se a vrať se sem)
          </span>
          <router-link class="link" to="/auth">Přejít na přihlášení</router-link>
        </div>
  
        <!-- Loading skeleton -->
        <div v-if="loading" class="skeleton">
          <div class="s-row" v-for="i in 6" :key="i">
            <div class="s-dot"></div>
            <div class="s-lines">
              <div class="s-line w-40"></div>
              <div class="s-line w-70"></div>
            </div>
            <div class="s-line w-20"></div>
          </div>
        </div>
  
        <!-- Empty state -->
        <div v-else-if="filtered.length === 0" class="empty">
          <div class="empty-icon">☎️</div>
          <h3>Žádné záznamy</h3>
          <p class="muted">
            Zatím tu nejsou žádné hovory nebo neodpovídají filtru.
          </p>
  
          <div class="empty-actions">
            <button class="btn" type="button" @click="resetFilters">Reset filtrů</button>
            <router-link class="btn btn-primary" to="/messenger">Otevřít messenger</router-link>
          </div>
        </div>
  
        <!-- Table -->
        <div v-else class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Směr</th>
                <th>Kontakt</th>
                <th>Čas</th>
                <th>Délka</th>
                <th>Poznámka</th>
              </tr>
            </thead>
  
            <tbody>
              <tr v-for="row in filtered" :key="row.id">
                <td>
                  <span class="pill" :class="pillClass(row.direction)">
                    {{ directionLabel(row.direction) }}
                  </span>
                </td>
  
                <td>
                  <div class="contact">
                    <div class="name">{{ row.name || "Neznámý kontakt" }}</div>
                    <div class="sub muted">{{ row.number || "—" }}</div>
                  </div>
                </td>
  
                <td class="mono">{{ formatDateTime(row.at) }}</td>
                <td class="mono">{{ formatDuration(row.durationSec) }}</td>
  
                <td>
                  <span v-if="row.note" class="note">{{ row.note }}</span>
                  <span v-else class="muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
  
          <div class="footer">
            <div class="muted">
              Zobrazeno: <strong>{{ filtered.length }}</strong> / {{ rows.length }}
            </div>
            <div class="muted-inline">
              Endpoint (později): <span class="mono">GET /api/calls/history</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </template>
  
  <script setup>
  import { computed, onMounted, ref } from "vue"
  import httpClient from "@/services/httpClient" // existuje u tebe
  
  // ----------------------------------------------------
  // State
  // ----------------------------------------------------
  const loading = ref(false)
  const error = ref("")
  const isUnauthorized = ref(false)
  
  const rows = ref([]) // reálná data z backendu
  const q = ref("")
  const direction = ref("all")
  const period = ref("30d")
  
  // ----------------------------------------------------
  // Utils
  // ----------------------------------------------------
  function directionLabel(v) {
    if (v === "in") return "Příchozí"
    if (v === "out") return "Odchozí"
    if (v === "missed") return "Zmeškaný"
    return "Neznámé"
  }
  
  function pillClass(v) {
    return {
      in: v === "in",
      out: v === "out",
      missed: v === "missed",
    }
  }
  
  function formatDateTime(value) {
    if (!value) return "—"
    try {
      const d = new Date(value)
      return new Intl.DateTimeFormat("cs-CZ", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(d)
    } catch {
      return "—"
    }
  }
  
  function formatDuration(sec) {
    const s = Number(sec)
    if (!Number.isFinite(s) || s <= 0) return "—"
    const m = Math.floor(s / 60)
    const r = s % 60
    return m > 0 ? `${m}m ${String(r).padStart(2, "0")}s` : `${r}s`
  }
  
  function normalizeText(v) {
    return String(v || "").toLowerCase()
  }
  
  function withinPeriod(atIso, p) {
    if (p === "all") return true
    const now = Date.now()
    const d = new Date(atIso).getTime()
    if (!Number.isFinite(d)) return true
    const days = p === "7d" ? 7 : p === "30d" ? 30 : 90
    return now - d <= days * 24 * 60 * 60 * 1000
  }
  
  // ----------------------------------------------------
  // Computed filters
  // ----------------------------------------------------
  const filtered = computed(() => {
    const needle = normalizeText(q.value).trim()
  
    return (rows.value || [])
      .filter((r) => (direction.value === "all" ? true : r.direction === direction.value))
      .filter((r) => withinPeriod(r.at, period.value))
      .filter((r) => {
        if (!needle) return true
        const hay =
          `${normalizeText(r.name)} ${normalizeText(r.number)} ${normalizeText(r.note)}`
        return hay.includes(needle)
      })
  })
  
  // ----------------------------------------------------
  // Actions
  // ----------------------------------------------------
  function resetFilters() {
    q.value = ""
    direction.value = "all"
    period.value = "30d"
    error.value = ""
    isUnauthorized.value = false
  }
  
  async function fetchHistory() {
    loading.value = true
    error.value = ""
    isUnauthorized.value = false
  
    try {
      // ✅ cookie-only auth: httpClient už posílá credentials: "include"
      // Pokud endpoint ještě nemáš, spadne to do fallbacku (dummy data).
      const data = await httpClient.apiFetch("/api/calls/history")
  
      // očekávaný tvar: { success:true, items:[...] } nebo rovnou [...]
      const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : []
  
      rows.value = items.map((x, idx) => ({
        id: x.id || x._id || `${idx}`,
        direction: x.direction || "in", // in | out | missed
        name: x.name || x.displayName || "",
        number: x.number || x.phone || "",
        at: x.at || x.createdAt || new Date().toISOString(),
        durationSec: x.durationSec ?? x.duration ?? 0,
        note: x.note || "",
      }))
    } catch (e) {
      const status = e?.status
      if (status === 401) {
        isUnauthorized.value = true
        rows.value = []
        return
      }
  
      // Fallback: když endpoint ještě neexistuje, dáme demo řádky
      const msg = e?.message || "Nepodařilo se načíst historii."
      error.value = msg
  
      // 🧪 demo data (jen DEV/placeholder)
      rows.value = [
        {
          id: "demo-1",
          direction: "in",
          name: "Jan Novák",
          number: "+420 777 123 456",
          at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
          durationSec: 185,
          note: "Domluva na objednávce",
        },
        {
          id: "demo-2",
          direction: "missed",
          name: "",
          number: "+420 608 111 222",
          at: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
          durationSec: 0,
          note: "",
        },
        {
          id: "demo-3",
          direction: "out",
          name: "Klára",
          number: "+420 702 888 999",
          at: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString(),
          durationSec: 42,
          note: "Rychlý dotaz",
        },
      ]
    } finally {
      loading.value = false
    }
  }
  
  async function refresh() {
    await fetchHistory()
  }
  
  // ----------------------------------------------------
  // Lifecycle
  // ----------------------------------------------------
  onMounted(() => {
    fetchHistory()
  })
  </script>
  
  <style scoped>
  .tm-page {
    padding: 16px;
  }
  
  /* Header */
  .tm-header {
    max-width: 1100px;
    margin: 0 auto 14px;
    display: flex;
    gap: 12px;
    align-items: flex-end;
    justify-content: space-between;
  }
  .title-wrap { min-width: 0; }
  .title { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
  .subtitle { margin: 4px 0 0; opacity: 0.75; font-size: 13px; }
  
  .header-actions { display: flex; gap: 10px; flex-wrap: wrap; }
  
  /* Card */
  .tm-card {
    max-width: 1100px;
    margin: 0 auto;
    padding: 14px;
    border-radius: 16px;
    border: 1px solid rgba(0, 0, 0, 0.08);
    background: #fff;
  }
  
  /* Toolbar */
  .toolbar {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .search { flex: 1; min-width: 220px; }
  .filters { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  
  .input, .select {
    width: 100%;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid rgba(0, 0, 0, 0.14);
    outline: none;
  }
  .select { width: auto; }
  .input:focus, .select:focus { border-color: rgba(0,0,0,.28); }
  
  /* Buttons */
  .btn {
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid rgba(0,0,0,.14);
    background: #fff;
    cursor: pointer;
  }
  .btn:hover { background: rgba(0,0,0,.03); }
  .btn:disabled { opacity: .6; cursor: not-allowed; }
  .btn-primary {
    background: #111;
    color: #fff;
    border-color: #111;
  }
  .btn-primary:hover { filter: brightness(1.05); }
  
  /* Alerts */
  .alert {
    padding: 10px 12px;
    border-radius: 12px;
    margin-bottom: 12px;
    border: 1px solid rgba(0,0,0,.10);
  }
  .alert-error { background: rgba(255, 0, 0, 0.06); }
  .alert-warn { background: rgba(255, 170, 0, 0.10); }
  .link {
    margin-left: 10px;
    background: transparent;
    border: 0;
    padding: 0;
    text-decoration: underline;
    cursor: pointer;
    font-weight: 600;
  }
  
  /* Skeleton */
  .skeleton { display: grid; gap: 10px; }
  .s-row {
    display: grid;
    grid-template-columns: 16px 1fr 120px;
    gap: 12px;
    align-items: center;
    padding: 10px 0;
    border-bottom: 1px solid rgba(0,0,0,.06);
  }
  .s-dot { width: 10px; height: 10px; border-radius: 999px; background: rgba(0,0,0,.10); }
  .s-lines { display: grid; gap: 8px; }
  .s-line { height: 10px; border-radius: 999px; background: rgba(0,0,0,.10); }
  .w-20 { width: 20%; }
  .w-40 { width: 40%; }
  .w-70 { width: 70%; }
  
  /* Empty */
  .empty {
    padding: 24px 10px;
    text-align: center;
  }
  .empty-icon { font-size: 42px; }
  .muted { opacity: .75; }
  .muted-inline { opacity: .7; margin-left: 8px; }
  .empty-actions { display:flex; gap: 10px; justify-content:center; flex-wrap: wrap; margin-top: 12px; }
  
  /* Table */
  .table-wrap { overflow: auto; border-radius: 12px; border: 1px solid rgba(0,0,0,.08); }
  .table { width: 100%; border-collapse: collapse; min-width: 860px; }
  th, td {
    text-align: left;
    padding: 12px 12px;
    border-bottom: 1px solid rgba(0,0,0,.06);
    vertical-align: middle;
  }
  thead th { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; opacity: .75; }
  tbody tr:hover { background: rgba(0,0,0,.02); }
  
  /* Pills */
  .pill {
    display: inline-flex;
    align-items: center;
    padding: 6px 10px;
    border-radius: 999px;
    border: 1px solid rgba(0,0,0,.14);
    font-size: 12px;
    font-weight: 700;
  }
  .pill.in { background: rgba(0, 200, 0, .08); }
  .pill.out { background: rgba(0, 120, 255, .08); }
  .pill.missed { background: rgba(255, 0, 0, .08); }
  
  .contact .name { font-weight: 800; }
  .contact .sub { font-size: 12px; margin-top: 2px; }
  .note { display: inline-block; max-width: 520px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  
  .mono { font-variant-numeric: tabular-nums; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; }
  
  /* Footer */
  .footer {
    display:flex;
    gap: 10px;
    justify-content: space-between;
    align-items: center;
    padding: 10px 12px;
  }
  </style>
  