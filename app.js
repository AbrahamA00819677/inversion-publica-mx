/* Dashboard interactivo de Inversión Pública en México (SHCP — Obra Pública Abierta) */

const state = {
  allProjects: [],
  meta: null,
  metric: "mt", // 'mt' | 'ej' | 'count' | 'av'
  ramo: "ALL",
  tipo: "ALL",
  estatus: "ALL",
  selectedGeo: null, // null | { kind: 'state', value: 'Jalisco' } | { kind: 'scope', value: 'nacional'|'multiestatal'|'sin_asignar', label: '...' }
  searchQuery: "",
};

let mapChart = null;
let ramoChart = null;

const METRIC_INFO = {
  mt: {
    label: "Inversión total programada",
    short: "Inversión total",
    unit: "MXN",
    format: (v) => fmtMXN(v),
  },
  ej: {
    label: "Monto ejercido (ciclo activo)",
    short: "Ejercido",
    unit: "MXN",
    format: (v) => fmtMXN(v),
  },
  count: {
    label: "Número de proyectos",
    short: "Proyectos",
    unit: "proyectos",
    format: (v) => fmtInt(v),
  },
  av: {
    label: "Avance físico promedio (%)",
    short: "Avance físico",
    unit: "%",
    format: (v) => (v == null || Number.isNaN(v) ? "N/D" : `${v.toFixed(1)}%`),
  },
};

function fmtInt(n) {
  return new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 }).format(n || 0);
}

function fmtMXN(val) {
  const v = Number(val) || 0;
  if (Math.abs(v) >= 1e12) return `$${(v / 1e12).toFixed(2)} B`;
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(1)} MM`;
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(1)} M`;
  return `$${fmtInt(v)}`;
}

function fmtMXNFull(val) {
  const v = Number(val) || 0;
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toLocaleString("es-MX", { maximumFractionDigits: 2 })} mil M`;
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toLocaleString("es-MX", { maximumFractionDigits: 1 })} M`;
  return `$${fmtInt(v)}`;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getBaseFilteredProjects() {
  return state.allProjects.filter((p) => {
    if (state.ramo !== "ALL" && p.ramo !== state.ramo) return false;
    if (state.tipo !== "ALL" && p.tipo !== state.tipo) return false;
    if (state.estatus !== "ALL" && p.est !== state.estatus) return false;
    return true;
  });
}

function getScopedProjects(baseProjects) {
  if (!state.selectedGeo) return baseProjects;
  if (state.selectedGeo.kind === "state") {
    return baseProjects.filter((p) => p.scope === "estatal" && p.ent === state.selectedGeo.value);
  }
  return baseProjects.filter((p) => p.scope === state.selectedGeo.value);
}

function computeStats(projects) {
  let mt = 0;
  let ej = 0;
  let ap = 0;
  let avSum = 0;
  let avCount = 0;
  for (const p of projects) {
    mt += p.mt;
    ej += p.ej;
    ap += p.ap;
    if (p.av !== null && p.av !== undefined) {
      avSum += p.av;
      avCount += 1;
    }
  }
  return {
    count: projects.length,
    mt,
    ej,
    ap,
    av: avCount > 0 ? avSum / avCount : null,
    avCount,
  };
}

function metricValue(stats, metric) {
  if (metric === "mt") return stats.mt;
  if (metric === "ej") return stats.ej;
  if (metric === "count") return stats.count;
  return stats.av !== null ? Number(stats.av.toFixed(1)) : 0;
}

function populateSelect(id, items, defaultLabel) {
  const el = document.getElementById(id);
  el.innerHTML = `<option value="ALL">${defaultLabel}</option>`;
  for (const item of items) {
    const opt = document.createElement("option");
    opt.value = item;
    opt.textContent = item;
    el.appendChild(opt);
  }
}

