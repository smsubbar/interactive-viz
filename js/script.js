/* ============================================================
   HOW THIS FILE IS ORGANIZED (top to bottom)
   1. CONFIG   - fixed lists/settings (hazard names, colors, etc.)
   2. HELPERS  - small reusable functions (formatting, picking colors)
   3. LOAD     - read the CSV + map file, then call init()
   4. SETUP    - init() builds the dropdowns and the national map
   5. UPDATES  - what happens when the user changes a dropdown/legend
   6. STATE VIEW, BAR CHART, TOOLTIP - the click-a-state/county parts
   ============================================================ */

/* ---------- CONFIG ---------- */
const HAZARDS = {
  ALL: "All hazards",
  AVLN: "Avalanche",
  CFLD: "Coastal Flooding",
  CWAV: "Cold Wave",
  DRGT: "Drought",
  ERQK: "Earthquake",
  HAIL: "Hail",
  HWAV: "Heat Wave",
  HRCN: "Hurricane",
  IFLD: "Inland Flooding",
  ISTM: "Ice Storm",
  LNDS: "Landslide",
  LTNG: "Lightning",
  SWND: "Strong Wind",
  TRND: "Tornado",
  TSUN: "Tsunami",
  VLCN: "Volcanic Activity",
  WFIR: "Wildfire",
  WNTW: "Winter Weather",
};
const METRICS = {
  RISK: "Risk Score",
  EAL: "Expected Annual Loss",
  SOVI: "Social Vulnerability",
  RESL: "Community Resilience",
};

// NRI Ratings (in order as needs to be shown in legend - top to bottom)
const CLASSES = [
  "Very High",
  "Relatively High",
  "Relatively Moderate",
  "Relatively Low",
  "Very Low",
];

// shorter labels, includes no data label
const SHORT = {
  "Very High": "Very High",
  "Relatively High": "High",
  "Relatively Moderate": "Medium",
  "Relatively Low": "Low",
  "Very Low": "Very Low",
  na: "No Expected Loss",
  unavail: "Data unavailable",
};

// Color ramp for choropleth , corresponds to CLASSES
const RAMP = [0.95, 0.75, 0.55, 0.35, 0.15];
const NA_COLOR = "#e6e6e6"; // FEMA: "Not Applicable"
const UNAVAIL_COLOR = "#8a8a8a"; // FEMA: "Insufficient Data" / "No Rating", or county missing

//  2-digit state codes of territories - will be omitted later
const NON_STATES = ["11", "60", "66", "69", "72", "78"];

// The bars in the county bar chart with bin labels
const MEASURES = [
  { key: "rate_over_65", label: "Seniors", national: 17.2 },
  { key: "rate_under_18", label: "Youth", national: 22 },
  { key: "disability_rate", label: "Disability", national: 13.3 },
  { key: "total_poverty_rate", label: "Poverty", national: 12.5 },
  { key: "rate_zero_vehicle", label: "No vehicle", national: 8.4 },
  { key: "unemployment_rate_over16", label: "Unemployed", national: 5.2 },

  // .map() is similar/equivalent to Python map()
].map((m, i) => ({ ...m, color: d3.schemeTableau10[i] }));

// A method for app to keep temporary memory of what filters were chosen between
// national and state maps. Note: Got this from Claude.
const state = {
  hazard: "ALL",
  metric: "RISK",
  stateFips: null,
  county: null,
  selected: new Set(),
};
// Uses Set to hold the legend classes the user has clicked.

// information for state level zoom that will be filled in later
let rows, byFips, counties, borders;

/* ---------- HELPERS ---------- */

// Number formatters, based on formats used in static viz project
const fmtNum = (v) => (v == null ? "N/A" : d3.format(".1f")(v)); // 57.56 -> "57.6"
const fmtUSD = (v) =>
  v == null ? "N/A" : v > 0 && v < 1 ? "<$1" : d3.format("$,.0f")(v); // 1000 -> "$1,000"
const fmtCompactUSD = (v) =>
  v === 0 ? "$0" : v < 1 ? "<$1" : d3.format("$.2s")(v).replace("G", "B"); // For sub-$1 values
const fmtPct = (v) => (v == null ? "N/A" : v + "%"); // 11.3 -> "11.3%"

