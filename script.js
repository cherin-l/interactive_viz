// ---------------------------------------------------------------
// prep_data.py -> (week, hour, minutes, plays, artists)
// script.js: week -> ring, hour -> piece of ring, artist / minutes -> color
//
// input: data/listening_bins.json
// Shape:
//   { meta: { weeks, weekStarts: ["2019-11-18", ...], artists: [...] },
//     bins: [ { week, hour, minutes, plays, artist }, ... ] }
//
// Each bin is one hour-of-day within one week. Try to make it look like a CD?
// ---------------------------------------------------------------

async function loadData() {
  return d3.json("data/listening_bins.json");
}

// ---------------------------------------------------------------
// scale: map input range to output range
// hours (0-24) -> angles (2 pi)
// weeks -> radii from center
// ---------------------------------------------------------------

// what button is clicked: "artist", "intensity"
let mode = "artist";
let selected = null;

let meta, data, g, arc, artistColor, intensityColor, featureScales, featureCoverage;
let ringScale, ringHeight, ringLabelG, currentRing;

// time scrubber state: number of weeks currently shown
let shown;
let playTimer = null;
let sleepLikely;

// 680 x 680 square
const size = 680;
const center = size / 2;
// CD inner hole
const innerR = 50;
// room for hour labels / icons around the outside
const outerR = size / 2 - 52;

// hour -> angle
const angleScale = d3.scaleLinear().domain([0, 24]).range([0, 2 * Math.PI]);

const OTHER_COLOR = "#5b566b";
const NO_DATA_COLOR = "#2b2838"; // empty bins
const BG_COLOR = "#14121c";    

// ---------------------------------------------------------------
// color, draw: rings (weeks) + arc pieces (hours)
// payload is listening_bins.json
// ---------------------------------------------------------------

// no listening hours: asleep or not listening, put listening hour slices on top to show "no data"
function drawEmptyCells() {
  const cells = d3.cross(d3.range(meta.weeks), d3.range(24))
    .map(([week, hour]) => ({ week, hour }));
  g.selectAll("path.empty")
    .data(cells)
    .join("path")
    .attr("class", "empty")
    .attr("d", arc)
    .attr("fill", NO_DATA_COLOR)
    .attr("opacity", 0.5)
    .on("mousemove", showEmptyTooltip)
    .on("mouseleave", hideTooltip);
}

function showEmptyTooltip(event, d) {
  if (d.week >= shown) return;
  tooltip
    .style("opacity", 1)
    .style("left", event.clientX + 14 + "px")
    .style("top", event.clientY + 14 + "px")
    .html(`<strong>Week of ${fmtDate(meta.weekStarts[d.week])}</strong><br>
           ${fmtHour(d.hour)} to ${fmtHour((d.hour + 1) % 24)}<br>` +
           (isSleepHour(d.hour) ? "No listening - likely sleeping." : "No listening."));
}

// consecutive non listening hours is probably sleep
function findQuietWindow(len = 7) {
  const byHour = d3.rollup(data, v => d3.sum(v, d => d.minutes), d => d.hour);
  let best = { start: 0, total: Infinity };
  for (let s = 0; s < 24; s++) {
    let t = 0;
    for (let i = 0; i < len; i++) t += byHour.get((s + i) % 24) || 0;
    if (t < best.total) best = { start: s, total: t };
  }
  return { start: best.start, len };
}

function isSleepHour(h) {
  return ((h - sleepLikely.start + 24) % 24) < sleepLikely.len;
}

function drawSleepBand() {
  const { start, len } = findQuietWindow(7);
  g.append("path")
    .attr("class", "sleep-band")
    .attr("d", d3.arc()
      .innerRadius(innerR).outerRadius(outerR)
      .startAngle(angleScale(start)).endAngle(angleScale(start + len))())
    .attr("fill", "#ffffff").attr("fill-opacity", 0.06)
    .style("pointer-events", "none");
}