function renderKPIs(baseProjects, scopedProjects) {
  const stats = computeStats(scopedProjects);
  const estatalCount = scopedProjects.filter((p) => p.scope === "estatal").length;
  const nonGeoCount = scopedProjects.length - estatalCount;

  document.getElementById("kpi-count").textContent = fmtInt(stats.count);
  document.getElementById("kpi-count-sub").textContent = state.selectedGeo
    ? `Dentro de: ${state.selectedGeo.label}`
    : `${fmtInt(estatalCount)} estatales · ${fmtInt(nonGeoCount)} no territorializados`;

  document.getElementById("kpi-mt").textContent = fmtMXN(stats.mt);
  const baseTotalMt = computeStats(baseProjects).mt;
  const shareMt = baseTotalMt > 0 ? (100 * stats.mt) / baseTotalMt : 0;
  document.getElementById("kpi-mt-sub").textContent = state.selectedGeo
    ? `${shareMt.toFixed(1)}% del total filtrado (MM = miles de millones)`
    : "MM = miles de millones · B = billones MXN";

  document.getElementById("kpi-ej").textContent = fmtMXN(stats.ej);
  const ejRatio = stats.ap > 0 ? (100 * stats.ej) / stats.ap : null;
  document.getElementById("kpi-ej-sub").textContent =
    ejRatio !== null ? `${ejRatio.toFixed(0)}% respecto al aprobado del ciclo` : "Monto ejercido reportado";

  document.getElementById("kpi-av").textContent =
    stats.av !== null ? `${stats.av.toFixed(1)}%` : "N/D";
  document.getElementById("kpi-av-sub").textContent = `${fmtInt(stats.avCount)} proyectos con avance reportado`;
}

function renderMap(baseProjects) {
  const byState = new Map();
  for (const st of state.meta.states) {
    byState.set(st, []);
  }
  for (const p of baseProjects) {
    if (p.scope === "estatal" && byState.has(p.ent)) {
      byState.get(p.ent).push(p);
    }
  }

  const totalStateMetric = Array.from(byState.values()).reduce(
    (acc, list) => acc + metricValue(computeStats(list), state.metric),
    0
  );

  const seriesData = [];
  let maxVal = 0;
  for (const [stName, list] of byState.entries()) {
    const stStats = computeStats(list);
    const val = metricValue(stStats, state.metric);
    if (val > maxVal) maxVal = val;
    seriesData.push({
      name: stName,
      value: val,
      stats: stStats,
      selected: state.selectedGeo?.kind === "state" && state.selectedGeo.value === stName,
    });
  }

  const mInfo = METRIC_INFO[state.metric];
  document.getElementById("map-title").textContent = `Mapa por entidad: ${mInfo.label}`;

  const option = {
    tooltip: {
      trigger: "item",
      backgroundColor: "rgba(27, 36, 33, 0.94)",
      borderWidth: 0,
      textStyle: { color: "#ffffff", fontSize: 12 },
      formatter: (params) => {
        const d = params.data;
        if (!d || !d.stats) return `<strong>${params.name}</strong><br/>Sin proyectos en filtro`;
        const s = d.stats;
        const share =
          state.metric !== "av" && totalStateMetric > 0
            ? ` (${((100 * d.value) / totalStateMetric).toFixed(1)}% estatal)`
            : "";
        return [
          `<div style="font-weight:700;font-size:13px;margin-bottom:4px;">${escapeHtml(d.name)}</div>`,
          `Inversión total: <b>${fmtMXNFull(s.mt)}</b>`,
          `Monto ejercido: <b>${fmtMXNFull(s.ej)}</b>`,
          `Proyectos: <b>${fmtInt(s.count)}</b>${state.metric === "count" ? share : ""}`,
          `Avance físico prom.: <b>${s.av !== null ? s.av.toFixed(1) + "%" : "N/D"}</b>`,
          state.metric !== "count" && state.metric !== "av"
            ? `<div style="color:#a7f3d0;margin-top:3px;">Participación estatal: ${share.replace(/[()]/g, "")}</div>`
            : "",
          `<div style="color:#cbd5e1;font-size:11px;margin-top:4px;">Clic para ver detalle del estado</div>`,
        ]
          .filter(Boolean)
          .join("<br/>");
      },
    },
    visualMap: {
      min: 0,
      max: state.metric === "av" ? 100 : Math.max(maxVal, 1),
      left: 14,
      bottom: 14,
      orient: "horizontal",
      itemWidth: 14,
      itemHeight: 130,
      text: [mInfo.format(state.metric === "av" ? 100 : maxVal), "0"],
      textStyle: { color: "#5a6963", fontSize: 11 },
      inRange: {
        color: ["#edf5f1", "#b7dfd0", "#62b498", "#2d866a", "#144939"],
      },
      calculable: false,
    },
    series: [
      {
        name: mInfo.label,
        type: "map",
        map: "mexico",
        roam: true,
        zoom: 1.12,
        selectedMode: "single",
        emphasis: {
          label: { show: true, color: "#1b2421", fontWeight: 700, fontSize: 11 },
          itemStyle: { areaColor: "#e6a23c" },
        },
        select: {
          label: { show: true, color: "#ffffff", fontWeight: 700, fontSize: 11 },
          itemStyle: { areaColor: "#b7791f", borderColor: "#1b2421", borderWidth: 1.5 },
        },
        itemStyle: {
          borderColor: "#ffffff",
          borderWidth: 0.9,
          areaColor: "#edf2ef",
        },
        data: seriesData,
      },
    ],
  };

  mapChart.setOption(option, true);
}

