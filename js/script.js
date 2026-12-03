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
    ALL: "All hazards", AVLN: "Avalanche", CFLD: "Coastal Flooding", CWAV: "Cold Wave",
    DRGT: "Drought", ERQK: "Earthquake", HAIL: "Hail", HWAV: "Heat Wave", HRCN: "Hurricane",
    IFLD: "Inland Flooding", ISTM: "Ice Storm", LNDS: "Landslide", LTNG: "Lightning",
    SWND: "Strong Wind", TRND: "Tornado", TSUN: "Tsunami", VLCN: "Volcanic Activity",
    WFIR: "Wildfire", WNTW: "Winter Weather",
};
const METRICS = { RISK: "Risk Score", EAL: "Expected Annual Loss", SOVI: "Social Vulnerability", RESL: "Community Resilience" };

// NRI Ratings (in order as needs to be shown in legend - top to bottom)
const CLASSES = ["Very High", "Relatively High", "Relatively Moderate", "Relatively Low", "Very Low"];

// shorter labels, includes no data label
const SHORT = { "Very High": "Very High", "Relatively High": "High", "Relatively Moderate": "Medium",
    "Relatively Low": "Low", "Very Low": "Very Low", none: "No data available" };

// Color ramp for choropleth , corresponds to CLASSES
const RAMP = [0.95, 0.75, 0.55, 0.35, 0.15];
const NO_DATA = "#cccccc"; // gray for counties with no data

//  2-digit state codes of territories - will be omitted later 
const NON_STATES = ["11", "60", "66", "69", "72", "78"];


// The bars in the county bar chart with bin labels
const MEASURES = [
    { key: "rate_over_65", label: "Seniors" },
    { key: "rate_under_18", label: "Youth" },
    { key: "disability_rate", label: "Disability" },
    { key: "total_poverty_rate", label: "Poverty" },
    { key: "rate_zero_vehicle", label: "No vehicle" },
    { key: "unemployment_rate_over16", label: "Unemployed" },

// .map() is similar/equivalent to Python map()
].map((m, i) => ({ ...m, color: d3.schemeTableau10[i] }));

// A method for app to keep temporary memory of what filters were chosen between
// national and state maps. Note: Got this from Claude.
const state = { hazard: "ALL", metric: "RISK", stateFips: null, county: null, selected: new Set() };
    // Uses Set to hold the legend classes the user has clicked.

// information for state level zoom that will be filled in later 
let rows, byFips, counties, borders;


/* ---------- HELPERS ---------- */

// Number formatters, based on formats used in static viz project
const fmtNum = (v) => (v == null ? "N/A" : d3.format(".1f")(v));       // 57.5678 -> "57.6"
const fmtUSD = (v) => (v == null ? "N/A" : d3.format("$,.0f")(v));     // 19756870 -> "$19,756,870"
const fmtPct = (v) => (v == null ? "N/A" : v + "%");                   // 11.3 -> "11.3%"

// Given one county's row of data (d), look up the right column for whatever
// hazard + metric is currently picked. Returns the rating, which decides the color
// and the text (shown in the tooltip).
function getMetric(d) {
    if (!d) return { rating: null, text: "No data" };   // checks if county is in CSV
    const h = state.hazard;                             // e.g. "WFIR"
    // Ignore Social vulnerability and resilience since don't depend on the hazard
    if (state.metric === "SOVI") return { rating: d.SOVI_RATNG, text: fmtNum(d.SOVI_SCORE) };
    if (state.metric === "RESL") return { rating: d.RESL_RATNG, text: fmtNum(d.RESL_SCORE) };
    // Uses f-string equivalent to build hazard-specific metrics
    if (state.metric === "RISK")
    return h === "ALL" ? { rating: d.RISK_RATNG, text: fmtNum(d.RISK_SCORE) }
                        : { rating: d[h + "_RISKR"], text: fmtNum(d[h + "_RISKS"]) };
    // Expected Annual Loss 
    return h === "ALL" ? { rating: d.EAL_RATNG, text: fmtUSD(d.EAL_VALT) }
                        : { rating: d[h + "_EALR"], text: fmtUSD(d[h + "_EALT"]) };
}

