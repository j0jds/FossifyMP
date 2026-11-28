/* ==========================================================================
   MineFM — lê um export do lastfmstats (JSON) e mostra estatísticas de escuta
   ========================================================================== */
(() => {
  "use strict";

  /* ---------------------------------------------------------------------
       Utilidades
       --------------------------------------------------------------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  /** Cria elementos de forma segura (textos nunca viram HTML). */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") {
        for (const [sk, sv] of Object.entries(v)) {
          if (sk.startsWith("--")) el.style.setProperty(sk, sv);
          else el.style[sk] = sv;
        }
      } else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  const ICONS = {
    play: '<path d="M8 5v14l11-7z"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
    note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    calendar:
      '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    flame:
      '<path d="M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    repeat:
      '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/>',
    spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
    pie: '<path d="M21 12A9 9 0 1112 3v9z"/><path d="M15 3.5A9 9 0 0120.5 9H15z"/>',
    trophy:
      '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM17 5h3v2a3 3 0 01-3 3M7 5H4v2a3 3 0 003 3"/>',
  };
  const icon = (name) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", name === "play" ? "currentColor" : "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.innerHTML = ICONS[name] || ""; // strings estáticas acima
    return s;
  };

  const nf = new Intl.NumberFormat("pt-BR");
  const fmtInt = (n) => nf.format(Math.round(n));
  const fmtDec = (n) =>
    new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(n);
  const fmtDate = new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const fmtDateShort = new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "short",
  });
  const fmtDayLong = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const fmtTime = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const fmtMonthLong = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  });
  const cleanDate = (d) => fmtDate.format(d).replace(/\./g, "");
  const cleanShort = (d) => fmtDateShort.format(d).replace(/\./g, "");

  const MONTHS = [
    "jan",
    "fev",
    "mar",
    "abr",
    "mai",
    "jun",
    "jul",
    "ago",
    "set",
    "out",
    "nov",
    "dez",
  ];
  const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]; // segunda = 0

  const startOfDay = (d) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const endOfDay = (d) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  const addDays = (d, n) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const dayOrd = (d) =>
    Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  function hashStr(str) {
    let hsh = 2166136261;
    for (let i = 0; i < str.length; i++) {
      hsh ^= str.charCodeAt(i);
      hsh = Math.imul(hsh, 16777619);
    }
    return hsh >>> 0;
  }
  function gradientFor(name) {
    const hue = hashStr(name) % 360;
    const hue2 = (hue + 38 + (hashStr(name + "x") % 40)) % 360;
    return `linear-gradient(135deg, hsl(${hue} 58% 46%), hsl(${hue2} 62% 26%))`;
  }
  const initial = (name) => ([...(name || "?").trim()][0] || "?").toUpperCase();

  function avatar(name, size = 44) {
    return h(
      "div",
      {
        class: "avatar",
        style: { "--s": size + "px", background: gradientFor(name) },
        "aria-hidden": "true",
      },
      initial(name)
    );
  }
  function cover(name, size = 44, fill = false) {
    const el = h("div", {
      class: "cover cover--note" + (fill ? " cover--fill" : ""),
      style: { "--s": size + "px", background: gradientFor(name) },
      "aria-hidden": "true",
    });
    const ic = icon("note");
    ic.setAttribute("stroke-width", "1.8");
    el.append(ic);
    return el;
  }

  /* ---------------------------------------------------------------------
       Estado
       --------------------------------------------------------------------- */
  const state = {
    user: "",
    all: [],
    minT: 0,
    maxT: 0,
    ranges: [],
    rangeId: "all",
    list: [],
    range: null,
    rk: null, // rankings do período
    allRk: null, // rankings gerais (lazy)
    firstSeen: null, // artista -> primeiro scrobble
    tab: "overview",
    q: { artists: "", tracks: "", albums: "", history: "" },
    page: { artists: 48, tracks: 50, albums: 48, history: 120 },
    monthAxis: [],
  };

  const TABS = ["overview", "artists", "tracks", "albums", "history"];

  /* ---------------------------------------------------------------------
       Carregamento
       --------------------------------------------------------------------- */
  function prepare(raw) {
    const rows = Array.isArray(raw) ? raw : raw && raw.scrobbles;
    if (!Array.isArray(rows) || !rows.length)
      throw new Error("O arquivo não contém a lista de scrobbles.");
    const out = [];
    for (const r of rows) {
      const t = Number(r.date);
      if (!Number.isFinite(t) || !r.track) continue;
      const d = new Date(t);
      const artist = String(r.artist || "Artista desconhecido").trim();
      const album = String(r.album || "").trim();
      out.push({
        t,
        d,
        artist,
        track: String(r.track).trim(),
        album,
        day: dayKey(d),
        ord: dayOrd(d),
        hour: d.getHours(),
        dow: (d.getDay() + 6) % 7,
        month: monthKey(d),
        tk: artist + "\u0001" + String(r.track).trim(),
        bk: album ? artist + "\u0001" + album : null,
      });
    }
    if (!out.length) throw new Error("Nenhum scrobble válido encontrado.");
    out.sort((a, b) => b.t - a.t);
    return { user: (raw && raw.username) || "ouvinte", scrobbles: out };
  }

  function init(data) {
    state.user = data.user;
    state.all = data.scrobbles;
    state.maxT = state.all[0].t;
    state.minT = state.all[state.all.length - 1].t;
    state.allRk = null;

    state.firstSeen = new Map();
    for (let i = state.all.length - 1; i >= 0; i--) {
      const s = state.all[i];
      if (!state.firstSeen.has(s.artist)) state.firstSeen.set(s.artist, s.t);
    }

    // eixo de meses (todo o período)
    const a = new Date(state.minT),
      b = new Date(state.maxT);
    state.monthAxis = [];
    for (
      let y = a.getFullYear(), m = a.getMonth();
      y < b.getFullYear() || (y === b.getFullYear() && m <= b.getMonth());

    ) {
      state.monthAxis.push({ key: `${y}-${pad(m + 1)}`, y, m });
      if (++m > 11) {
        m = 0;
        y++;
      }
    }

    buildRanges();
    state.rangeId = "all";
    state.q = { artists: "", tracks: "", albums: "", history: "" };
    applyRange();

    $("#landing").hidden = true;
    $("#app").hidden = false;
    document.title = `${state.user} · MineFM`;
    renderHero();
    renderRangebar();
    const tab = TABS.includes(location.hash.slice(1))
      ? location.hash.slice(1)
      : "overview";
    setTab(tab, false);
  }

  function buildRanges() {
    const minD = startOfDay(new Date(state.minT)),
      maxD = startOfDay(new Date(state.maxT));
    const end = endOfDay(maxD);
    const span = dayOrd(maxD) - dayOrd(minD) + 1;
    const rs = [
      { id: "all", label: "Tudo", from: minD.getTime(), to: end.getTime() },
    ];
    for (const n of [7, 30, 90]) {
      if (span > n)
        rs.push({
          id: String(n),
          label: `${n} dias`,
          from: addDays(maxD, -(n - 1)).getTime(),
          to: end.getTime(),
        });
    }
    const years = [];
    for (let y = maxD.getFullYear(); y >= minD.getFullYear(); y--)
      years.push(y);
    if (years.length > 1) {
      for (const y of years) {
        const from = Math.max(new Date(y, 0, 1).getTime(), minD.getTime());
        const to = Math.min(
          new Date(y, 11, 31, 23, 59, 59, 999).getTime(),
          end.getTime()
        );
        rs.push({ id: "y" + y, label: String(y), from, to });
      }
    }
    state.ranges = rs;
  }

  function applyRange() {
    const r =
      state.ranges.find((x) => x.id === state.rangeId) || state.ranges[0];
    state.range = r;
    state.list = state.all.filter((s) => s.t >= r.from && s.t <= r.to);
    state.rk = rankings(state.list);
    state.page = { artists: 48, tracks: 50, albums: 48, history: 120 };
  }

  async function loadFromServer() {
    try {
      const res = await fetch("/api/scrobbles", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      init(prepare(await res.json()));
    } catch (err) {
      showLanding(
        "Nenhum scrobble ainda",
        "Toque músicas no player: cada faixa ouvida por 50% (ou 4 min) entra aqui automaticamente. Você também pode importar um JSON do lastfmstats.",
        true
      );
    }
  }

  function showLanding(title, text, pick) {
    $("#landing").hidden = false;
    $("#landing").classList.remove("is-loading");
    $("#landingTitle").textContent = title;
    $("#landingText").textContent = text;
    $("#landingPick").hidden = !pick;
  }

  /* ---------------------------------------------------------------------
       Agregações
       --------------------------------------------------------------------- */
  function rankings(list) {
    const A = new Map(),
      T = new Map(),
      B = new Map();
    for (const s of list) {
      let a = A.get(s.artist);
      if (!a)
        A.set(
          s.artist,
          (a = {
            key: s.artist,
            name: s.artist,
            count: 0,
            last: 0,
            tracks: new Set(),
            albums: new Set(),
          })
        );
      a.count++;
      a.last = Math.max(a.last, s.t);
      a.tracks.add(s.tk);
      if (s.bk) a.albums.add(s.bk);

      let t = T.get(s.tk);
      if (!t)
        T.set(
          s.tk,
          (t = {
            key: s.tk,
            name: s.track,
            artist: s.artist,
            album: s.album,
            count: 0,
            last: 0,
          })
        );
      t.count++;
      t.last = Math.max(t.last, s.t);

      if (s.bk) {
        let b = B.get(s.bk);
        if (!b)
          B.set(
            s.bk,
            (b = {
              key: s.bk,
              name: s.album,
              artist: s.artist,
              count: 0,
              last: 0,
              tracks: new Set(),
            })
          );
        b.count++;
        b.last = Math.max(b.last, s.t);
        b.tracks.add(s.tk);
      }
    }
    const sort = (m) =>
      [...m.values()].sort((x, y) => y.count - x.count || y.last - x.last);
    return { artists: sort(A), tracks: sort(T), albums: sort(B) };
  }

  function getAllRk() {
    return state.allRk || (state.allRk = rankings(state.all));
  }

  function countBy(list, fn) {
    const m = new Map();
    for (const s of list) {
      const k = fn(s);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }

  function streaks(list) {
    const ords = [...new Set(list.map((s) => s.ord))].sort((a, b) => a - b);
    let best = 0,
      run = 0,
      bestEnd = 0,
      prev = null;
    for (const o of ords) {
      run = prev !== null && o === prev + 1 ? run + 1 : 1;
      if (run > best) {
        best = run;
        bestEnd = o;
      }
      prev = o;
    }
    return { best, bestEnd, days: ords.length };
  }

  const ordToDate = (o) => {
    const d = new Date(o * 864e5);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  };

  /* ---------------------------------------------------------------------
       Hero + filtros de período
       --------------------------------------------------------------------- */
  function renderHero() {
    const last = state.all[0];
    const hero = $("#hero");
    hero.replaceChildren(
      h(
        "div",
        null,
        h("div", { class: "hero__eyebrow" }, "Estatísticas de escuta"),
        h(
          "h1",
          { class: "hero__title" },
          "A trilha sonora de ",
          h("em", null, state.user)
        ),
        h(
          "p",
          { class: "hero__sub" },
          `${fmtInt(state.all.length)} scrobbles de ${fmtInt(
            getAllRk().artists.length
          )} artistas, entre ${cleanDate(new Date(state.minT))} e ${cleanDate(
            new Date(state.maxT)
          )}.`
        )
      ),
      h(
        "div",
        {
          class: "nowplaying",
          role: "button",
          tabindex: "0",
          onclick: () => openDetail("track", last.tk),
          onkeydown: (e) => {
            if (e.key === "Enter") openDetail("track", last.tk);
          },
        },
        avatar(last.artist, 48),
        h(
          "div",
          { class: "nowplaying__txt" },
          h(
            "div",
            { class: "eq", "aria-hidden": "true" },
            h("i"),
            h("i"),
            h("i"),
            h("i")
          ),
          h(
            "div",
            { class: "nowplaying__label" },
            `Última faixa · ${cleanShort(last.d)} ${fmtTime.format(last.d)}`
          ),
          h("div", { class: "nowplaying__track" }, last.track),
          h("div", { class: "nowplaying__artist" }, last.artist)
        )
      )
    );
  }

  function renderRangebar() {
    const bar = $("#rangebar");
    bar.replaceChildren(
      ...state.ranges.map((r) =>
        h(
          "button",
          {
            class: "chip" + (r.id === state.rangeId ? " is-active" : ""),
            "aria-pressed": r.id === state.rangeId,
            onclick: () => {
              state.rangeId = r.id;
              applyRange();
              renderAll();
            },
          },
          r.label
        )
      ),
      h(
        "span",
        { class: "rangebar__label" },
        `${cleanShort(new Date(state.range.from))} – ${cleanDate(
          new Date(Math.min(state.range.to, state.maxT))
        )}`
      )
    );
  }

  /* ---------------------------------------------------------------------
       Componentes de gráfico
       --------------------------------------------------------------------- */
  function barsChart(items, { scroll = false, labelEvery = 1 } = {}) {
    const max = Math.max(1, ...items.map((i) => i.value));
    const peak = Math.max(...items.map((i) => i.value));
    const wrap = h("div", { class: "bars" + (scroll ? " bars--scroll" : "") });
    items.forEach((it, idx) => {
      wrap.append(
        h(
          "div",
          {
            class:
              "bars__col" + (it.value === peak && peak > 0 ? " is-peak" : ""),
            "data-tip": it.tip,
            "data-tip2": it.tip2,
          },
          h(
            "div",
            { class: "bars__track" },
            h("div", {
              class: "bars__bar" + (it.value ? "" : " is-zero"),
              style: {
                height: (it.value / max) * 100 + "%",
                animationDelay: idx * 18 + "ms",
              },
            })
          ),
          h(
            "div",
            { class: "bars__lab" },
            idx % labelEvery === 0 ? it.label : ""
          )
        )
      );
    });
    return wrap;
  }

  function sparkline(list, range) {
    const from = startOfDay(new Date(range.from)),
      to = startOfDay(new Date(Math.min(range.to, state.maxT)));
    const spanDays = dayOrd(to) - dayOrd(from) + 1;
    const weekly = spanDays > 60;
    const buckets = [];
    const idxOf = new Map();
    if (weekly) {
      let cur = addDays(from, -((from.getDay() + 6) % 7));
      while (cur <= to) {
        idxOf.set(dayOrd(cur), buckets.length);
        buckets.push({ start: cur, count: 0 });
        cur = addDays(cur, 7);
      }
    } else {
      for (let i = 0; i < spanDays; i++) {
        const d = addDays(from, i);
        idxOf.set(dayOrd(d), i);
        buckets.push({ start: d, count: 0 });
      }
    }
    const base = weekly ? dayOrd(buckets[0].start) : null;
    for (const s of list) {
      const i = weekly ? Math.floor((s.ord - base) / 7) : idxOf.get(s.ord);
      if (i != null && buckets[i]) buckets[i].count++;
    }
    const n = buckets.length;
    const max = Math.max(1, ...buckets.map((b) => b.count));
    const W = 1000,
      H = 200,
      top = 14,
      bot = 6;
    const pts = buckets.map((b, i) => [
      n === 1 ? W / 2 : (i / (n - 1)) * W,
      H - bot - (b.count / max) * (H - top - bot),
    ]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1],
        [x1, y1] = pts[i],
        mx = (x0 + x1) / 2;
      d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
    }
    const area = `${d} L${pts[n - 1][0]},${H} L${pts[0][0]},${H} Z`;

    const wrap = h("div", { class: "spark-wrap" });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "spark");
    svg.innerHTML = `<defs><linearGradient id="sparkGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#84e05f" stop-opacity=".38"/><stop offset="1" stop-color="#84e05f" stop-opacity="0"/></linearGradient></defs>
            ${[0.25, 0.5, 0.75]
              .map(
                (f) =>
                  `<line class="gridline" x1="0" x2="${W}" y1="${H * f}" y2="${
                    H * f
                  }"/>`
              )
              .join("")}
            <path class="area" d="${area}"/><path class="line" d="${d}"/>`;
    const dot = h("div", { class: "spark-dot" });
    wrap.append(svg, dot);

    wrap.addEventListener("mousemove", (e) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(
        0,
        Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))
      );
      dot.style.left = (pts[i][0] / W) * 100 + "%";
      dot.style.top = (pts[i][1] / H) * 100 + "%";
      const b = buckets[i];
      const label = weekly
        ? `Semana de ${cleanShort(b.start)}`
        : cleanDate(b.start);
      showTip(e, `${fmtInt(b.count)} scrobbles`, label);
    });
    wrap.addEventListener("mouseleave", hideTip);

    const mid = buckets[Math.floor(n / 2)].start;
    return h(
      "div",
      null,
      wrap,
      h(
        "div",
        { class: "spark-axis" },
        h(
          "span",
          null,
          cleanShort(buckets[0].start) + " " + buckets[0].start.getFullYear()
        ),
        n > 6 ? h("span", null, cleanShort(mid)) : null,
        h("span", null, cleanShort(to) + " " + to.getFullYear())
      ),
      h(
        "div",
        { class: "card__hint", style: { marginTop: "8px" } },
        weekly
          ? `Pico semanal: ${fmtInt(max)} scrobbles`
          : `Pico diário: ${fmtInt(max)} scrobbles`
      )
    );
  }

  function heatmap() {
    const first = startOfDay(new Date(state.minT)),
      last = startOfDay(new Date(state.maxT));
    const counts = countBy(state.all, (s) => s.day);
    const nz = [...counts.values()].sort((a, b) => a - b);
    const q = (p) => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))];
    const t1 = q(0.25),
      t2 = q(0.55),
      t3 = q(0.85);
    const level = (c) =>
      c === 0 ? 0 : c <= t1 ? 1 : c <= t2 ? 2 : c <= t3 ? 3 : 4;

    const start = addDays(first, -((first.getDay() + 6) % 7));
    const total = dayOrd(last) - dayOrd(start) + 1;
    const cols = Math.ceil(total / 7);
    const cell = 14,
      gap = 4,
      left = 30,
      top = 20;
    const W = left + cols * (cell + gap),
      H = top + 7 * (cell + gap);
    const dim = state.rangeId !== "all";

    let svg = `<svg class="heat" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calendário de escuta">`;
    [0, 2, 4].forEach((r) => {
      svg += `<text x="0" y="${top + r * (cell + gap) + cell - 2}">${
        WEEKDAYS[r]
      }</text>`;
    });
    let prevMonth = -1;
    for (let c = 0; c < cols; c++) {
      const mon = addDays(start, c * 7);
      if (mon.getMonth() !== prevMonth && (mon.getDate() <= 7 || c === 0)) {
        if (!(c === 0 && mon.getDate() > 20))
          svg += `<text x="${left + c * (cell + gap)}" y="11">${
            MONTHS[mon.getMonth()]
          }</text>`;
        prevMonth = mon.getMonth();
      }
      for (let r = 0; r < 7; r++) {
        const d = addDays(start, c * 7 + r);
        if (d < first || d > last) continue;
        const cnt = counts.get(dayKey(d)) || 0;
        const inRange =
          d.getTime() >= state.range.from && d.getTime() <= state.range.to;
        const label = `${cnt ? fmtInt(cnt) : "Nenhum"} scrobble${
          cnt === 1 ? "" : "s"
        }`;
        svg += `<rect class="cell l${level(cnt)}" x="${
          left + c * (cell + gap)
        }" y="${top + r * (cell + gap)}" width="${cell}" height="${cell}" ${
          dim && !inRange ? 'opacity=".25"' : ""
        } data-tip="${label}" data-tip2="${cleanDate(d)}"/>`;
      }
    }
    svg += "</svg>";
    const box = h("div", { class: "heat-scroll" });
    box.innerHTML = svg; // tudo gerado a partir de números e datas
    requestAnimationFrame(() => {
      box.scrollLeft = box.scrollWidth;
    });
    return h(
      "div",
      null,
      box,
      h(
        "div",
        { class: "legend" },
        h("span", null, "Menos"),
        ...[0, 1, 2, 3, 4].map((l) =>
          h("i", { style: { background: `var(--heat-${l})` } })
        ),
        h("span", null, "Mais")
      )
    );
  }

  function rankList(items, kind, n = 5) {
    const max = items.length ? items[0].count : 1;
    return h(
      "ol",
      { class: "rank" },
      items.slice(0, n).map((it, i) => {
        const nameBlock =
          kind === "artist"
            ? [
                h("div", { class: "rank__name" }, it.name),
                h(
                  "div",
                  { class: "rank__sub" },
                  `${fmtInt(it.tracks.size)} faixa${
                    it.tracks.size === 1 ? "" : "s"
                  }`
                ),
              ]
            : [
                h("div", { class: "rank__name" }, it.name),
                h("div", { class: "rank__sub" }, it.artist),
              ];
        return h(
          "li",
          {
            class: "rank__item",
            tabindex: "0",
            onclick: () => openDetail(kind, it.key),
            onkeydown: (e) => {
              if (e.key === "Enter") openDetail(kind, it.key);
            },
          },
          h("span", { class: "rank__n" }, i + 1),
          kind === "artist"
            ? avatar(it.name, 40)
            : cover(it.artist + it.name, 40),
          h("div", { class: "rank__txt" }, nameBlock),
          h(
            "div",
            { class: "rank__count" },
            fmtInt(it.count),
            h("small", null, "plays")
          ),
          h("span", {
            class: "rank__bar",
            style: {
              width: (it.count / max) * 100 + "%",
              animationDelay: i * 70 + "ms",
            },
          })
        );
      })
    );
  }

  /* ---------------------------------------------------------------------
       Visão geral
       --------------------------------------------------------------------- */
  function stat(label, ic, value, extra, tint) {
    return h(
      "div",
      { class: "card stat", style: tint ? { "--tint": tint } : null },
      h("div", { class: "stat__label" }, icon(ic), label),
      h("div", { class: "stat__value" }, value),
      extra
    );
  }

  function delta(curr, prev) {
    if (!prev) return null;
    const pct = ((curr - prev) / prev) * 100;
    const cls = Math.abs(pct) < 0.5 ? "flat" : pct > 0 ? "up" : "down";
    return h(
      "div",
      {
        class: "stat__delta " + cls,
        title: "Comparado ao período anterior de mesmo tamanho",
      },
      (pct > 0.5 ? "▲ " : pct < -0.5 ? "▼ " : "• ") +
        fmtDec(Math.abs(pct)) +
        "%",
      h(
        "span",
        {
          style: { color: "var(--faint)", fontWeight: 400, marginLeft: "4px" },
        },
        "vs. período anterior"
      )
    );
  }

  function renderOverview() {
    const root = $("#view-overview");
    const L = state.list,
      rk = state.rk,
      r = state.range;

    if (!L.length) {
      root.replaceChildren(
        h("div", { class: "empty-note" }, "Nenhum scrobble neste período.")
      );
      return;
    }

    const st = streaks(L);
    const spanDays =
      dayOrd(startOfDay(new Date(Math.min(r.to, state.maxT)))) -
      dayOrd(startOfDay(new Date(r.from))) +
      1;

    let prevCount = 0;
    if (state.rangeId !== "all") {
      const len = r.to - r.from + 1;
      prevCount = state.all.filter(
        (s) => s.t >= r.from - len && s.t < r.from
      ).length;
    }

    const stats = h(
      "div",
      { class: "grid grid--stats" },
      stat(
        "Scrobbles",
        "play",
        fmtInt(L.length),
        delta(L.length, prevCount) ||
          h(
            "div",
            { class: "stat__foot" },
            `${fmtDec(L.length / spanDays)} por dia`
          )
      ),
      stat(
        "Artistas",
        "mic",
        fmtInt(rk.artists.length),
        h(
          "div",
          { class: "stat__foot" },
          `${fmtDec(L.length / rk.artists.length)} plays cada`
        ),
        "rgba(255,180,84,.14)"
      ),
      stat(
        "Faixas",
        "note",
        fmtInt(rk.tracks.length),
        h("div", { class: "stat__foot" }, "únicas ouvidas"),
        "rgba(255,111,145,.14)"
      ),
      stat(
        "Álbuns",
        "disc",
        fmtInt(rk.albums.length),
        h("div", { class: "stat__foot" }, "com título"),
        "rgba(120,170,255,.14)"
      ),
      stat(
        "Dias ativos",
        "calendar",
        [fmtInt(st.days), h("small", null, `de ${fmtInt(spanDays)}`)],
        h(
          "div",
          { class: "stat__foot" },
          `${Math.round((st.days / spanDays) * 100)}% dos dias`
        )
      ),
      stat(
        "Maior sequência",
        "flame",
        [fmtInt(st.best), h("small", null, st.best === 1 ? "dia" : "dias")],
        h(
          "div",
          { class: "stat__foot" },
          st.best > 1 ? `até ${cleanShort(ordToDate(st.bestEnd))}` : "—"
        ),
        "rgba(255,140,60,.15)"
      )
    );

    // dias da semana
    const dow = Array(7).fill(0);
    L.forEach((s) => dow[s.dow]++);
    const dowMax = Math.max(...dow);
    const dowCard = h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card__head" },
        h("h3", { class: "card__title" }, "Dias da semana")
      ),
      h(
        "div",
        { class: "hbars" },
        dow.map((v, i) =>
          h(
            "div",
            {
              class: "hbar",
              "data-tip": `${fmtInt(v)} scrobbles`,
              "data-tip2": `${Math.round((v / L.length) * 100)}% do total`,
            },
            h("span", { class: "hbar__lab" }, WEEKDAYS[i]),
            h(
              "div",
              { class: "hbar__track" },
              h("div", {
                class: "hbar__fill",
                style: {
                  width: (v / dowMax) * 100 + "%",
                  animationDelay: i * 60 + "ms",
                },
              })
            ),
            h("span", { class: "hbar__val" }, fmtInt(v))
          )
        )
      )
    );

    const rhythm = h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card__head" },
        h("h3", { class: "card__title" }, "Ritmo de escuta"),
        h("span", { class: "card__hint" }, "scrobbles ao longo do tempo")
      ),
      sparkline(L, r)
    );

    const heat = h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card__head" },
        h("h3", { class: "card__title" }, "Calendário de escuta"),
        h(
          "span",
          { class: "card__hint" },
          state.rangeId === "all"
            ? "cada quadrado é um dia"
            : "o período selecionado está em destaque"
        )
      ),
      heatmap()
    );

    // hora do dia
    const hours = Array(24).fill(0);
    L.forEach((s) => hours[s.hour]++);
    const peakHour = hours.indexOf(Math.max(...hours));
    const hourCard = h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card__head" },
        h("h3", { class: "card__title" }, "Horário do dia"),
        h("span", { class: "card__hint" }, `pico às ${pad(peakHour)}h`)
      ),
      barsChart(
        hours.map((v, i) => ({
          value: v,
          label: pad(i),
          tip: `${fmtInt(v)} scrobbles`,
          tip2: `${pad(i)}:00 – ${pad(i)}:59`,
        })),
        { labelEvery: 3 }
      )
    );

    // curiosidades
    const byDay = countBy(L, (s) => s.day);
    const [bigDay, bigDayN] = [...byDay.entries()].sort(
      (a, b) => b[1] - a[1]
    )[0];
    const bigDate = new Date(bigDay + "T12:00:00");
    const rep = new Map();
    for (const s of L) {
      const k = s.day + "|" + s.tk;
      const e = rep.get(k);
      if (e) e.n++;
      else rep.set(k, { n: 1, s });
    }
    const repTop = [...rep.values()].sort((a, b) => b.n - a.n)[0];
    const newArtists = rk.artists.filter(
      (a) => state.firstSeen.get(a.key) >= r.from
    ).length;
    const top5 = rk.artists.slice(0, 5).reduce((n, a) => n + a.count, 0);
    const fact = (ic, k, v, s) =>
      h(
        "div",
        { class: "fact" },
        h("div", { class: "fact__k" }, icon(ic), k),
        h("div", { class: "fact__v" }, v),
        s ? h("div", { class: "fact__s" }, s) : null
      );
    const facts = h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card__head" },
        h("h3", { class: "card__title" }, "Curiosidades")
      ),
      h(
        "div",
        { class: "facts", style: { gridTemplateColumns: "1fr" } },
        fact(
          "trophy",
          "Dia mais intenso",
          `${fmtInt(bigDayN)} scrobbles`,
          cleanDate(bigDate)
        ),
        fact(
          "repeat",
          "Mais repetida em um dia",
          repTop.s.track,
          `${repTop.n}× · ${repTop.s.artist} · ${cleanShort(repTop.s.d)}`
        ),
        fact(
          "spark",
          "Artistas novos",
          state.rangeId === "all"
            ? fmtInt(rk.artists.length)
            : fmtInt(newArtists),
          state.rangeId === "all"
            ? "descobertos no total"
            : "ouvidos pela primeira vez neste período"
        ),
        fact(
          "pie",
          "Top 5 artistas",
          `${Math.round((top5 / L.length) * 100)}% dos plays`,
          "concentração da sua escuta"
        )
      )
    );

    const lists = h(
      "div",
      { class: "grid grid--3" },
      listCard("Top artistas", "artists", rankList(rk.artists, "artist")),
      listCard("Top faixas", "tracks", rankList(rk.tracks, "track")),
      listCard(
        "Top álbuns",
        "albums",
        rk.albums.length
          ? rankList(rk.albums, "album")
          : h("div", { class: "card__hint" }, "Sem álbuns neste período.")
      )
    );

    root.replaceChildren(
      stats,
      h(
        "div",
        { class: "stack" },
        h("div", { class: "grid grid--main" }, rhythm, dowCard),
        heat,
        h("div", { class: "grid grid--main" }, hourCard, facts),
        lists
      )
    );
  }

  function listCard(title, tab, body) {
    return h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card__head" },
        h("h3", { class: "card__title" }, title),
        h(
          "button",
          { class: "card__link", onclick: () => setTab(tab) },
          "Ver todos →"
        )
      ),
      body
    );
  }

  /* ---------------------------------------------------------------------
       Listas: artistas / faixas / álbuns
       --------------------------------------------------------------------- */
  function pageShell(title, sub, tab, placeholder) {
    const input = h("input", {
      type: "search",
      placeholder,
      value: state.q[tab],
      "aria-label": placeholder,
      autocomplete: "off",
    });
    const results = h("div", { id: "results-" + tab });
    input.addEventListener("input", () => {
      state.q[tab] = input.value;
      state.page[tab] = { artists: 48, tracks: 50, albums: 48, history: 120 }[
        tab
      ];
      renderResults(tab);
    });
    const head = h(
      "div",
      { class: "page-head" },
      h("div", null, h("h2", null, title), h("p", null, sub)),
      h(
        "label",
        { class: "search" },
        icon("search"),
        input,
        h("kbd", null, "/")
      )
    );
    return [head, results];
  }

  function renderResults(tab) {
    const box = $("#results-" + tab);
    if (!box) return;
    ({
      artists: resArtists,
      tracks: resTracks,
      albums: resAlbums,
      history: resHistory,
    })[tab](box);
  }

  function moreButton(tab, shown, total) {
    if (shown >= total) return null;
    const step = { artists: 48, tracks: 50, albums: 48, history: 120 }[tab];
    return h(
      "div",
      { class: "more" },
      h(
        "button",
        {
          class: "btn",
          onclick: () => {
            state.page[tab] += step;
            renderResults(tab);
          },
        },
        `Mostrar mais (${fmtInt(total - shown)})`
      )
    );
  }

  const matches = (q, ...fields) =>
    !q || fields.some((f) => norm(f).includes(norm(q)));

  function renderArtists() {
    const root = $("#view-artists");
    root.replaceChildren(
      ...pageShell(
        "Artistas",
        `${fmtInt(state.rk.artists.length)} artistas no período`,
        "artists",
        "Buscar artista"
      )
    );
    renderResults("artists");
  }
  function resArtists(box) {
    const all = state.rk.artists,
      max = all.length ? all[0].count : 1;
    const rows = all
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => matches(state.q.artists, a.name));
    const shown = rows.slice(0, state.page.artists);
    box.replaceChildren(
      rows.length
        ? h(
            "div",
            { class: "tiles" },
            shown.map(({ a, i }, k) =>
              h(
                "button",
                {
                  class: "tile tile--artist",
                  style: { animationDelay: Math.min(k, 20) * 25 + "ms" },
                  onclick: () => openDetail("artist", a.key),
                },
                h("span", { class: "tile__rank" }, "#" + (i + 1)),
                avatar(a.name, 64),
                h(
                  "div",
                  { style: { minWidth: 0, width: "100%" } },
                  h("div", { class: "tile__name" }, a.name),
                  h(
                    "div",
                    { class: "tile__sub" },
                    `${fmtInt(a.tracks.size)} faixa${
                      a.tracks.size === 1 ? "" : "s"
                    }`
                  )
                ),
                h(
                  "div",
                  { class: "tile__count" },
                  fmtInt(a.count),
                  h("small", null, "plays")
                ),
                h(
                  "div",
                  { class: "tile__meter" },
                  h("i", { style: { width: (a.count / max) * 100 + "%" } })
                )
              )
            )
          )
        : h("div", { class: "empty-note" }, "Nenhum artista encontrado."),
      moreButton("artists", shown.length, rows.length)
    );
  }

  function renderTracks() {
    const root = $("#view-tracks");
    root.replaceChildren(
      ...pageShell(
        "Faixas",
        `${fmtInt(state.rk.tracks.length)} faixas únicas no período`,
        "tracks",
        "Buscar faixa ou artista"
      )
    );
    renderResults("tracks");
  }
  function resTracks(box) {
    const all = state.rk.tracks,
      max = all.length ? all[0].count : 1;
    const rows = all
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => matches(state.q.tracks, t.name, t.artist, t.album));
    const shown = rows.slice(0, state.page.tracks);
    box.replaceChildren(
      rows.length
        ? h(
            "div",
            { class: "table card", style: { padding: "10px" } },
            h(
              "div",
              { class: "row row--head" },
              h("span", null, "#"),
              h("span", null, "Faixa"),
              h("span", null, "Álbum"),
              h("span", null, ""),
              h("span", { style: { textAlign: "right" } }, "Plays")
            ),
            shown.map(({ t, i }) =>
              h(
                "button",
                { class: "row", onclick: () => openDetail("track", t.key) },
                h("span", { class: "row__n" }, i + 1),
                h(
                  "div",
                  { class: "row__main" },
                  cover(t.artist + t.album, 40),
                  h(
                    "div",
                    { style: { minWidth: 0 } },
                    h("div", { class: "row__title" }, t.name),
                    h("div", { class: "row__muted" }, t.artist)
                  )
                ),
                h("span", { class: "row__muted" }, t.album || "—"),
                h(
                  "div",
                  { class: "row__bar" },
                  h("i", { style: { width: (t.count / max) * 100 + "%" } })
                ),
                h("span", { class: "row__plays" }, fmtInt(t.count))
              )
            )
          )
        : h("div", { class: "empty-note" }, "Nenhuma faixa encontrada."),
      moreButton("tracks", shown.length, rows.length)
    );
  }

  function renderAlbums() {
    const root = $("#view-albums");
    root.replaceChildren(
      ...pageShell(
        "Álbuns",
        `${fmtInt(state.rk.albums.length)} álbuns no período`,
        "albums",
        "Buscar álbum ou artista"
      )
    );
    renderResults("albums");
  }
  function resAlbums(box) {
    const all = state.rk.albums,
      max = all.length ? all[0].count : 1;
    const rows = all
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => matches(state.q.albums, b.name, b.artist));
    const shown = rows.slice(0, state.page.albums);
    box.replaceChildren(
      rows.length
        ? h(
            "div",
            { class: "tiles" },
            shown.map(({ b, i }, k) =>
              h(
                "button",
                {
                  class: "tile",
                  style: { animationDelay: Math.min(k, 20) * 25 + "ms" },
                  onclick: () => openDetail("album", b.key),
                },
                h(
                  "span",
                  {
                    class: "tile__rank",
                    style: {
                      zIndex: 2,
                      color: "rgba(255,255,255,.85)",
                      textShadow: "0 1px 6px #000",
                    },
                  },
                  "#" + (i + 1)
                ),
                cover(b.artist + b.name, 100, true),
                h(
                  "div",
                  { style: { minWidth: 0, width: "100%" } },
                  h("div", { class: "tile__name" }, b.name),
                  h("div", { class: "tile__sub" }, b.artist)
                ),
                h(
                  "div",
                  { class: "tile__count" },
                  fmtInt(b.count),
                  h(
                    "small",
                    null,
                    `plays · ${b.tracks.size} faixa${
                      b.tracks.size === 1 ? "" : "s"
                    }`
                  )
                ),
                h(
                  "div",
                  { class: "tile__meter" },
                  h("i", { style: { width: (b.count / max) * 100 + "%" } })
                )
              )
            )
          )
        : h("div", { class: "empty-note" }, "Nenhum álbum encontrado."),
      moreButton("albums", shown.length, rows.length)
    );
  }

  /* ---------------------------------------------------------------------
       Histórico
       --------------------------------------------------------------------- */
  function renderHistory() {
    const root = $("#view-history");
    root.replaceChildren(
      ...pageShell(
        "Histórico",
        `${fmtInt(
          state.list.length
        )} scrobbles no período, do mais recente ao mais antigo`,
        "history",
        "Buscar faixa, artista ou álbum"
      )
    );
    renderResults("history");
  }
  function resHistory(box) {
    const q = state.q.history;
    const rows = q
      ? state.list.filter((s) => matches(q, s.track, s.artist, s.album))
      : state.list;
    const shown = rows.slice(0, state.page.history);
    const frag = document.createDocumentFragment();
    let curDay = null,
      group = null,
      count = 0;
    const dayTotals = countBy(rows, (s) => s.day);
    for (const s of shown) {
      if (s.day !== curDay) {
        curDay = s.day;
        group = h(
          "div",
          { class: "day" },
          h(
            "div",
            { class: "day__head" },
            h("span", { class: "day__title" }, fmtDayLong.format(s.d)),
            h(
              "span",
              { class: "day__count" },
              `${fmtInt(dayTotals.get(s.day))} scrobbles`
            )
          )
        );
        frag.append(group);
      }
      group.append(
        h(
          "div",
          {
            class: "play",
            tabindex: "0",
            onclick: () => openDetail("track", s.tk),
            onkeydown: (e) => {
              if (e.key === "Enter") openDetail("track", s.tk);
            },
          },
          h("span", { class: "play__time" }, fmtTime.format(s.d)),
          cover(s.artist + s.album, 38),
          h(
            "div",
            { style: { minWidth: 0 } },
            h("div", { class: "play__title" }, s.track),
            h("div", { class: "play__artist" }, s.artist)
          ),
          h("span", { class: "play__album" }, s.album)
        )
      );
      count++;
    }
    box.replaceChildren(
      rows.length
        ? frag
        : h("div", { class: "empty-note" }, "Nada encontrado."),
      moreButton("history", count, rows.length)
    );
  }

  /* ---------------------------------------------------------------------
       Detalhes (drawer)
       --------------------------------------------------------------------- */
  function openDetail(kind, key) {
    const pick = {
      artist: (s) => s.artist === key,
      album: (s) => s.bk === key,
      track: (s) => s.tk === key,
    }[kind];
    const plays = state.all.filter(pick);
    if (!plays.length) return;
    const first = plays[plays.length - 1],
      lastP = plays[0];
    const rkAll = getAllRk();
    const listKey = { artist: "artists", album: "albums", track: "tracks" }[
      kind
    ];
    const pos = rkAll[listKey].findIndex((x) => x.key === key) + 1;
    const days = new Set(plays.map((s) => s.day)).size;

    const title =
      kind === "artist"
        ? first.artist
        : kind === "album"
        ? first.album
        : first.track;
    const sub =
      kind === "artist"
        ? `${cleanDate(first.d)} → ${cleanDate(lastP.d)}`
        : kind === "album"
        ? first.artist
        : `${first.artist}${first.album ? " · " + first.album : ""}`;
    const seed =
      kind === "artist"
        ? first.artist
        : first.artist + (kind === "album" ? first.album : first.album || "");
    const hero = h(
      "div",
      { class: "dhero", style: { "--hero-bg": gradientFor(seed) } },
      kind === "artist" ? avatar(title, 88) : cover(seed, 88),
      h(
        "div",
        { class: "dhero__kind" },
        { artist: "Artista", album: "Álbum", track: "Faixa" }[kind]
      ),
      h("h3", { class: "dhero__title" }, title),
      h("p", { class: "dhero__sub" }, sub)
    );

    const stats = h(
      "div",
      { class: "dstats" },
      h(
        "div",
        { class: "dstat" },
        h("b", null, fmtInt(plays.length)),
        h("span", null, "scrobbles")
      ),
      h(
        "div",
        { class: "dstat" },
        h("b", null, fmtInt(days)),
        h("span", null, days === 1 ? "dia ouvido" : "dias ouvidos")
      ),
      h(
        "div",
        { class: "dstat" },
        h("b", null, pos ? "#" + fmtInt(pos) : "—"),
        h("span", null, "no ranking geral")
      )
    );

    // gráfico por mês
    const mc = countBy(plays, (s) => s.month);
    const chart = h(
      "div",
      { class: "dsec" },
      h("h4", null, "Por mês"),
      barsChart(
        state.monthAxis.map((m) => ({
          value: mc.get(m.key) || 0,
          label:
            m.m === 0 || m === state.monthAxis[0]
              ? `${MONTHS[m.m]}/${String(m.y).slice(2)}`
              : MONTHS[m.m],
          tip: `${fmtInt(mc.get(m.key) || 0)} scrobbles`,
          tip2: fmtMonthLong.format(new Date(m.y, m.m, 1)),
        })),
        { scroll: state.monthAxis.length > 9 }
      )
    );

    const sections = [stats, chart];

    const subList = (items, subKind, label, fmtSub) => {
      const max = items[0] ? items[0].count : 1;
      return h(
        "div",
        { class: "dsec" },
        h("h4", null, label),
        h(
          "ol",
          { class: "rank" },
          items.map((it, i) =>
            h(
              "li",
              {
                class: "rank__item" + (subKind ? " is-link" : ""),
                onclick: subKind ? () => openDetail(subKind, it.key) : null,
              },
              h("span", { class: "rank__n" }, i + 1),
              h(
                "div",
                { class: "rank__txt" },
                h("div", { class: "rank__name" }, it.name),
                fmtSub ? h("div", { class: "rank__sub" }, fmtSub(it)) : null
              ),
              h("div", { class: "rank__count" }, fmtInt(it.count)),
              h("span", {
                class: "rank__bar",
                style: { width: (it.count / max) * 100 + "%" },
              })
            )
          )
        )
      );
    };
    const aggTracks = (arr) => {
      const r = rankings(arr);
      return r;
    };

    if (kind === "artist") {
      const r = aggTracks(plays);
      sections.push(
        subList(
          r.tracks.slice(0, 10),
          "track",
          "Faixas mais ouvidas",
          (t) => t.album || ""
        )
      );
      if (r.albums.length)
        sections.push(subList(r.albums.slice(0, 6), "album", "Álbuns"));
    } else if (kind === "album") {
      sections.push(subList(aggTracks(plays).tracks, "track", "Faixas"));
    } else {
      sections.push(
        h(
          "div",
          { class: "dsec" },
          h("h4", null, "Últimas reproduções"),
          h(
            "div",
            null,
            plays
              .slice(0, 8)
              .map((s) =>
                h(
                  "div",
                  { class: "play", style: { gridTemplateColumns: "1fr auto" } },
                  h(
                    "span",
                    { class: "play__title", style: { fontWeight: 500 } },
                    fmtDayLong.format(s.d).replace(/^\S+, /, "")
                  ),
                  h("span", { class: "play__time" }, fmtTime.format(s.d))
                )
              )
          )
        )
      );
      if (first.bk)
        sections.push(
          h(
            "div",
            { class: "dsec" },
            h("h4", null, "Mais de"),
            h(
              "ol",
              { class: "rank" },
              h(
                "li",
                {
                  class: "rank__item is-link",
                  onclick: () => openDetail("artist", first.artist),
                },
                h("span"),
                h(
                  "div",
                  { class: "rank__txt" },
                  h("div", { class: "rank__name" }, first.artist),
                  h("div", { class: "rank__sub" }, "ver artista")
                ),
                h("span")
              ),
              h(
                "li",
                {
                  class: "rank__item is-link",
                  onclick: () => openDetail("album", first.bk),
                },
                h("span"),
                h(
                  "div",
                  { class: "rank__txt" },
                  h("div", { class: "rank__name" }, first.album),
                  h("div", { class: "rank__sub" }, "ver álbum")
                ),
                h("span")
              )
            )
          )
        );
    }

    $("#drawerBody").replaceChildren(
      hero,
      h("div", { class: "dbody" }, sections)
    );
    $(".drawer__panel").scrollTop = 0;
    const dr = $("#drawer");
    dr.classList.add("is-open");
    dr.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    $(".drawer__close").focus({ preventScroll: true });
  }

  function closeDrawer() {
    const dr = $("#drawer");
    dr.classList.remove("is-open");
    dr.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  /* ---------------------------------------------------------------------
       Tooltip
       --------------------------------------------------------------------- */
  const tip = $("#tip");
  function showTip(e, main, sub) {
    tip.replaceChildren(h("b", null, main), sub ? h("small", null, sub) : null);
    tip.classList.add("is-on");
    const pad = 14,
      w = tip.offsetWidth,
      hh = tip.offsetHeight;
    let x = e.clientX + pad,
      y = e.clientY - hh - pad;
    if (x + w > innerWidth - 8) x = e.clientX - w - pad;
    if (y < 8) y = e.clientY + pad;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  }
  function hideTip() {
    tip.classList.remove("is-on");
  }

  document.addEventListener("mousemove", (e) => {
    if (e.target.closest(".spark-wrap")) return;
    const t = e.target.closest("[data-tip]");
    if (t) showTip(e, t.dataset.tip, t.dataset.tip2);
    else hideTip();
  });
  document.addEventListener("scroll", hideTip, true);

  /* ---------------------------------------------------------------------
       Navegação e render geral
       --------------------------------------------------------------------- */
  const renderers = {
    overview: renderOverview,
    artists: renderArtists,
    tracks: renderTracks,
    albums: renderAlbums,
    history: renderHistory,
  };

  function setTab(tab, push = true) {
    state.tab = tab;
    $$(".tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on);
    });
    $$(".view").forEach((v) =>
      v.classList.toggle("is-active", v.id === "view-" + tab)
    );
    renderers[tab]();
    if (push) {
      history.replaceState(null, "", "#" + tab);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function renderAll() {
    renderHero();
    renderRangebar();
    renderers[state.tab]();
  }

  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest(".tab");
    if (b) setTab(b.dataset.tab);
  });
  window.addEventListener("hashchange", () => {
    const t = location.hash.slice(1);
    if (TABS.includes(t) && t !== state.tab && state.all.length)
      setTab(t, false);
  });

  /* ---------------------------------------------------------------------
       Arquivo, drag & drop, atalhos
       --------------------------------------------------------------------- */
  const native = window.Android || null;
  const pickFile = () => native && native.importJson();
  $("#loadBtn").addEventListener("click", pickFile);
  $("#landingPick").addEventListener("click", pickFile);
  $("#exportBtn").addEventListener("click", () => {
    if (native) native.exportJson();
  });

  // Evita que o ViewPager do app roube o gesto ao rolar áreas horizontais
  // (calendário, gráficos).
  function scrollsX(el) {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 2) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === "auto" || ox === "scroll") return true;
      }
    }
    return false;
  }
  document.addEventListener(
    "touchstart",
    (e) => native && native.lockSwipe(scrollsX(e.target)),
    { passive: true }
  );
  for (const ev of ["touchend", "touchcancel"])
    document.addEventListener(ev, () => native && native.lockSwipe(false), {
      passive: true,
    });

  /** Chamado pelo app: recarrega os scrobbles mantendo aba e período. */
  async function reload() {
    const tab = state.tab,
      rangeId = state.rangeId,
      y = window.scrollY;
    await loadFromServer();
    if (state.all.length) {
      if (state.ranges.some((r) => r.id === rangeId)) {
        state.rangeId = rangeId;
        applyRange();
        renderRangebar();
        setTab(tab, false);
        window.scrollTo({ top: y });
      }
    }
  }
  window.MineFM = {
    reload,
    search(q) {
      const inp = $(".view.is-active .search input");
      if (inp) {
        inp.value = q;
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      }
    },
  };

  $("#drawer").addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) closeDrawer();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeDrawer();
      return;
    }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(
      document.activeElement?.tagName || ""
    );
    if (e.key === "/" && !typing && state.tab !== "overview") {
      const inp = $(".view.is-active .search input");
      if (inp) {
        e.preventDefault();
        inp.focus();
      }
    }
  });

  /* ---------------------------------------------------------------------
       Boot
       --------------------------------------------------------------------- */
  $("#landing").classList.add("is-loading");
  loadFromServer();
})();