// Given one county's row of data (d), look up the right column for whatever
// hazard + metric is currently picked. Returns the rating, which decides the color
// and the text (shown in the tooltip).
function getMetric(d) {
  if (!d) return { rating: null, text: "No data" }; // checks if county is in CSV
  const h = state.hazard; // e.g. "WFIR"
  let rating,
    value,
    fmt = fmtNum;
  // Ignore Social vulnerability and resilience since don't depend on the hazard
  if (state.metric === "SOVI") {
    rating = d.SOVI_RATNG;
    value = d.SOVI_SCORE;
  } else if (state.metric === "RESL") {
    rating = d.RESL_RATNG;
    value = d.RESL_SCORE;
  }
  // Uses f-string equivalent to build hazard-specific metrics
  else if (state.metric === "RISK") {
    rating = h === "ALL" ? d.RISK_RATNG : d[h + "_RISKR"];
    value = h === "ALL" ? d.RISK_SCORE : d[h + "_RISKS"];
    // Expected Annual Loss ($)
  } else {
    fmt = fmtUSD;
    rating = h === "ALL" ? d.EAL_RATNG : d[h + "_EALR"];
    value = h === "ALL" ? d.EAL_VALT : d[h + "_EALT"];
  }
  // Only show value when the county has one of the five ratings
  if (!CLASSES.includes(rating)) value = null;
  return { rating, value, text: fmt(value) };
}

// Sorts ratings into legend classes
const classOf = (d) => {
  if (!d) return "unavail"; // map shape with no data row
  const r = getMetric(d).rating;
  if (CLASSES.includes(r)) return r;
  const t = typeof r === "string" ? r.trim().toLowerCase() : "";
  if (t === "not applicable" || t === "no expected annual losses") return "na";
  // Risk is "No Rating" when this hazard's EAL is $0, so match the EAL map
  if (
    t === "no rating" &&
    state.metric === "RISK" &&
    state.hazard !== "ALL" &&
    String(d[state.hazard + "_EALR"])
      .trim()
      .toLowerCase() === "no expected annual losses"
  )
    return "na";
  // "No Rating", "Insufficient Data", or blank
  return "unavail";
};

// Colors rating text. "reverse" flips the scale, used for Community Resilience (high = good)
function ratingColor(rating, reverse = false) {
  const idx = CLASSES.indexOf(rating);
  if (idx < 0) return UNAVAIL_COLOR;
  return d3.interpolateYlOrRd(RAMP[reverse ? 4 - idx : idx]);
}

// A small colored label. d3.lab(...).l is how light a color is (0 = black, 100 = white),
// so light fills get dark text and dark fills get white text.
function ratingBadge(rating, reverse = false) {
  const bg = ratingColor(rating, reverse);
  const fg = d3.lab(bg).l > 65 ? "#2b2b2b" : "#ffffff";
  return `<span class="rating-badge" style="background:${bg};color:${fg}">${SHORT[rating] ?? rating ?? "N/A"}</span>`;
}

// Sorts classes into color ramp
// Reverse  Community Resilience  High = good, Low = Bad
function rampColor(cls) {
  if (cls === "na") return NA_COLOR;
  if (cls === "unavail") return UNAVAIL_COLOR;
  return ratingColor(cls, state.metric === "RESL");
}

// For each rating class, find the lowest and highest value currently on the map.
// d3.extent returns [min, max]; classes with no counties get null.
function classRanges() {
  const ranges = {};
  for (const cls of CLASSES) {
    const vals = rows
      .filter((d) => classOf(d) === cls && getMetric(d).value != null)
      .map((d) => getMetric(d).value);
    ranges[cls] = vals.length ? d3.extent(vals) : null;
  }
  return ranges;
}

function noDataCounts() {
  const c = { na: 0, unavail: 0 };
  counties.forEach((f) => {
    const k = classOf(byFips.get(f.id));
    if (k in c) c[k]++;
  });
  return c;
}

/* ---------- LOAD DATA ---------- */

// Since d3.csv reads csv file as text, this function uses regex to figure out
// which column names that should STAY text and converts others to a number.
// Tried d3.autoType first, which led to errors
// Note: This was a combination of ideas from https://www.rfc-editor.org/info/rfc4180/
// and Claude.
const TEXT = /FIPS|STATE|COUNTY|RATNG|RISKR|EALR/i;
const parseRow = (r) => {
  for (const k in r) {
    // k = each column name in this row
    if (r[k] === "")
      r[k] = null; // blank cell -> null (otherwise +"" becomes 0!)
    else if (!TEXT.test(k)) r[k] = +r[k]; // the + turns text into a number
  }
  return r;
};

