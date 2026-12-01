/* Central PO Dashboard: reads data.json (raw + pre-calculated fields) and renders the Summary Dashboard. */
(() => {
  "use strict";
  const SALMON = "#f4675b";
  const PIE = ["#e2574b", "#f28d82", "#b8392f", "#f6c3bc"];
  const PIE_LIGHT = ["#f7867b", "#fbb3aa", "#d9584c", "#fde3df"];
  const EMOJI = {
    "Need to Communicate": "🔴", "In Production": "🔵", "Today": "🟢",
    "In Transit": "🔵", "Late": "🟡", "Very Late": "🔴",
    "Not Started": "🔴", "In Progress": "🟡", "Complete": "🟢"
  };
  const withEmoji = v => (EMOJI[v] ? EMOJI[v] + " " : "") + v;

  // 42 columns, agreed final order
  const COLS = [
    ["progress", "Progress", "status"], ["whReceivingMonth", "WH Receiving Month"], ["poDate", "PO Date", "date"],
    ["poNumber", "PO Number"], ["productName", "Product Name"], ["sku", "SKU"], ["quantity", "Quantity", "int"],
    ["supplier", "Supplier"], ["grossAmount", "Gross Amount", "money"], ["prepayMilestoneNet", "Prepay Milestone Net"],
    ["tariffDiscount", "Tariff Discount", "bool"], ["dueNow", "Due Now", "money"], ["dueNowPaid", "Due Now Paid", "bool"],
    ["dueLater", "Due Later", "money"], ["dueLaterPaid", "Due Later Paid", "bool"],
    ["finalPaymentStatus", "Final Payment Status"], ["submissionDate", "Submission Date", "date"],
    ["currentStatus", "Current Status / Shipment Status"], ["shippingVendor", "Shipping Vendor"],
    ["shippingMethod", "Shipping Method"], ["shippingTerms", "Shipping Terms"], ["freightTerms", "Freight Terms"],
    ["initialEtdVendorShipByDate", "Initial ETD Vendor Ship by Date", "date"],
    ["currentEtdVendorShipByDate", "Current ETD Vendor Ship by Date", "date"],
    ["actualVendorShipByDate", "Actual Vendor Ship by Date", "date"],
    ["vendorShippingDayDifference", "Vendor Shipping Day Difference", "int0"],
    ["additionalShippingCost", "Additional Shipping Cost", "money"], ["shippingStatus", "Shipping Status", "status"],
    ["shippingBooked", "Shipping Booked", "bool"],
    ["initialEtdShipmentSailDate", "Initial ETD Shipment Sail Date", "date"],
    ["currentEtdShipmentSailDate", "Current ETD Shipment Sail Date", "date"],
    ["initialEtdPortDate", "Initial ETD Port Date", "date"], ["currentEtdPortDate", "Current ETD Port Date", "date"],
    ["initialEtdWhReceivingDate", "Initial ETD WH Receiving Date", "date"],
    ["currentEtdWhReceivingDate", "Current ETD WH Receiving Date", "date"],
    ["requiredByDate", "Required By Date", "date"], ["actualWhReceivingDate", "Actual WH Receiving Date", "date"],
    ["totalDaysDelayedFromInitialDate", "Total Days Delayed from Initial Date", "int0"],
    ["whDeliveryStatus", "WH Delivery Status", "status"],
    ["initialEtdFulfillmentDate", "Initial ETD Fulfillment Date", "date"],
    ["currentEtdFulfillmentDate", "Current ETD Fulfillment Date", "date"],
    ["cancelTermDate", "Cancel Term Date", "date"]
  ].map(([key, label, type = "text"]) => ({ key, label, type }));

  const S = { rows: [], filters: {}, budget: 0, charts: {} };
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const int = n => Math.round(n).toLocaleString("en-US");
  const money = n => "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money0 = n => "$" + Math.round(n).toLocaleString("en-US");
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const xlDate = s => { if (!s) return ""; const [y, m, d] = s.split("-"); return `${+d}-${MON[+m - 1]}-${y.slice(2)}`; };

  /* ---------- Filtering ---------- */
  function rowsFiltered() {
    const f = S.filters;
    return S.rows.filter(r =>
      (!f.start || r.poDate >= f.start) && (!f.end || r.poDate <= f.end) &&
      Object.entries(f).every(([k, v]) => k === "start" || k === "end" || r[k] === v));
  }
  const countBy = (rows, fn) => rows.reduce((m, r) => { const k = fn(r); if (k != null) m[k] = (m[k] || 0) + 1; return m; }, {});

  function setFilter(key, value, toggle) {
    if (!value || (toggle && S.filters[key] === value)) delete S.filters[key];
    else S.filters[key] = value;
    syncControls(); render();
  }

  /* ---------- Charts ---------- */
  Chart.register(ChartDataLabels);
  Chart.defaults.font.family = 'Calibri, "Segoe UI", Arial, sans-serif';
  Chart.defaults.font.size = 11;
  Chart.defaults.color = "#595959";
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.backgroundColor = "rgba(60,60,60,.9)";
  Chart.defaults.animation.duration = 500;

  const grid = { color: "#f3e3e1" };
  // 3D-style gradient for bars, built from the bar's own direction
  function barGradient(ctx) {
    const { chart } = ctx; const area = chart.chartArea;
    if (!area || ctx.type !== "data") return SALMON;
    const horizontal = chart.options.indexAxis === "y";
    const g = horizontal
      ? chart.ctx.createLinearGradient(area.left, 0, area.right, 0)
      : chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    if (horizontal) { g.addColorStop(0, "#e2574b"); g.addColorStop(1, "#f7867b"); }
    else { g.addColorStop(0, "#f7867b"); g.addColorStop(1, "#e2574b"); }
    return g;
  }
  // soft drop shadow under bars and pie slices
  Chart.register({
    id: "softShadow",
    beforeDatasetDraw(chart) { const c = chart.ctx; c.save(); c.shadowColor = "rgba(180,60,50,.22)"; c.shadowBlur = 6; c.shadowOffsetY = 3; },
    afterDatasetDraw(chart) { chart.ctx.restore(); }
  });
  function pieGradient(ctx) {
    if (ctx.type !== "data") return PIE[0];
    const base = PIE[ctx.dataIndex], light = PIE_LIGHT[ctx.dataIndex];
    const { chart } = ctx; const area = chart.chartArea;
    if (!area) return base;
    const cx = (area.left + area.right) / 2, cy = (area.top + area.bottom) / 2;
    const r = Math.min(area.right - area.left, area.bottom - area.top) / 2;
    const g = chart.ctx.createRadialGradient(cx - r * .3, cy - r * .3, r * .1, cx, cy, r);
    g.addColorStop(0, light); g.addColorStop(1, base);
    return g;
  }
  const datalabels = (horizontal) => ({
    anchor: "end", align: "end", offset: 1, color: "#404040", font: { size: 11, weight: "bold" },
    formatter: v => horizontal ? (v ? v : "") : v
  });

  function barChart(id, { horizontal = false, onClick, xTitle, yLabelsWidth } = {}) {
    const ctx = document.getElementById(id);
    return new Chart(ctx, {
      type: "bar",
      data: { labels: [], datasets: [{ data: [], backgroundColor: barGradient, borderRadius: 4, borderSkipped: false, maxBarThickness: horizontal ? 22 : 56, categoryPercentage: .7 }] },
      options: {
        indexAxis: horizontal ? "y" : "x",
        maintainAspectRatio: false, responsive: true,
        layout: { padding: { top: horizontal ? 0 : 16, right: horizontal ? 26 : 4 } },
        onResize: horizontal ? undefined : (chart) => { if (wrapXLabels(chart)) chart.update("none"); },
        scales: horizontal ? {
          x: { beginAtZero: true, grid, ticks: { precision: 0 } },
          y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 11 } }, afterFit: yLabelsWidth ? s => { s.width = yLabelsWidth; } : undefined }
        } : {
          x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, padding: 2, font: { size: 10 } } },
          y: { beginAtZero: true, grid, ticks: { precision: 0 } }
        },
        plugins: { datalabels: datalabels(horizontal) },
        onClick: onClick ? (e, els, chart) => { if (els.length) onClick(chart.$keys[els[0].index]); } : undefined,
        onHover: onClick ? (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } : undefined
      }
    });
  }

  // wrap x-axis category labels onto multiple lines (at word breaks only, never mid-word)
  function wrapXLabels(chart) {
    if (chart.options.indexAxis === "y" || !chart.$rawLabels) return false;
    const n = chart.$rawLabels.length || 1;
    const area = chart.chartArea;
    const plotW = area ? area.right - area.left : chart.width - 50;
    const slot = Math.max(plotW / n - 10, 30);
    const split = l => String(Array.isArray(l) ? l.join(" ") : l).split(/\s+/);
    const ctx = chart.ctx;
    // shrink the font (down to 7px) if the longest single word would not fit its slot
    let size = 10;
    const longest = (sz) => { ctx.save(); ctx.font = sz + "px sans-serif"; const m = Math.max(...chart.$rawLabels.flatMap(split).map(w => ctx.measureText(w).width)); ctx.restore(); return m; };
    while (size > 7 && longest(size) > slot) size--;
    chart.options.scales.x.ticks.font.size = size;
    ctx.save(); ctx.font = size + "px sans-serif";
    const wrapped = chart.$rawLabels.map(l => {
      const lines = []; let cur = "";
      for (const w of split(l)) {
        if (cur && ctx.measureText(cur + " " + w).width > slot) { lines.push(cur); cur = w; }
        else cur = cur ? cur + " " + w : w;
      }
      if (cur) lines.push(cur);
      return lines;
    });
    ctx.restore();
    const changed = JSON.stringify(wrapped) !== JSON.stringify(chart.data.labels);
    chart.data.labels = wrapped;
    return changed;
  }

  function update(chart, keys, values, labelFn = k => k) {
    chart.$keys = keys;
    chart.$rawLabels = keys.map(labelFn);
    chart.data.labels = chart.$rawLabels;
    wrapXLabels(chart);
    chart.data.datasets[0].data = values;
    chart.update();
  }

  function buildCharts() {
    const C = S.charts;
    C.ship = barChart("c-ship");
    C.wh = barChart("c-wh", { onClick: v => setFilter("whDeliveryStatus", v, true) });
    C.milestone = barChart("c-milestone", { horizontal: true });
    C.fin = barChart("c-fin", { horizontal: true, onClick: v => setFilter("finalPaymentStatus", v, true) });
    C.progress = barChart("c-progress", { onClick: v => setFilter("progress", v, true) });
    C.delay = barChart("c-delay");
    C.vendor = barChart("c-vendor", { horizontal: true, onClick: v => setFilter("supplier", v, true) });
    C.vendor.options.plugins.datalabels.formatter = v => Math.round(v) + "%";
    C.vendor.options.scales.x.ticks.precision = undefined;
    C.vendor.options.scales.x.ticks.callback = v => v + "%";
    C.vendor.options.scales.x.min = 0; C.vendor.options.scales.x.max = 100;
    C.vendor.options.scales.x.title = { display: true, text: "", font: { size: 9.5 } };

    C.dues = new Chart(document.getElementById("c-dues"), {
      type: "pie",
      data: { labels: ["Due Now Paid", "Due Now Not Paid", "Due Later Paid", "Due Later Not Paid"], datasets: [{ data: [], backgroundColor: pieGradient, borderColor: "#fff", borderWidth: 2, hoverOffset: 8 }] },
      options: {
        maintainAspectRatio: false,
        layout: { padding: 8 },
        plugins: {
          legend: { display: true, position: "right", labels: { boxWidth: 9, boxHeight: 9, usePointStyle: true, padding: 12, font: { size: 11 } } },
          datalabels: { color: c => [1, 3].includes(c.dataIndex) ? "#7a2a22" : "#fff", font: { weight: "bold", size: 13 }, formatter: v => v || "" }
        }
      }
    });
  }

  /* ---------- Render ---------- */
  function render() {
    const rows = rowsFiltered();
    const C = S.charts;

    // Budget vs filtered Gross Amount
    const spent = rows.reduce((a, r) => a + r.grossAmount, 0);
    const br = $("#budgetRemaining");
    br.classList.toggle("over", spent > S.budget);
    br.textContent = spent > S.budget ? `⚠️ Budget Exceeded by ${money0(spent - S.budget)}` : `🎯 Budget Remaining ${money0(S.budget - spent)}`;

    // KPIs
    const fin = countBy(rows, r => r.finalPaymentStatus);
    $("#k-total").textContent = int(rows.length);
    $("#k-qty").textContent = int(rows.reduce((a, r) => a + r.quantity, 0));
    $("#k-booked").textContent = int(rows.filter(r => r.shippingBooked).length);
    $("#k-paid").textContent = int(fin.paid || 0);
    $("#k-approved").textContent = int(fin.approved || 0);
    $("#k-pending").textContent = int(fin.pending || 0);

    const ship = countBy(rows, r => r.shippingStatus);
    const shipKeys = ["Shipped", "Need to Communicate", "In Production", "Today"];
    update(C.ship, shipKeys, shipKeys.map(k => ship[k] || 0), k => ({ "Need to Communicate": ["🔴 Need to Communicate"], "In Production": ["🔵 In Production"] }[k] || withEmoji(k)));

    const wh = countBy(rows, r => r.whDeliveryStatus);
    const whKeys = ["Delivered", "Very Late", "Late", "In Transit", "Today"];
    update(C.wh, whKeys, whKeys.map(k => wh[k] || 0), k => ({ "Very Late": ["🔴 Very Late"], "In Transit": ["🔵 In Transit"] }[k] || withEmoji(k)));

    const ms = countBy(rows, r => r.prepayMilestoneNet);
    const msKeys = S.milestones;
    update(C.milestone, msKeys, msKeys.map(k => ms[k] || 0));

    const finKeys = ["cancelled", "pending", "approved", "paid"];
    update(C.fin, finKeys, finKeys.map(k => fin[k] || 0));

    const pr = countBy(rows, r => r.progress);
    const prKeys = ["Not Started", "In Progress", "Complete"];
    update(C.progress, prKeys, prKeys.map(k => pr[k] || 0), withEmoji);

    const delivered = rows.filter(r => r.actualWhReceivingDate);
    const d = r => r.totalDaysDelayedFromInitialDate;
    update(C.delay, ["1-5", "6-10", "11-15", "15+"], [
      delivered.filter(r => d(r) >= 1 && d(r) <= 5).length,
      delivered.filter(r => d(r) >= 6 && d(r) <= 10).length,
      delivered.filter(r => d(r) >= 11 && d(r) <= 15).length,
      delivered.filter(r => d(r) > 15).length
    ], k => k + " Days");

    C.dues.data.datasets[0].data = [
      rows.filter(r => r.dueNow > 0 && r.dueNowPaid).length,
      rows.filter(r => r.dueNow > 0 && !r.dueNowPaid).length,
      rows.filter(r => r.dueLater > 0 && r.dueLaterPaid).length,
      rows.filter(r => r.dueLater > 0 && !r.dueLaterPaid).length
    ];
    C.dues.update();

    // Vendor Reality Check: on-time % per supplier = shipped on/before initial ETD (day diff <= 0) / total shipped POs
    const g = {};
    rows.filter(r => r.actualVendorShipByDate).forEach(r => {
      (g[r.supplier] = g[r.supplier] || []).push(r.vendorShippingDayDifference);
    });
    const vKeys = Object.keys(g).sort();
    update(C.vendor, vKeys, vKeys.map(k => Math.round(g[k].filter(d => d <= 0).length / g[k].length * 100)));

    renderTable(rows);
  }

  function cell(r, c) {
    const v = r[c.key];
    switch (c.type) {
      case "date": return v ? xlDate(v) : "-";
      case "money": return money(v || 0);
      case "int": return int(v);
      case "int0":
        if (c.key === "totalDaysDelayedFromInitialDate" && (v ?? 0) < 0) return "No delay";
        return String(v ?? 0);
      case "bool": return v ? "TRUE" : "FALSE";
      case "status": return v ? esc(withEmoji(v)) : "-";
      default: return v === "" || v == null ? "-" : esc(v);
    }
  }
  function renderTable(rows) {
    const head = `<thead><tr>${COLS.map(c => `<th>${c.label}</th>`).join("")}</tr></thead>`;
    const body = rows.length
      ? rows.map(r => `<tr>${COLS.map(c => `<td class="${["money", "int", "int0"].includes(c.type) ? "r" : c.type === "bool" || c.type === "date" ? "c" : ""}">${cell(r, c)}</td>`).join("")}</tr>`).join("")
      : `<tr><td colspan="${COLS.length}" class="empty">No data found</td></tr>`;
    $("#table").innerHTML = head + `<tbody>${body}</tbody>`;
  }

  /* ---------- Filters ---------- */
  const SELECTS = ["f-sku", "f-supplier", "f-method", "f-pay", "f-wh", "f-vendor", "f-po", "f-progress"];
  const ORDER = {
    whDeliveryStatus: ["Delivered", "In Transit", "Today", "Late", "Very Late"],
    finalPaymentStatus: ["paid", "approved", "pending", "cancelled"],
    progress: ["Not Started", "In Progress", "Complete"]
  };
  function buildFilters() {
    SELECTS.forEach(id => {
      const s = document.getElementById(id), key = s.dataset.key;
      let vals = [...new Set(S.rows.map(r => r[key]).filter(Boolean))];
      vals = ORDER[key] ? ORDER[key].filter(v => vals.includes(v)) : vals.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      s.innerHTML = `<option value=""></option>` + vals.map(v => `<option value="${esc(v)}">${esc(withEmoji(v))}</option>`).join("");
      s.addEventListener("change", () => setFilter(key, s.value));
    });
    $("#f-start").addEventListener("change", e => setFilter("start", e.target.value));
    $("#f-end").addEventListener("change", e => setFilter("end", e.target.value));
    $("#clearAll").addEventListener("click", () => { S.filters = {}; syncControls(); render(); });
  }
  function syncControls() {
    SELECTS.forEach(id => {
      const s = document.getElementById(id), v = S.filters[s.dataset.key] || "";
      s.value = v; s.classList.toggle("active", !!v);
    });
    ["start", "end"].forEach(k => {
      const i = document.getElementById("f-" + k);
      i.value = S.filters[k] || ""; i.classList.toggle("active", !!S.filters[k]);
    });
  }

  /* ---------- Init ---------- */
  async function init() {
    try {
      const res = await fetch("data.json", { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      S.rows = data.rows; S.budget = data.meta.defaultBudget || 0;
    } catch (e) {
      $("#loader").innerHTML = `Could not load data.json. Browsers block reading it from a file opened directly from disk.<br>
        Serve the folder instead, e.g. <code>npx serve</code>, <code>python -m http.server</code>, or VS Code Live Server.`;
      return;
    }
    const mc = countBy(S.rows, r => r.prepayMilestoneNet);
    S.milestones = Object.keys(mc).sort((a, b) => mc[b] - mc[a]);

    const bi = $("#budgetInput");
    bi.value = money0(S.budget);
    bi.addEventListener("focus", () => { bi.value = S.budget; });
    bi.addEventListener("input", () => { S.budget = Number(bi.value.replace(/[^0-9.]/g, "")) || 0; render(); });
    bi.addEventListener("blur", () => { bi.value = money0(S.budget); });

    $("#loader").hidden = true; $("#page").hidden = false;
    buildFilters(); buildCharts(); render();
  }
  init();
})();