// Sorts ratings into legend classes
const classOf = (d) => (CLASSES.includes(getMetric(d).rating) ? getMetric(d).rating : "none");

// Sorts classes into color ramp
// Reverse  Community Resilience  High = good, Low = Bad
function rampColor(cls) {
    const idx = CLASSES.indexOf(cls);        // position in the list: 0 to 4, or -1 if not found
    if (idx < 0) return NO_DATA;             // not found -> gray
    // "a ? b : c" = if a is true use b, otherwise c. For resilience, flip the position (4 - idx)
    // so Very High (0) becomes 4 (pale yellow) and Very Low (4) becomes 0 (dark red).
    return d3.interpolateYlOrRd(RAMP[state.metric === "RESL" ? 4 - idx : idx]);
}


/* ---------- LOAD DATA ---------- */

// Since d3.csv reads csv file as text, this function uses regex to figure out 
// which column names that should STAY text and converts others to a number.
// Tried d3.autoType first, which led to errors 
// Note: This was a combination of ideas from https://www.rfc-editor.org/info/rfc4180/
// and Claude.
const TEXT = /FIPS|STATE|COUNTY|RATNG|RISKR|EALR/i;
const parseRow = (r) => {
    for (const k in r) {                              // k = each column name in this row
    if (r[k] === "") r[k] = null;                     // blank cell -> null (otherwise +"" becomes 0!)
    else if (!TEXT.test(k)) r[k] = +r[k];             // the + turns text into a number
    }
    return r;
};

// Load the map file AND the CSV at the same time. .then() runs once both are ready;
// .catch() shows an error message on the page if either fails (e.g. wrong file path).
Promise.all([d3.json("data/counties-albers-10m.json"), d3.csv("data/master_dataset.csv", parseRow)])
    .then(([topo, data]) => init(topo, data))
    .catch((err) => d3.select("main").insert("p", ":first-child")
    .text("Could not load data: " + err.message + " (run python -m http.server)"));


/* ---------- SETUP ---------- */

// Runs ONCE, right after the data loads. Builds everything that doesn't change later.
function init(topo, data) {
    rows = data;
    // Connect map to dataset
    byFips = new Map(rows.map((d) => [d.fips, d]));

    // Find median for each bar chart metric for national median values
    MEASURES.forEach((m) => (m.median = d3.median(rows, (d) => d[m.key])));

    // Add footnote to bar chart
    d3.select("#barchart-footnote").text(
    "Black lines show the median U.S. county rates: " +
    MEASURES.map((m) => `${m.label} ${d3.format(".1f")(m.median)}%`).join(", ") + "."
);

  // Filter map to 50 states 
  counties = topojson.feature(topo, topo.objects.counties).features
    .filter((f) => !NON_STATES.includes(f.id.slice(0, 2)));
  // The state outlines (the darker lines between states), drawn on top of the counties
  borders = topojson.mesh(topo, topo.objects.states, (a, b) => a !== b);

  // Dropdowns
  d3.select("#hazard-select").selectAll("option").data(Object.entries(HAZARDS)).join("option")
    .attr("value", (d) => d[0])
    .text((d) => d[1]);
  d3.select("#metric-select").selectAll("option").data(Object.entries(METRICS)).join("option")
    .attr("value", (d) => d[0])
    .text((d) => d[1]);
  // Whenever either dropdown changes, run onControlChange 
  d3.selectAll("select").on("change", onControlChange);
//   d3.select("#back-btn").on("click", () =>
//     document.getElementById("national").scrollIntoView({ behavior: "smooth" }));


  const svg = d3.select("#national-map").append("svg").attr("viewBox", "0 0 975 610");

  svg.append("g").selectAll("path").data(counties).join("path")
    .attr("class", "county")
    .attr("d", d3.geoPath())
    .on("mousemove", showTip)            
    .on("mouseleave", hideTip)          
    // clicking a county opens its STATE; slice(0, 2) pulls the state code out of the county code
    .on("click", (e, f) => openState(f.id.slice(0, 2)));
  svg.append("path").datum(borders).attr("class", "state-border").attr("d", d3.geoPath());

  renderLegend();   // draws the legend
  recolor();        // colors the counties for the first time
}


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
    d3.select("#control-note").text(noHazard ? "Hazard filter isn't available for this metric."
    : state.hazard === "DRGT" ? "Drought loss reflects agriculture only." : "");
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
    .attr("opacity", (f) => (state.selected.size === 0 || state.selected.has(classOf(byFips.get(f.id)))) ? 1 : 0.12);
}