function init(payload) {
  meta = payload.meta;
  data = payload.bins;
  shown = meta.weeks; // start with everything visible

  // week number -> radius (week 0 in center)
  ringScale = d3.scaleLinear().domain([0, meta.weeks]).range([innerR, outerR]);
  ringHeight = (outerR - innerR) / meta.weeks;

  // input row, radius from week, angle from hour
  arc = d3.arc()
    .innerRadius(d => ringScale(d.week) + 0.5)
    .outerRadius(d => ringScale(d.week) + ringHeight - 0.5)
    .startAngle(d => angleScale(d.hour))
    .endAngle(d => angleScale(d.hour + 1))
    .padAngle(0.004);

  // each artist diff color; "Other" is gray
  const named = meta.artists.filter(a => a !== "Other");
  artistColor = d3.scaleOrdinal()
    .domain(named)
    .range(d3.schemeObservable10.slice(0, named.length))
    .unknown(OTHER_COLOR);

  // intensity: sqrt scale to space colors
  // max is 98% "Color brightness shows minutes listened. The brightest shade means the top 2% of hours or more."
  const sorted = data.map(d => d.minutes).sort(d3.ascending);
  intensityColor = d3.scaleSequentialSqrt(d3.interpolateMagma)
    .domain([0, d3.quantile(sorted, 0.98)])
    .clamp(true);

  // add more buttons? genre, bpm
  const withFeatures = data.filter(d => d.energy != null).length;
  featureCoverage = withFeatures / data.length;

  const svg = d3.select("#chart").append("svg")
    .attr("viewBox", `0 0 ${size} ${size}`);
  g = svg.append("g").attr("transform", `translate(${center},${center})`);

  sleepLikely = findQuietWindow(7);

  drawEmptyCells();
  draw();
  drawHourLabels();
  drawRingLabels();
  drawCenterNote();
  setupScrubber();
  drawLegend();
  drawSleepBand();
  updateHint();
  updateTakeaway();
}

// ---------------------------------------------------------------
// (1) hour labels: every 3 hours, big and bold at 12am / 6am / 12pm / 6pm
// ---------------------------------------------------------------

const HOUR_MARKS = [
  { h: 0,  major: true, icon: "🌙" },  // night
  { h: 3 },
  { h: 6,  major: true },
  { h: 9 },
  { h: 12, major: true, icon: "☀️" },  // day
  { h: 15 },
  { h: 18, major: true },
  { h: 21 },
];

function drawHourLabels() {
  const labels = g.append("g")
    .attr("class", "hour-labels")
    .style("pointer-events", "none");

  HOUR_MARKS.forEach(({ h, major, icon }) => {
    const a = angleScale(h) - Math.PI / 2;
    const at = r => [Math.cos(a) * r, Math.sin(a) * r];

    // short tick just outside the ring for the 3-hour marks
    const [x1, y1] = at(major ? innerR : outerR);
    const [x2, y2] = at(outerR + (major ? 6 : 5));
    labels.append("line")
      .attr("x1", x1).attr("y1", y1).attr("x2", x2).attr("y2", y2)
      .attr("stroke", "#ffffff")
      .attr("stroke-opacity", major ? 0.25 : 0.4)
      .attr("stroke-dasharray", major ? "2 3" : null);

    const [tx, ty] = at(outerR + (major ? 20 : 16));
    labels.append("text")
      .attr("x", tx).attr("y", ty)
      .attr("fill", major ? "#e4e0ee" : "#9a94a8")
      .attr("font-size", major ? 15 : 12)
      .attr("font-weight", major ? 700 : 400)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .text(fmtHour(h));

    if (icon) {
      const [ix, iy] = at(outerR + 40);
      labels.append("text")
        .attr("x", ix).attr("y", iy)
        .attr("font-size", 16)
        .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
        .text(icon);
    }
  });
}

// ---------------------------------------------------------------
// (3) ring labels + note in the CD hole 
// ---------------------------------------------------------------

function fmtMonth(iso) {
  return d3.timeFormat("%b %Y")(d3.timeParse("%Y-%m-%d")(iso));
}

function drawRingLabels() {
  ringLabelG = g.append("g")
    .attr("class", "ring-labels")
    .style("pointer-events", "none");

  const k = Math.min(5, meta.weeks);
  const idx = d3.range(k).map(i => Math.round(i * (meta.weeks - 1) / Math.max(k - 1, 1)));
  [...new Set(idx)].forEach(w => {
    const r = ringScale(w) + ringHeight / 2;
    ringLabelG.append("text")
      .datum(w)
      .attr("class", "ring-label")
      .attr("x", 6).attr("y", -r)
      .attr("dominant-baseline", "middle")
      .attr("font-size", 10).attr("font-weight", 600)
      .attr("fill", "#ffffff")
      .attr("stroke", BG_COLOR).attr("stroke-width", 3)
      .attr("paint-order", "stroke").attr("stroke-linejoin", "round")
      .text(fmtMonth(meta.weekStarts[w]));
  });

  // white marker showing the outer edge of the latest ring (moves with the scrubber)
  currentRing = g.append("circle")
    .attr("class", "current-ring")
    .attr("fill", "none")
    .attr("stroke", "#ffffff").attr("stroke-opacity", 0.5)
    .attr("stroke-width", 1)
    .attr("r", ringScale(shown))
    .style("pointer-events", "none");
}