function renderRamoChart(baseProjects) {
  const byRamo = new Map();
  for (const p of baseProjects) {
    if (!byRamo.has(p.ramo)) byRamo.set(p.ramo, []);
    byRamo.get(p.ramo).push(p);
  }

  const rows = Array.from(byRamo.entries())
    .map(([ramo, list]) => {
      const s = computeStats(list);
      return { ramo, val: metricValue(s, state.metric), stats: s };
    })
    .sort((a, b) => b.val - a.val)
    .slice(0, 8)
    .reverse();

  const mInfo = METRIC_INFO[state.metric];
  const option = {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params) => {
        const idx = params[0].dataIndex;
        const r = rows[idx];
        return `<b>${escapeHtml(r.ramo)}</b><br/>${mInfo.short}: <b>${mInfo.format(r.val)}</b><br/>Proyectos: ${fmtInt(r.stats.count)}`;
      },
    },
    grid: { left: 6, right: 66, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: "value", show: false },
    yAxis: {
      type: "category",
      data: rows.map((r) => (r.ramo.length > 26 ? r.ramo.slice(0, 25) + "…" : r.ramo)),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: "#2d3748", fontSize: 11 },
    },
    series: [
      {
        type: "bar",
        data: rows.map((r) => ({
          value: r.val,
          ramoFull: r.ramo,
          itemStyle: { color: state.ramo === r.ramo ? "#b7791f" : "#1b5e4a", borderRadius: [0, 5, 5, 0] },
        })),
        barMaxWidth: 18,
        label: {
          show: true,
          position: "right",
          color: "#5a6963",
          fontSize: 10.5,
          formatter: (p) => mInfo.format(p.value),
        },
      },
    ],
  };

  ramoChart.setOption(option, true);
}

