const fs = require("fs");
const path = require("path");
const { guideCss, explanationScript } = require("./sentiment_explanations");
const { seriesMarkerCss } = require("./series_marker");
const { movingAverageScript, movingAverageControls, movingAverageCss } = require("./point_moving_average");
const explanationMethods = require("./sentiment_methodology.json");

const ROOT = path.resolve(__dirname, "..");
const OUTPUT = path.join(ROOT, "outputs", "growth_indices_dashboard.html");
const DATA_FILE = path.join(ROOT, "work", "retail_sentiment_data.json");
const INDEX_DATA_FILE = path.join(ROOT, "work", "retail_index_metrics.json");

function stripExisting(html) {
  return html
    .replace(/\s*<section class="module-shell" id="retail-sentiment">[\s\S]*?<\/section>/g, "")
    .replace(/\s*<style id="retail-sentiment-style">[\s\S]*?<\/style>/g, "")
    .replace(/\s*<script id="retail-sentiment-script">[\s\S]*?<\/script>/g, "")
    .replace(/\s*<a href="#retail-sentiment"[^>]*>情绪-散户<\/a>/g, "");
}

const css = `
  <style id="retail-sentiment-style">
    ${guideCss("retail-sentiment")}
    ${movingAverageCss("retail-sentiment")}
    #retailSentimentChart { height: 540px; width: 100%; }
    #retailSeriesControls { display: flex; flex-wrap: wrap; gap: 8px 18px; padding: 10px 16px 0; }
    #retailSeriesControls button { display: inline-flex; align-items: center; gap: 6px; padding: 4px 0;
      border: 0; background: transparent; color: #8fa5bf; font-size: 12px; cursor: pointer; }
    #retailSeriesControls button:hover { color: #eaf4f2; background: transparent; }
    #retailSeriesControls button[aria-pressed="false"] { opacity: .4; }
    ${seriesMarkerCss(".retail-series-mark")}
    @media (max-width: 980px) {
      #retailSentimentChart { height: 470px; }
    }
  </style>
`;

const moduleHtml = `
  <section class="module-shell" id="retail-sentiment">
    <div class="module-head">
      <div>
        <div class="module-kicker">Module 02 / Retail Sentiment</div>
        <h2>情绪-散户</h2>
        <p>观察交易热度与融资参与程度；数据包含各类投资者，并非只统计散户。</p>
      </div>
      <div class="module-status" id="retailDataStatus"></div>
    </div>

    <article class="valuation-panel">
      <div class="panel-head">
        <div>
          <div class="panel-title">交易热度</div>
          <div class="panel-subtitle" id="retailMetricSubtitle">沪深两市与三个指数成交额，周频展示</div>
        </div>
        <div class="range-tabs" id="retailRangeTabs">
          <button class="range-tab" data-years="1">1年</button>
          <button class="range-tab" data-years="3">3年</button>
          <button class="range-tab" data-years="5">5年</button>
          <button class="range-tab active" data-years="10">10年</button>
          <button class="range-tab" data-years="20">20年</button>
          <button class="range-tab" data-years="0">全部</button>
        </div>
      </div>
      <div id="retailSeriesControls" role="group" aria-label="选择对照曲线">
        <button type="button" data-series="沪深两市" aria-pressed="true" style="--series-color:#f5c96a"><span class="retail-series-mark"></span>沪深两市</button>
        <button type="button" data-series="创业板指" aria-pressed="true" style="--series-color:#ef7180"><span class="retail-series-mark"></span>创业板指</button>
        <button type="button" data-series="科创50" aria-pressed="true" style="--series-color:#8bd6a3"><span class="retail-series-mark"></span>科创50</button>
        <button type="button" data-series="科创综指" aria-pressed="true" style="--series-color:#43d6cf"><span class="retail-series-mark"></span>科创综指</button>
      </div>
      <div class="metric-tabs" id="retailMetricTabs">
        <button class="metric-tab active" data-metric="amount">成交额</button>
        <button class="metric-tab" data-metric="volume">成交量</button>
        <button class="metric-tab" data-metric="turnover">换手率</button>
        <button class="metric-tab" data-metric="marginBalance">融资余额</button>
        <button class="metric-tab" data-metric="marginFloatRatio">融资余额/流通市值</button>
      </div>
      ${movingAverageControls("retail")}
      <div class="metric-note">
        <span class="metric-reading" id="retailLatestReading"></span>
      </div>
      <div id="retailSentimentChart"></div>
    </article>

    <div class="valuation-foot">
      <details class="metric-method">
        <summary>指标含义、统计口径与数据来源</summary>
        <div class="metric-guide" id="retailMetricGuide" aria-live="polite"></div>
        <div id="retailMethodology"></div>
      </details>
    </div>
  </section>
`;