function drawCenterNote() {
  const note = g.append("g")
    .style("pointer-events", "none")
    .attr("text-anchor", "middle")
    .attr("fill", "#9a94a8")
    .attr("font-size", 10);
  note.append("text").attr("y", -5).text("inner = older");
  note.append("text").attr("y", 9).text("outer = newer");
}

// ---------------------------------------------------------------
// make shapes and update them
// d = bin
// ---------------------------------------------------------------

function colorFor(d) {
  if (mode === "artist") return artistColor(d.artist);
  if (mode === "intensity") return intensityColor(d.minutes);
  const v = d[mode];
  return v == null || !featureScales[mode] ? NO_DATA_COLOR : featureScales[mode](v);
}
draw
// hidden weeks (past the scrubber) are invisible;
// color for only selected artist
function opacityFor(d) {
  if (d.week >= shown) return 0;
  if (mode === "artist" && selected && d.artist !== selected) return 0.12;
  return 1;
}

function draw() {
  g.selectAll("path.slice")
    .data(data)
    .join("path")
    .attr("class", "slice")
    .attr("d", arc)
    .attr("fill", colorFor)
    .attr("opacity", opacityFor)
    .style("pointer-events", d => (d.week < shown ? null : "none"))
    .on("mousemove", showTooltip)
    .on("mouseleave", hideTooltip);
}

function update() {
  g.selectAll("path.slice")
    .transition("fill").duration(500)
    .attr("fill", colorFor);
  g.selectAll("path.slice")
    .transition("reveal").duration(500)
    .attr("opacity", opacityFor);
  drawLegend();
  updateHint();
  updateTakeaway();
}

// ---------------------------------------------------------------
// time scrubber: slider + play button reveal rings week by week
// ---------------------------------------------------------------

function setupScrubber() {
  const slider = document.getElementById("week-slider");
  slider.max = meta.weeks;
  slider.value = shown;

// how many weeks are shown, changes opacity of ring
  slider.addEventListener("input", e => {
    stopPlay();
    setShown(+e.target.value, false);
  });
  document.getElementById("play-btn").addEventListener("click", togglePlay);

  setShown(shown, false);
}

function setShown(n, animate = true) {
  shown = Math.max(1, Math.min(meta.weeks, n));

  document.getElementById("week-slider").value = shown;
  document.getElementById("week-readout").textContent =
    `Through week of ${fmtDate(meta.weekStarts[shown - 1])} (${shown}/${meta.weeks})`;

  g.selectAll("path.slice")
    .style("pointer-events", d => (d.week < shown ? null : "none"))
    .transition("reveal").duration(animate ? 150 : 0)
    .attr("opacity", opacityFor);
    
    g.selectAll("path.empty").attr("opacity", d => (d.week < shown ? 0.5 : 0));

  ringLabelG.selectAll("text").attr("opacity", w => (w < shown ? 1 : 0.2));
  currentRing.attr("r", ringScale(shown));

  hideTooltip();
  updateTakeaway();
}

function togglePlay() {
  if (playTimer) { stopPlay(); return; }
  if (shown >= meta.weeks) setShown(1, false); // restart from the beginning
  document.getElementById("play-btn").textContent = "❚❚ Pause";
  playTimer = d3.interval(() => {
    if (shown >= meta.weeks) { stopPlay(); return; }
    setShown(shown + 1);
  }, 140);
}

function stopPlay() {
  if (playTimer) { playTimer.stop(); playTimer = null; }
  const btn = document.getElementById("play-btn");
  if (btn) btn.textContent = "▶ Play";
}

// ---------------------------------------------------------------
// (5) takeaway: one sentence per mode, from the data
// that is currently visible
// ---------------------------------------------------------------