function renderNonGeoSummary(baseProjects) {
  const container = document.getElementById("non-geo-summary");
  const totalBaseVal = metricValue(computeStats(baseProjects), state.metric);
  const scopes = [
    { key: "nacional", label: "Cobertura Nacional", desc: "Pemex, CFE, programas federales nacionales" },
    { key: "multiestatal", label: "Multi-estatal", desc: "Corredores, carreteras y obras en 2+ estados" },
    { key: "sin_asignar", label: "Sin entidad asignada", desc: "No distribuible geográficamente / sin dato" },
  ];

  const mInfo = METRIC_INFO[state.metric];
  container.innerHTML = scopes
    .map((sc) => {
      const list = baseProjects.filter((p) => p.scope === sc.key);
      const s = computeStats(list);
      const val = metricValue(s, state.metric);
      const projWord = s.count === 1 ? "proyecto" : "proyectos";
      const share =
        state.metric !== "av" && totalBaseVal > 0
          ? `${((100 * val) / totalBaseVal).toFixed(1)}% del total`
          : `${fmtInt(s.count)} ${projWord}`;
      const isActive = state.selectedGeo?.kind === "scope" && state.selectedGeo.value === sc.key;
      return `
        <div class="scope-row ${isActive ? "active" : ""}" data-scope="${sc.key}" data-label="${escapeHtml(sc.label)}">
          <div>
            <div class="scope-title">${escapeHtml(sc.label)}</div>
            <div class="scope-meta">${fmtInt(s.count)} ${projWord} &middot; ${escapeHtml(sc.desc)}</div>
          </div>
          <div class="scope-val">
            <div>${mInfo.format(val)}</div>
            <div class="scope-meta">${share}</div>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".scope-row").forEach((el) => {
    el.addEventListener("click", () => {
      const scKey = el.dataset.scope;
      const scLbl = el.dataset.label;
      if (state.selectedGeo?.kind === "scope" && state.selectedGeo.value === scKey) {
        state.selectedGeo = null;
      } else {
        state.selectedGeo = { kind: "scope", value: scKey, label: scLbl };
      }
      renderAll();
    });
  });
}

function renderSideDetail(scopedProjects) {
  const detailCard = document.getElementById("state-detail-card");
  const natRamoCard = document.getElementById("national-ramos-card");
  const clearBtn = document.getElementById("btn-clear-state");

  if (!state.selectedGeo) {
    detailCard.classList.add("hidden");
    natRamoCard.classList.remove("hidden");
    clearBtn.classList.add("hidden");
    return;
  }

  detailCard.classList.remove("hidden");
  natRamoCard.classList.add("hidden");
  clearBtn.classList.remove("hidden");

  document.getElementById("detail-scope-tag").textContent =
    state.selectedGeo.kind === "state" ? "ENTIDAD FEDERATIVA" : "COBERTURA NO TERRITORIALIZADA";
  document.getElementById("detail-title").textContent = state.selectedGeo.label;

  const s = computeStats(scopedProjects);
  document.getElementById("detail-kpis").innerHTML = `
    <div class="mini-kpi"><span>Inversión total</span><strong>${fmtMXN(s.mt)}</strong></div>
    <div class="mini-kpi"><span>Ejercido</span><strong>${fmtMXN(s.ej)}</strong></div>
    <div class="mini-kpi"><span>Proyectos</span><strong>${fmtInt(s.count)}</strong></div>
    <div class="mini-kpi"><span>Avance físico</span><strong>${s.av !== null ? s.av.toFixed(1) + "%" : "N/D"}</strong></div>
  `;

  const byRamo = new Map();
  for (const p of scopedProjects) {
    if (!byRamo.has(p.ramo)) byRamo.set(p.ramo, []);
    byRamo.get(p.ramo).push(p);
  }
  const topRamos = Array.from(byRamo.entries())
    .map(([ramo, list]) => ({ ramo, val: metricValue(computeStats(list), state.metric), count: list.length }))
    .sort((a, b) => b.val - a.val)
    .slice(0, 6);

  const maxV = topRamos.length > 0 ? Math.max(topRamos[0].val, 1) : 1;
  const mInfo = METRIC_INFO[state.metric];
  const barsEl = document.getElementById("detail-ramos");
  if (topRamos.length === 0) {
    barsEl.innerHTML = `<p class="card-hint">No hay proyectos registrados con los filtros actuales.</p>`;
  } else {
    barsEl.innerHTML = topRamos
      .map((r) => {
        const pct = Math.min(100, (100 * r.val) / maxV);
        return `
          <div class="mini-bar-item">
            <div class="mini-bar-top">
              <span>${escapeHtml(r.ramo)}</span>
              <strong>${mInfo.format(r.val)}</strong>
            </div>
            <div class="mini-bar-track"><div class="mini-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
          </div>
        `;
      })
      .join("");
  }
}

function renderProjectsTable(scopedProjects) {
  const q = state.searchQuery.trim().toLowerCase();
  let rows = scopedProjects;
  if (q) {
    rows = rows.filter(
      (p) =>
        p.nom.toLowerCase().includes(q) ||
        p.cve.toLowerCase().includes(q) ||
        p.ramo.toLowerCase().includes(q) ||
        p.ent_lbl.toLowerCase().includes(q)
    );
  }

  const sortField = state.metric === "ej" ? "ej" : "mt";
  const top = [...rows].sort((a, b) => b[sortField] - a[sortField]).slice(0, 25);

  document.getElementById("table-title").textContent = state.selectedGeo
    ? `Principales proyectos en ${state.selectedGeo.label} (Top ${top.length} de ${fmtInt(rows.length)})`
    : `Principales proyectos de inversión (Top ${top.length} de ${fmtInt(rows.length)})`;

  const tbody = document.getElementById("projects-tbody");
  if (top.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#5a6963;padding:24px;">No se encontraron proyectos con los filtros actuales.</td></tr>`;
    return;
  }

  tbody.innerHTML = top
    .map((p) => {
      const badgeClass =
        p.est === "Vigente"
          ? "badge-vigente"
          : p.est.includes("Concluido")
          ? "badge-concluido"
          : "badge-otro";
      const estShort = p.est.includes("Concluido") ? "Concluido" : p.est;
      const avHtml =
        p.av !== null
          ? `<div class="progress-cell"><div class="progress-track"><div class="progress-fill" style="width:${Math.min(100, p.av)}%"></div></div><span>${p.av.toFixed(0)}%</span></div>`
          : `<span class="cve-code">N/D</span>`;

      return `
        <tr>
          <td class="cve-code">${escapeHtml(p.cve)}</td>
          <td class="proj-name">${escapeHtml(p.nom)}</td>
          <td>${escapeHtml(p.ramo)}</td>
          <td>${escapeHtml(p.ent_lbl)}</td>
          <td><span class="badge ${badgeClass}">${escapeHtml(estShort)}</span></td>
          <td class="num"><strong>${fmtMXNFull(p.mt)}</strong></td>
          <td class="num">${fmtMXNFull(p.ej)}</td>
          <td class="num">${avHtml}</td>
        </tr>
      `;
    })
    .join("");
}

function renderAll() {
  const baseProjects = getBaseFilteredProjects();
  const scopedProjects = getScopedProjects(baseProjects);

  renderKPIs(baseProjects, scopedProjects);
  renderMap(baseProjects);
  renderSideDetail(scopedProjects);
  if (!state.selectedGeo) {
    renderRamoChart(baseProjects);
  }
  renderNonGeoSummary(baseProjects);
  renderProjectsTable(scopedProjects);
}

async function init() {
  try {
    const [geoResp, dataResp] = await Promise.all([
      fetch("./data/mexico_states.geojson"),
      fetch("./data/opa_projects.json"),
    ]);
    if (!geoResp.ok || !dataResp.ok) {
      throw new Error("No se pudieron cargar los archivos de datos locales.");
    }
    const [geoJson, payload] = await Promise.all([geoResp.json(), dataResp.json()]);

    echarts.registerMap("mexico", geoJson);
    state.meta = payload.meta;
    state.allProjects = payload.projects;

    populateSelect("filter-ramo", state.meta.ramos, "Todos los ramos");
    populateSelect("filter-tipo", state.meta.tipos, "Todos los tipos");
    populateSelect("filter-estatus", state.meta.estatus, "Todos los estatus");

    mapChart = echarts.init(document.getElementById("mexico-map"));
    ramoChart = echarts.init(document.getElementById("ramo-chart"));

    mapChart.on("click", (params) => {
      if (!params.name) return;
      if (state.selectedGeo?.kind === "state" && state.selectedGeo.value === params.name) {
        state.selectedGeo = null;
      } else {
        state.selectedGeo = { kind: "state", value: params.name, label: params.name };
      }
      renderAll();
    });

    ramoChart.on("click", (params) => {
      const clickedRamo = params.data?.ramoFull;
      if (!clickedRamo) return;
      state.ramo = state.ramo === clickedRamo ? "ALL" : clickedRamo;
      document.getElementById("filter-ramo").value = state.ramo;
      renderAll();
    });

    document.querySelectorAll("#metric-selector .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#metric-selector .seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.metric = btn.dataset.metric;
        renderAll();
      });
    });

    document.getElementById("filter-ramo").addEventListener("change", (e) => {
      state.ramo = e.target.value;
      renderAll();
    });
    document.getElementById("filter-tipo").addEventListener("change", (e) => {
      state.tipo = e.target.value;
      renderAll();
    });
    document.getElementById("filter-estatus").addEventListener("change", (e) => {
      state.estatus = e.target.value;
      renderAll();
    });
    document.getElementById("project-search").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderProjectsTable(getScopedProjects(getBaseFilteredProjects()));
    });

    const clearSelection = () => {
      state.selectedGeo = null;
      renderAll();
    };
    document.getElementById("btn-clear-state").addEventListener("click", clearSelection);
    document.getElementById("btn-close-detail").addEventListener("click", clearSelection);

    document.getElementById("btn-reset").addEventListener("click", () => {
      state.metric = "mt";
      state.ramo = "ALL";
      state.tipo = "ALL";
      state.estatus = "ALL";
      state.selectedGeo = null;
      state.searchQuery = "";
      document.getElementById("filter-ramo").value = "ALL";
      document.getElementById("filter-tipo").value = "ALL";
      document.getElementById("filter-estatus").value = "ALL";
      document.getElementById("project-search").value = "";
      document.querySelectorAll("#metric-selector .seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.metric === "mt");
      });
      renderAll();
    });

    window.addEventListener("resize", () => {
      mapChart?.resize();
      ramoChart?.resize();
    });

    renderAll();
  } catch (err) {
    console.error(err);
    document.getElementById("mexico-map").innerHTML =
      `<p style="padding:24px;color:#9b2c2c;">Error al cargar los datos: ${escapeHtml(err.message)}</p>`;
  }
}

init();