// Builds the legend from scratch each time filter is changes
function renderLegend() {
    const legends = d3.selectAll(".legend");   
    // Add " · {Disaster}" to the title, for hazard-specific metrics
    const hz = ["RISK", "EAL"].includes(state.metric) ? " · " + HAZARDS[state.hazard] : "";
    legends.html(`<h4>${METRICS[state.metric]}${hz}</h4>`);   // wipes old content, adds the title
    // One <div> per class, plus "none" at the end for the gray "no data" entry
    legends.selectAll("div").data([...CLASSES, "none"]).join("div")
    .attr("class", (k) => "legend-item" + (state.selected.has(k) ? " on" : ""))   // adds "on" if clicked
    .html((k) => `<span class="swatch" style="background:${rampColor(k)}"></span>${SHORT[k]}`)
    .on("click", (e, k) => {
        // Clicking a legend item: if it's already selected, remove it; if not, add it
        state.selected.has(k) ? state.selected.delete(k) : state.selected.add(k);
        renderLegend();   // redraw the legend (to show which ones are "on")
        recolor();        // fade out  counties that don't match
    });
}


/* ---------- STATE VIEW ---------- */

// Runs when someone clicks a county on the national map.
function openState(fips) {
    state.stateFips = fips;
    d3.select("#state").classed("hidden", false);   // show the state section below national map
    // Find any row for this state to get its name. The "?." prevents map from crashing if no data is found
    d3.select("#state-title").text(rows.find((r) => r.STATEFIPS === fips)?.STATE + " - County Breakdown");

    // Grab only the counties whose code starts with this state's code
    const fc = { type: "FeatureCollection", features: counties.filter((f) => f.id.startsWith(fips)) };
    // fitSize stretches/shrinks these shapes to fill a 420x400 box

    const path = d3.geoPath(d3.geoIdentity().fitSize([420, 400], fc));
    // .html("") clears the old state map first, to allow new state map
    const svg = d3.select("#state-map").html("").append("svg").attr("viewBox", "0 0 420 400");
    svg.selectAll("path").data(fc.features).join("path")
        .attr("class", "county")
        .attr("d", path)
        .on("mousemove", showTip)
        .on("mouseleave", hideTip)
        .on("click", (e, f) => selectCounty(f.id));   

    recolor();               // color the new shapes
    selectCounty(null);      // reset the side panel to its "click a county" message
    // Smoothly scroll the page down to the state section
    document.getElementById("state").scrollIntoView({ behavior: "smooth" });
}

// Runs when someone clicks a county on the state map (or with null to clear everything)
function selectCounty(id) {
    state.county = id;
    // Give the clicked county the class "selected" (CSS draws a thick outline on it)
    d3.selectAll("#state-map .county").classed("selected", (f) => f.id === id);
    d3.select("#state-map .selected").raise();   // bring it to the front so neighbors don't cover the outline
    // "id && ..." means: if id is null, d becomes null; otherwise look up the county's data
    const d = id && byFips.get(id);
    showPanel(id, d);   // fill in the info box
    drawBars(d);        // draw the bar chart
}