const script = `
  <script id="retail-sentiment-script">
  (() => {
    const retailData = __RETAIL_DATA__;
    const indexData = __INDEX_DATA__;
    const weeklyData = __WEEKLY_DATA__;
    const market = { name: "沪深两市", rows: retailData.series, color: "#f5c96a" };
    const indices = [
      { name: "创业板指", rows: DATA.sh, color: COLORS.sh },
      { name: "科创50", rows: DATA.k50, color: COLORS.k50 },
      { name: "科创综指", rows: DATA.sz, color: COLORS.sz }
    ];
    const indexMetrics = [
      { name: "创业板指", rows: indexData.sh, color: COLORS.sh },
      { name: "科创50", rows: indexData.k50, color: COLORS.k50 },
      { name: "科创综指", rows: indexData.sz, color: COLORS.sz }
    ];
    const fmt = (value, digits = 1) => Number.isFinite(value)
      ? Number(value).toLocaleString("zh-CN", { minimumFractionDigits: digits, maximumFractionDigits: digits })
      : "--";
    const weeklySources = field => [
      { ...market, rows: weeklyData.market, field },
      ...indices.map((item, i) => ({ ...item, rows: weeklyData[["sh", "k50", "sz"][i]], field }))
    ];
    const metrics = {
      amount: {
        unit: "亿元", digits: 0,
        subtitle: "沪深两市与三个指数成交额，周内交易日日均值",
        sources: weeklySources("amount")
      },
      volume: {
        unit: "亿手", digits: 2,
        subtitle: "两市宽基代理与三个指数成交量，周内交易日日均值",
        sources: weeklySources("volume")
      },
      turnover: {
        unit: "%", digits: 2,
        subtitle: "沪深两市与三个指数换手率，先逐日计算再取周内日均值",
        sources: weeklySources("turnover")
      },
      marginBalance: {
        unit: "亿元", digits: 0,
        subtitle: "沪深两市与三个指数成分股融资余额",
        sources: [{ ...market, field: "marginBalance" }, ...indexMetrics.map(item => ({ ...item, field: "marginBalance" }))]
      },
      marginFloatRatio: {
        unit: "%", digits: 2,
        subtitle: "沪深两市与三个指数的融资余额/流通市值",
        sources: [{ ...market, field: "marginFloatRatio" }, ...indexMetrics.map(item => ({ ...item, field: "marginFloatRatio" }))]
      }
    };
    ${explanationScript(["amount", "volume", "turnover", "marginBalance", "marginFloatRatio"], "retail", explanationMethods)}
    ${movingAverageScript()}

    let activeMetric = "amount";
    let activeYears = 10;
    let activeAverage = 1;
    const averageMetrics = new Set(["amount", "volume", "turnover"]);
    const selectedSeries = new Set(["沪深两市", "创业板指", "科创50", "科创综指"]);
    const chart = echarts.init(document.getElementById("retailSentimentChart"), null, { renderer: "canvas" });
    document.getElementById("retailDataStatus").textContent =
      "市场数据 " + retailData.series[0].date + " 起 / 指数按实际起点显示";

    function renderChart({ resetZoom = false } = {}) {
      const cfg = metrics[activeMetric];
      const supportsAverage = averageMetrics.has(activeMetric);
      const effectiveAverage = supportsAverage ? activeAverage : 1;
      const averageLabel = effectiveAverage === 1 ? "原数据" : effectiveAverage + "点均线";
      const averageControls = document.getElementById("retailAverageModes");
      averageControls.hidden = !supportsAverage;
      averageControls.querySelectorAll("[data-average]").forEach(button => {
        const selected = Number(button.dataset.average) === activeAverage;
        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
      });
      const previousZoom = resetZoom ? null : chart.getOption()?.dataZoom?.[0];
      const zoomStart = previousZoom?.start ?? 0;
      const zoomEnd = previousZoom?.end ?? 100;
      const end = new Date(retailData.series[retailData.series.length - 1].date + "T00:00:00Z");
      const cutoff = new Date(end);
      if (activeYears) cutoff.setUTCFullYear(cutoff.getUTCFullYear() - activeYears);
      const minDate = activeYears ? cutoff.toISOString().slice(0, 10) : "";
      const axisStart = minDate || "2005-01-01";
      const series = cfg.sources.filter(source => selectedSeries.has(source.name)).map(source => ({
        name: source.name,
        type: "line",
        data: pointMovingAverage(source.rows.map(row => [row.date, row[source.field]]), effectiveAverage)
          .filter(point => point[0] >= minDate),
        showSymbol: false,
        sampling: "lttb",
        lineStyle: { width: 2, color: source.color },
        itemStyle: { color: source.color }
      }));
      const dates = series.flatMap(item => item.data.filter(point => Number.isFinite(point[1])).map(point => point[0]));
      dates.sort();
      document.getElementById("retailMetricSubtitle").textContent = cfg.subtitle;
      renderExplanation("retail", activeMetric);
      document.getElementById("retailLatestReading").textContent =
        dates.length ? "时间轴 " + axisStart + " 起；可用数据 " + dates[0] + " 至 " + dates[dates.length - 1] : "暂无数据";
      chart.setOption({
        animation: false,
        backgroundColor: "transparent",
        grid: { left: 72, right: 28, top: 26, bottom: 64 },
        legend: { show: false },
        tooltip: {
          trigger: "axis", axisPointer: { type: "cross" },
          backgroundColor: "rgba(8,20,22,.96)", borderColor: "#3c625f",
          textStyle: { color: "#eaf4f2" },
          formatter(params) {
            const lines = params.map(item => item.marker + item.seriesName + "：<b>" +
              fmt(item.value[1], cfg.digits) + (Number.isFinite(item.value[1]) ? cfg.unit : "") + "</b>");
            const sample = supportsAverage && cfg.sources[0].rows.find(row => row.date === params[0]?.value?.[0]);
            const period = sample ? "<br>采样周：" + sample.periodStart + " 至 " + sample.date + "（" + sample.tradingDays + "个交易日）" : "";
            return "<b>" + (params[0]?.axisValueLabel || "") + "</b> · " + (supportsAverage ? "周内日均 · " : "") + averageLabel + period + "<br>" + lines.join("<br>");
          }
        },
        xAxis: {
          type: "time", min: axisStart, max: retailData.series[retailData.series.length - 1].date,
          axisLine: { lineStyle: { color: "#344760" } },
          axisLabel: { color: "#789b98", hideOverlap: true }, splitLine: { show: false }
        },
        yAxis: {
          type: "value", scale: activeMetric !== "amount", min: activeMetric === "amount" ? 0 : undefined,
          axisLabel: { color: "#789b98", formatter(value) {
            return cfg.unit === "亿元" && value >= 10000
              ? fmt(value / 10000, 1) + "万亿元"
              : fmt(value, cfg.digits) + cfg.unit;
          } },
          splitLine: { lineStyle: { color: "#1b3737" } }
        },
        dataZoom: [
          { type: "slider", brushSelect: false, bottom: 12, height: 22, start: zoomStart, end: zoomEnd,
            borderColor: "#35545a", backgroundColor: "#0e2022",
            fillerColor: "rgba(246,200,95,.18)", handleStyle: { color: "#f5c96a" },
            textStyle: { color: "#8fa5bf" } }
        ],
        series
      }, true);
    }

    document.querySelectorAll("#retailAverageModes [data-average]").forEach(button => {
      button.addEventListener("click", () => {
        activeAverage = Number(button.dataset.average);
        renderChart();
      });
    });
    document.querySelectorAll("#retailMetricTabs [data-metric]").forEach(button => {
      button.addEventListener("click", () => {
        activeMetric = button.dataset.metric;
        document.querySelectorAll("#retailMetricTabs [data-metric]").forEach(item => item.classList.remove("active"));
        button.classList.add("active");
        renderChart();
      });
    });
    document.querySelectorAll("#retailSeriesControls [data-series]").forEach(button => {
      button.addEventListener("click", () => {
        const name = button.dataset.series;
        if (selectedSeries.has(name)) {
          if (selectedSeries.size === 1) return;
          selectedSeries.delete(name);
        } else {
          selectedSeries.add(name);
        }
        button.setAttribute("aria-pressed", selectedSeries.has(name) ? "true" : "false");
        renderChart();
      });
    });
    document.querySelectorAll("#retailRangeTabs [data-years]").forEach(button => {
      button.addEventListener("click", () => {
        activeYears = Number(button.dataset.years);
        document.querySelectorAll("#retailRangeTabs [data-years]").forEach(item => item.classList.remove("active"));
        button.classList.add("active");
        renderChart({ resetZoom: true });
      });
    });

    window.addEventListener("resize", () => chart.resize());
    renderChart();
  })();
  </script>
`;