// Load the map file AND the CSV at the same time. .then() runs once both are ready;
// .catch() shows an error message on the page if either fails (e.g. wrong file path).
Promise.all([
  d3.json("data/counties-albers-10m.json"),
  d3.csv("data/master_dataset.csv", parseRow),
])
  .then(([topo, data]) => init(topo, data))
  .catch((err) =>
    d3
      .select("main")
      .insert("p", ":first-child")
      .text(
        "Could not load data: " + err.message + " (run python -m http.server)",
      ),
  );

/* ---------- SETUP ---------- */

// Runs ONCE, right after the data loads. Builds everything that doesn't change later.
function init(topo, data) {
  rows = data;
  // Connect map to dataset
  byFips = new Map(rows.map((d) => [d.fips, d]));
  // Add footnote to bar chart
  d3.select("#barchart-footnote").text(
    "Black lines show the U.S. rates based on ACS 2024 5-Year Estimates: " +
      MEASURES.filter((m) => m.national != null)
        .map((m) => `${m.label} ${m.national}%`)
        .join(", ") +
      ".",
  );
  // Filter map to 50 states
  counties = topojson
    .feature(topo, topo.objects.counties)
    .features.filter((f) => !NON_STATES.includes(f.id.slice(0, 2)));
  // The state outlines (the darker lines between states), drawn on top of the counties
  borders = topojson.mesh(topo, topo.objects.states, (a, b) => a !== b);
  // Dropdowns
  d3.select("#hazard-select")
    .selectAll("option")
    .data(Object.entries(HAZARDS))
    .join("option")
    .attr("value", (d) => d[0])
    .text((d) => d[1]);
  d3.select("#metric-select")
    .selectAll("option")
    .data(Object.entries(METRICS))
    .join("option")
    .attr("value", (d) => d[0])
    .text((d) => d[1]);
  // Whenever either dropdown changes, run onControlChange
  d3.selectAll("select").on("change", onControlChange);
  d3.select("#back-btn").on("click", () =>
    document.getElementById("national").scrollIntoView({ behavior: "smooth" }),
  );
  const svg = d3
    .select("#national-map")
    .append("svg")
    .attr("viewBox", "0 0 975 610");
  svg
    .append("g")
    .selectAll("path")
    .data(counties)
    .join("path")
    .attr("class", "county")
    .attr("d", d3.geoPath())
    .on("mousemove", showTip)
    .on("mouseleave", hideTip)
    // clicking a county opens its STATE; slice(0, 2) pulls the state code out of the county code
    .on("click", (e, f) => openState(f.id.slice(0, 2)));
  svg
    .append("path")
    .datum(borders)
    .attr("class", "state-border")
    .attr("d", d3.geoPath());
  renderLegend(); // draws the legend
  recolor(); // colors the counties for the first time
}

/* ---------- FLIP CARDS ---------- */
// Note: Flip card technique derived from
// MDN backface-visibility, https://dev.to/nicm42/flip-cards-3dpm.
// Click toggle and accessibility additions written with help from Claude.

// Clicking a card adds or removes the "flipped" class; the CSS does the animation
d3.selectAll(".flip-card").on("click", function () {
  const flipped = this.classList.toggle("flipped");
  this.setAttribute("aria-pressed", flipped); // tells screen readers whether it's flipped
});

/* ---------- UPDATES ---------- */

// Runs every time someone changes the Hazard or Metric dropdown
function onControlChange() {
  // 1. Read the new dropdown choices into our "memory" object
  state.hazard = d3.select("#hazard-select").property("value");
  state.metric = d3.select("#metric-select").property("value");
  // 2. Grey out the Hazard dropdown if the metric doesn't have per-hazard values
  const noHazard = ["SOVI", "RESL"].includes(state.metric);
  d3.select("#hazard-select").property("disabled", noHazard);
  // 3. Show a small note next to the dropdowns (nested "a ? b : c" = pick one of three messages)
  d3.select("#control-note").text(
    noHazard
      ? "Hazard filter isn't available for this metric."
      : state.hazard === "DRGT"
        ? "Drought loss reflects agriculture only."
        : "",
  );
  // 4. Redraw the things that depend on the choices
  renderLegend();
  recolor();
}

// Repaints every county for every filter change
function recolor() {
  d3.selectAll(".county")
    // fill = color. For each shape (f): find its data row -> find its class -> turn into a color
    .attr("fill", (f) => rampColor(classOf(byFips.get(f.id))))
    // opacity = fade. If nothing is clicked in the legend, show everything (1).
    // Otherwise only show counties in a clicked class; fade the rest to 0.12.
    .attr("opacity", (f) =>
      state.selected.size === 0 || state.selected.has(classOf(byFips.get(f.id)))
        ? 1
        : 0.12,
    );
}

