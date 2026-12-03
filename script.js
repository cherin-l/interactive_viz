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

// what button is clicked: "artist" or "intensity"
let mode = "artist";   
let selected = null;   

let meta, data, g, arc, artistColor, intensityColor, featureScales, featureCoverage;

// 680 x 680 square
const size = 680;
const center = size / 2;
// CD inner hole
const innerR = 50;                 
// room for hour labels / legend
const outerR = size / 2 - 44;    

// hour -> angle
const angleScale = d3.scaleLinear().domain([0, 24]).range([0, 2 * Math.PI]);

const OTHER_COLOR = "#5b566b";
const NO_DATA_COLOR = "#2b2838"; // empty bins

// ---------------------------------------------------------------
// color, draw: rings (weeks) + arc pieces (hours)
// payload is listening_bins.json
// ---------------------------------------------------------------

function init(payload) {
  meta = payload.meta;
  data = payload.bins;

  // week number -> radius (week 0 in center)
  const ringScale = d3.scaleLinear().domain([0, meta.weeks]).range([innerR, outerR]);
  const ringHeight = (outerR - innerR) / meta.weeks;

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
  // hide buttons if no features
  d3.selectAll('#controls button[data-mode="energy"], #controls button[data-mode="valence"]')
    .style("display", withFeatures ? null : "none");

  const svg = d3.select("#chart").append("svg")
    .attr("viewBox", `0 0 ${size} ${size}`);
  g = svg.append("g").attr("transform", `translate(${center},${center})`);

  drawHourLabels();
  draw();
  drawLegend();
  updateHint();
}

const HOUR_MARKS = [
  { h: 0,  icon: "🌙" },  // night
  { h: 6}, 
  { h: 12, icon: "☀️" },  // day 
  { h: 18}, 
];

function drawHourLabels() {
  HOUR_MARKS.forEach(({ h, icon }) => {
    const a = angleScale(h) - Math.PI / 2;           
    const at = r => [Math.cos(a) * r, Math.sin(a) * r];
    const [tx, ty] = at(outerR + 15);               
    const [ix, iy] = at(outerR + 32);               

    g.append("text")
      .attr("x", tx).attr("y", ty)
      .attr("fill", "#9a94a8").attr("font-size", 11)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .text(fmtHour(h));

    g.append("text")
      .attr("x", ix).attr("y", iy)
      .attr("font-size", 16)
      .attr("text-anchor", "middle").attr("dominant-baseline", "middle")
      .text(icon);
  });
}
// ---------------------------------------------------------------
// make shapes and update them
// d = bin
// ---------------------------------------------------------------

function colorFor(d) {
  if (mode === "artist") return artistColor(d.artist);
  if (mode === "intensity") return intensityColor(d.minutes);
  const v = d[mode];
  return v == null ? NO_DATA_COLOR : featureScales[mode](v);
}

// color for only selected artist
function opacityFor(d) {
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
    .on("mousemove", showTooltip)
    .on("mouseleave", hideTooltip);
}


function update() {
  g.selectAll("path.slice")
    .transition().duration(500)
    .attr("fill", colorFor)
    .attr("opacity", opacityFor);
  drawLegend();
  updateHint();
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
  const top3 = d.top_3_artists
    .map((name, i) => `${i + 1}. ${name}`)
    .join("<br>");

  tooltip
    .style("opacity", 1)
    .style("left", event.clientX + 14 + "px")
    .style("top", event.clientY + 14 + "px")
    .html(`<strong>Week of ${fmtDate(meta.weekStarts[d.week])}</strong><br>
           ${fmtHour(d.hour)} to ${fmtHour((d.hour + 1) % 24)}<br>
           <em>Top artists</em><br>${top3}<br>
           ${Math.round(d.minutes)} min, ${d.plays} plays` +
           (d.energy != null ? `<br>Energy ${d.energy.toFixed(2)}, mood ${d.valence.toFixed(2)}` : ""));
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