if (!fs.existsSync(DATA_FILE)) throw new Error("Missing retail_sentiment_data.json.");
if (!fs.existsSync(INDEX_DATA_FILE)) throw new Error("Missing retail_index_metrics.json.");
const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
const indexData = JSON.parse(fs.readFileSync(INDEX_DATA_FILE, "utf8"));
let html = stripExisting(fs.readFileSync(OUTPUT, "utf8"));
html = html.replace(
  '<a href="#valuation">估值</a>',
  '<a href="#valuation">估值</a><a href="#retail-sentiment">情绪-散户</a>'
);

function insertBeforeLast(source, marker, content) {
  const index = source.lastIndexOf(marker);
  if (index === -1) throw new Error(`Marker not found: ${marker}`);
  return source.slice(0, index) + content + source.slice(index);
}

const retailScript = script.replace("__RETAIL_DATA__", JSON.stringify(data))
  .replace("__INDEX_DATA__", JSON.stringify(indexData))
  .replace("__WEEKLY_DATA__", fs.readFileSync(path.join(ROOT, "work", "retail_weekly_averages.json"), "utf8"));
html = insertBeforeLast(html, "</head>", css + "\n");
html = insertBeforeLast(html, "</main>", moduleHtml + "\n");
html = insertBeforeLast(html, "</body>", retailScript + "\n");
fs.writeFileSync(OUTPUT, html, "utf8");
console.log(JSON.stringify({ output: OUTPUT, bytes: fs.statSync(OUTPUT).size }, null, 2));