// Fills in the "Selected County" box. Three cases: nothing clicked, county has no data, normal county.
function showPanel(id, d) {
    const panel = d3.select("#county-panel");
    if (!id) return panel.html("<h3>Selected County</h3><p>Click a county for a breakdown.</p>");
    if (!d) return panel.html("<h3>Selected County</h3><p>No data available for this county.</p>");
    // The ${...} parts get replaced with real values from the county's row
    panel.html(`<h3>${d.COUNTY} ${d.COUNTYTYPE}, ${d.STATEABBRV}</h3><ul>
    <li>Risk Score: ${fmtNum(d.RISK_SCORE)} (${d.RISK_RATNG})</li>
    <li>Expected Annual Loss: ${fmtUSD(d.EAL_VALT)}</li>
    <li>Community Resilience: ${fmtNum(d.RESL_SCORE)} (${d.RESL_RATNG})</li>
    <li>Social Vulnerability: ${fmtNum(d.SOVI_SCORE)} (${d.SOVI_RATNG})</li>
    <li>Median Income: ${fmtUSD(d.hh_median_income)}</li>
    <li>Poverty Rate: ${fmtPct(d.total_poverty_rate)}</li>
    <li>Unemployment: ${fmtPct(d.unemployment_rate_over16)}</li></ul>`);
}


/* ---------- BAR CHART (custom D3) ---------- */

// Draws the six-bar chart for one county (d)
function drawBars(d) {
    const w = 420, h = 260, m = { t: 20, r: 10, b: 30, l: 35 };
    const svg = d3.select("#bar-chart").html("").append("svg").attr("viewBox", `0 0 ${w} ${h}`);
    // No county selected -> show a message 
    if (!d) return svg.append("text").attr("x", 10).attr("y", 30).text("Select a county to see its profile.");

    // function that retrieves county's value for a metric
    const val = (k) => d[k.key] ?? 0;

    // x label
    const x = d3.scaleBand(MEASURES.map((k) => k.label), [m.l, w - m.r]).padding(0.25);
    // y label
    const y = d3.scaleLinear([0, d3.max(MEASURES, (k) => Math.max(val(k), k.median)) * 1.15], [h - m.b, m.t]).nice();

    // Axes
    svg.append("g").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5));
    svg.append("g").attr("transform", `translate(0,${h - m.b})`).call(d3.axisBottom(x));
    
    // Bars
    svg.selectAll("rect").data(MEASURES).join("rect")
    .attr("x", (k) => x(k.label))
    .attr("y", (k) => y(val(k)))
    .attr("width", x.bandwidth())
    .attr("height", (k) => y(0) - y(val(k)))     
    .attr("fill", (k) => k.color);

    // Black tick for median county values
    svg.selectAll("line.median").data(MEASURES).join("line") 
    .attr("class", "median")
    .attr("x1", (k) => x(k.label) - 4)                      
    .attr("x2", (k) => x(k.label) + x.bandwidth() + 4)     
    .attr("y1", (k) => y(k.median))                         // y1 = y2 makes the line flat
    .attr("y2", (k) => y(k.median));

    // bar chart value labels
    svg.selectAll("text.val").data(MEASURES).join("text")
    .attr("class", "val")
    .attr("x", (k) => x(k.label) + x.bandwidth() / 2)       
    .attr("y", (k) => y(val(k)) - 4)                        
    .attr("text-anchor", "middle")
    .text((k) => (d[k.key] == null ? "–" : d[k.key] + "%"));

    // Small key in the top-right corner explaining the black tick
    svg.append("text").attr("x", w - m.r).attr("y", 10).attr("text-anchor", "end").text("▬ national median");
}


/* ---------- TOOLTIP ---------- */

function showTip(e, f) {
    const d = byFips.get(f.id);   
    const m = getMetric(d);       // its rating + text for the current dropdown choices
    d3.select("#tooltip")
    .style("display", "block")                  
    .style("left", e.pageX + 14 + "px")         // place to right of the cursor
    .style("top", e.pageY + 14 + "px")          // place below cursor
    .html(d ? `<b>${d.COUNTY} ${d.COUNTYTYPE}, ${d.STATEABBRV}</b><br>${METRICS[state.metric]}: ${m.text}<br>${m.rating || "No data"}`
            : "No data available");
}
function hideTip() { d3.select("#tooltip").style("display", "none"); }