function takeawayText() {
  const vis = data.filter(d => d.week < shown);
  if (!vis.length) return "";

  if (mode === "artist") {
    if (selected) {
      const mine = vis.filter(d => d.artist === selected);
      if (!mine.length) return `${selected} isn't your top artist in any hour in this range.`;
      const byHour = d3.rollups(mine, v => v.length, d => d.hour);
      const [peakHour] = d3.greatest(byHour, e => e[1]);
      return `${selected} was your top artist in ${mine.length} listening hours, most often around ${fmtHour(peakHour)}.`;
    }
    const counts = d3.rollups(vis.filter(d => d.artist !== "Other"), v => v.length, d => d.artist);
    if (!counts.length) return "";
    const [name, n] = d3.greatest(counts, e => e[1]);
    return `${name} was your top artist in ${Math.round(100 * n / vis.length)}% of listening hours.`;
  }

  if (mode === "intensity") {
    const total = d3.sum(vis, d => d.minutes);
    if (!total) return "";
    const byHour = d3.rollups(vis, v => d3.sum(v, d => d.minutes), d => d.hour);
    const [peakHour, peakMin] = d3.greatest(byHour, e => e[1]);
    const byWeek = d3.rollups(vis, v => d3.sum(v, d => d.minutes), d => d.week);
    const [busyWeek] = d3.greatest(byWeek, e => e[1]);
    return `Listening peaks around ${fmtHour(peakHour)} (${Math.round(100 * peakMin / total)}% of all minutes), and your busiest week started ${fmtDate(meta.weekStarts[busyWeek])}.`;
  }
}

function updateTakeaway() {
  d3.select("#takeaway").text(takeawayText());
}

// ---------------------------------------------------------------
// tooltip, legend
// ---------------------------------------------------------------

const tooltip = d3.select("#tooltip");

function fmtHour(h) {
  if (h === 0) return "12am";
  if (h === 12) return "12pm";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

function fmtDate(iso) {
  return d3.timeFormat("%b %-d, %Y")(d3.timeParse("%Y-%m-%d")(iso));
}

function showTooltip(event, d) {
  const top3 = (d.top_3_artists || [])
    .map((name, i) => `${i + 1}. ${name}`)
    .join("<br>");

  tooltip
    .style("opacity", 1)
    .style("left", event.clientX + 14 + "px")
    .style("top", event.clientY + 14 + "px")
    .html(`<strong>Week of ${fmtDate(meta.weekStarts[d.week])}</strong><br>
           ${fmtHour(d.hour)} to ${fmtHour((d.hour + 1) % 24)}<br>` +
           (top3 ? `<em>Top artists</em><br>${top3}<br>` : "") +
           `${Math.round(d.minutes)} min, ${d.plays} plays` );
}

function hideTooltip() { tooltip.style("opacity", 0); }

function drawLegend() {
  const legend = d3.select("#legend").html("");
  if (mode === "artist") {
    meta.artists.forEach(name => {
      const item = legend.append("div")
        .attr("class", "item clickable" + (selected === name ? " selected" : ""))
        .on("click", () => {
          selected = selected === name ? null : name; // click again to un-isolate
          update();
        });
      item.append("span").attr("class", "swatch")
        .style("background", name === "Other" ? OTHER_COLOR : artistColor(name));
      item.append("span").text(name);
    });
  } else if (mode === "intensity") {
    drawGradient(legend, d3.interpolateMagma, "less", "more");
  } 
}

function drawGradient(legend, interp, lowLabel, highLabel) {
  const stops = d3.range(0, 1.01, 0.1).map(t => interp(t)).join(",");
  legend.append("div").attr("class", "gradient")
    .style("background", `linear-gradient(to right, ${stops})`);
  const labels = legend.append("div").attr("class", "gradient-labels");
  labels.append("span").text(lowLabel);
  labels.append("span").text(highLabel);
}

function drawNoData(legend) {
  const item = legend.append("div").attr("class", "item").style("margin-top", "10px");
  item.append("span").attr("class", "swatch")
    .style("background", NO_DATA_COLOR).style("border", "1px solid #5b566b");
  item.append("span").text("No audio data");
}

function updateHint() {
  const pct = Math.round(featureCoverage * 100);
  const hints = {
    artist: "Click an artist in the legend to isolate them. Click again to reset.",
    intensity: "Intensity is total minutes played in that hour of that week.",
  };
  d3.select("#hint").text(hints[mode]);
}

d3.selectAll("#controls button").on("click", function () {
  mode = this.dataset.mode;
  d3.selectAll("#controls button").classed("active", false);
  d3.select(this).classed("active", true);
  update();
});

loadData().then(init).catch(err => {
  console.error(err);
  d3.select("#chart").text("Could not load data/listening_bins.json. Are you running a local server?");
});