// Builds the legend from scratch each time filter is changes
function renderLegend() {
  const legends = d3.selectAll(".legend");
  const ranges = classRanges();
  const counts = noDataCounts();
  const f = state.metric === "EAL" ? fmtCompactUSD : fmtNum;
  const rangeText = (k) =>
    ranges[k] ? `${f(ranges[k][0])} – ${f(ranges[k][1])}` : "no counties";
  // Shows the five classes and a "No data" group
  const items = [...CLASSES];
  if (counts.na > 0 || counts.unavail > 0) items.push("head");
  if (counts.na > 0) items.push("na");
  if (counts.unavail > 0) items.push("unavail");
  // If a no-data row vanished (e.g. you switched metric), forget that it was clicked
  // Note: Used Claude to help write this statement
  [...state.selected].forEach((k) => {
    if (!items.includes(k)) state.selected.delete(k);
  });
  const hz = ["RISK", "EAL"].includes(state.metric)
    ? " · " + HAZARDS[state.hazard]
    : "";
  legends.html(
    `<h4>${METRICS[state.metric]}${hz}</h4><p class="legend-note">Range of values in each class</p>`,
  );
  legends
    .selectAll("div")
    .data(items)
    .join("div")
    .attr("class", (k) =>
      k === "head"
        ? "legend-head"
        : "legend-item" + (state.selected.has(k) ? " on" : ""),
    )
    .html((k) => {
      if (k === "head") return "No data available";
      const n = counts[k];
      const detail = CLASSES.includes(k)
        ? rangeText(k)
        : `${n} ${n === 1 ? "county" : "counties"}`;
      return `<span class="swatch" style="background:${rampColor(k)}"></span>
                <span>${SHORT[k]}<small class="range">${detail}</small></span>`;
    })
    .on("click", (e, k) => {
      if (k === "head") return; // heading isn't clickable
      state.selected.has(k) ? state.selected.delete(k) : state.selected.add(k);
      renderLegend();
      recolor();
    });
}

/* ---------- STATE VIEW ---------- */

// Runs when someone clicks a county on the national map.
function openState(fips) {
  state.stateFips = fips;
  d3.select("#state").classed("hidden", false); // show the state section below national map
  // Find any row for this state to get its name. The "?." prevents map from crashing if no data is found
  d3.select("#state-title").text(
    rows.find((r) => r.STATEFIPS === fips)?.STATE + " - County Breakdown",
  );

  // Grab only the counties whose code starts with this state's code
  const fc = {
    type: "FeatureCollection",
    features: counties.filter((f) => f.id.startsWith(fips)),
  };
  // fitSize stretches/shrinks these shapes to fill a 420x400 box

  const path = d3.geoPath(d3.geoIdentity().fitSize([420, 400], fc));
  // .html("") clears the old state map first, to allow new state map
  const svg = d3
    .select("#state-map")
    .html("")
    .append("svg")
    .attr("viewBox", "0 0 420 400");
  svg
    .selectAll("path")
    .data(fc.features)
    .join("path")
    .attr("class", "county")
    .attr("d", path)
    .on("mousemove", showTip)
    .on("mouseleave", hideTip)
    .on("click", (e, f) => selectCounty(f.id));

  recolor(); // color the new shapes
  selectCounty(null); // reset the side panel to its "click a county" message
  // Smoothly scroll the page down to the state section
  document.getElementById("state").scrollIntoView({ behavior: "smooth" });
}

// Runs when someone clicks a county on the state map (or with null to clear everything)
function selectCounty(id) {
  state.county = id;
  // Give the clicked county the class "selected" (CSS draws a thick outline on it)
  d3.selectAll("#state-map .county").classed("selected", (f) => f.id === id);
  d3.select("#state-map .selected").raise(); // bring it to the front so neighbors don't cover the outline
  // "id && ..." means: if id is null, d becomes null; otherwise look up the county's data
  const d = id && byFips.get(id);
  showPanel(id, d); // fill in the info boxx
  drawBars(d); // draw the bar chart
}

// Fills in the "Selected County" box. Three cases: nothing clicked, county has no data, normal county.
function showPanel(id, d) {
  const panel = d3.select("#county-panel");
  if (!id)
    return panel.html(
      "<h3>Selected County</h3><p>Click a county for a breakdown.</p>",
    );
  if (!d)
    return panel.html(
      "<h3>Selected County</h3><p>No data available for this county.</p>",
    );
  // The ${...} parts get replaced with real values from the county's row
  panel.html(`<h3>${d.COUNTY} ${d.COUNTYTYPE}, ${d.STATEABBRV}</h3><ul>
    <li>Risk Score: ${fmtNum(d.RISK_SCORE)} ${ratingBadge(d.RISK_RATNG)}</li>
    <li>Expected Annual Loss: ${fmtUSD(d.EAL_VALT)} ${ratingBadge(d.EAL_RATNG)}</li>
    <li>Community Resilience: ${fmtNum(d.RESL_SCORE)} ${ratingBadge(d.RESL_RATNG, true)}</li>
    <li>Social Vulnerability: ${fmtNum(d.SOVI_SCORE)} ${ratingBadge(d.SOVI_RATNG)}</li>
    <li>Median Income: ${fmtUSD(d.hh_median_income)}</li>
    <li>Poverty Rate: ${fmtPct(d.total_poverty_rate)}</li>
    <li>Unemployment: ${fmtPct(d.unemployment_rate_over16)}</li></ul>
    <p class="footnote">Badge colors match the map legend. For Community Resilience the scale is reversed: red means low resilience.</p>`);
}

/* ---------- BAR CHART ---------- */

// Draws the six-bar chart for one county (d)
function drawBars(d) {
  const w = 420,
    h = 260,
    m = { t: 20, r: 10, b: 30, l: 35 };
  const svg = d3
    .select("#bar-chart")
    .html("")
    .append("svg")
    .attr("viewBox", `0 0 ${w} ${h}`);
  // No county selected -> show a message
  if (!d)
    return svg
      .append("text")
      .attr("x", 10)
      .attr("y", 30)
      .text("Select a county to see its profile.");

  // function that retrieves county's value for a metric
  const val = (k) => d[k.key] ?? 0;

  // x label
  const x = d3
    .scaleBand(
      MEASURES.map((k) => k.label),
      [m.l, w - m.r],
    )
    .padding(0.25);

  // y label
  const y = d3
    .scaleLinear(
      [0, d3.max(MEASURES, (k) => Math.max(val(k), k.national ?? 0)) * 1.15],
      [h - m.b, m.t],
    )
    .nice();

  // Axes
  svg
    .append("g")
    .attr("transform", `translate(${m.l},0)`)
    .call(d3.axisLeft(y).ticks(5));
  svg
    .append("g")
    .attr("transform", `translate(0,${h - m.b})`)
    .call(d3.axisBottom(x));

  // Bars
  svg
    .selectAll("rect")
    .data(MEASURES)
    .join("rect")
    .attr("x", (k) => x(k.label))
    .attr("y", (k) => y(val(k)))
    .attr("width", x.bandwidth())
    .attr("height", (k) => y(0) - y(val(k)))
    .attr("fill", (k) => k.color);

  // Black tick for national rates (called "median" from previous iteration)
  svg
    .selectAll("line.median")
    .data(MEASURES.filter((k) => k.national != null))
    .join("line")
    .attr("class", "median")
    .attr("x1", (k) => x(k.label) - 4)
    .attr("x2", (k) => x(k.label) + x.bandwidth() + 4)
    .attr("y1", (k) => y(k.national))
    .attr("y2", (k) => y(k.national));

  // bar chart value labels
  svg
    .selectAll("text.val")
    .data(MEASURES)
    .join("text")
    .attr("class", "val")
    .attr("x", (k) => x(k.label) + x.bandwidth() / 2)
    .attr("y", (k) => y(val(k)) - 4)
    .attr("text-anchor", "middle")
    .text((k) => (d[k.key] == null ? "–" : d[k.key] + "%"));

  // Small key in the top-right corner explaining the black tick
  svg
    .append("text")
    .attr("x", w - m.r)
    .attr("y", 10)
    .attr("text-anchor", "end")
    .text("▬ National Rate");
}

/* ---------- TOOLTIP ---------- */

function showTip(e, f) {
  const d = byFips.get(f.id);
  const m = getMetric(d);
  const k = classOf(d);
  const status = CLASSES.includes(k) ? m.rating : SHORT[k];
  d3.select("#tooltip")
    .style("display", "block")
    .style("left", e.pageX + 14 + "px")
    .style("top", e.pageY + 14 + "px")
    .html(
      d
        ? `<b>${d.COUNTY} ${d.COUNTYTYPE}, ${d.STATEABBRV}</b>
            <br>${METRICS[state.metric]}: ${m.text}<br>${status}`
        : "Data unavailable (county not in dataset)",
    );
}
function hideTip() {
  d3.select("#tooltip").style("display", "none");
}
