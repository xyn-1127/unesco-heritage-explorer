const d3 = window.d3;
const topojson = window.topojson;

const criteriaDefinitions = {
  i: 'Represents a masterpiece of human creative genius.',
  ii: 'Exhibits an important interchange of human values over time.',
  iii: 'Bears a unique or exceptional testimony to a cultural tradition or civilization.',
  iv: 'Is an outstanding example of a type of building, architectural or technological ensemble or landscape.',
  v: 'Is an outstanding example of traditional human settlement, land-use, or sea-use.',
  vi: 'Is directly or tangibly associated with events, living traditions, ideas, beliefs, or artistic works.',
  vii: 'Contains superlative natural phenomena or areas of exceptional natural beauty and aesthetic importance.',
  viii: 'Is an outstanding example representing major stages of Earth’s history.',
  ix: 'Is an outstanding example representing significant ongoing ecological and biological processes.',
  x: 'Contains the most important and significant natural habitats for in-situ conservation of biological diversity.'
};

const criteriaOrder = Object.keys(criteriaDefinitions);

const categoryColor = d3
  .scaleOrdinal()
  .domain(['Cultural', 'Natural', 'Mixed', 'Other'])
  .range(['#f59e0b', '#10b981', '#a855f7', '#38bdf8']);

const dangerColors = { Y: '#fb923c', R: '#38bdf8' };
const categoryLabels = {
  Cultural: 'Cultural',
  Natural: 'Natural',
  Mixed: 'Mixed',
  Other: 'Other / Unspecified'
};

const state = {
  year: null,
  viewMode: 'category',
  selectedStandards: new Set(),
  standardMode: 'OR',
  searchTerm: '',
  dangerOnly: false,
  showDangerEvents: true,
  brushRange: null,
  playing: false,
  sunburstSelection: null,
  sunburstRings: 1
};

let sites = [];
let worldGeo;
let playTimer;
let yearExtent = [1978, 2024];
let regionColor;
let mapProjection;
let mapPath;
let mapSiteLayer;
let mapSiteSelection;
let timelineScales = {};
let timelineBars;
let timelineAxisX;
let timelineAxisY;
let timelineBrush;
let timelineBrushGroup;
let timelineBarSelection;
let dangerPaths = {};
let sunburstState = { root: null };

let sunburstArcSelection;
let currentFiltered = [];

const tooltip = d3.select('#tooltip');
const summaryCounts = d3.select('#summary-counts');
const breadcrumb = d3.select('#sunburst-breadcrumb');

Promise.all([
  d3.json('whc001.json'),
  d3.json('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json')
])
  .then(init)
  .catch((error) => {
    console.error('Failed to load data', error);
    summaryCounts.text('Unable to load data. Please check your network connection.');
  });

function init([rawSites, worldData]) {
  worldGeo = topojson.feature(worldData, worldData.objects.countries);
  sites = rawSites
    .map((d) => formatSite(d))
    .filter((d) => d && Number.isFinite(d.lat) && Number.isFinite(d.lon) && Number.isFinite(d.year))
    .sort((a, b) => d3.ascending(a.year, b.year));

  const uniqueRegions = Array.from(new Set(sites.map((d) => d.region))).sort();
  regionColor = d3
    .scaleOrdinal()
    .domain(uniqueRegions)
    .range([...d3.schemeTableau10, ...d3.schemeSet2, ...d3.schemeSet3]);

  yearExtent = d3.extent(sites, (d) => d.year);
  state.year = yearExtent[1];
  updateYearSlider();
  setupCriteriaControls();
  setupSearchOptions();
  setupControlListeners();

  initMap();
  initTimeline();
  initSunburst();
  updateLegends();

  render();
}

function formatSite(d) {
  const year = parseYear(d.date_inscribed ?? d.secondary_dates);
  if (!year) return null;
  const criteria = parseCriteria(d.criteria_txt);
  const countries = Array.isArray(d.states_names) && d.states_names.length ? d.states_names : ['Unspecified country'];
  const dangerEvents = parseDangerList(d.danger_list);
  const category = ['Cultural', 'Natural', 'Mixed'].includes(d.category) ? d.category : 'Other';
  return {
    id: d.uuid ?? d.id_no ?? d.name_en,
    name: d.name_en,
    region: d.region ?? 'Unspecified region',
    year,
    category,
    criteria,
    lat: d.coordinates?.lat,
    lon: d.coordinates?.lon,
    countries,
    statesText: countries.join(', '),
    danger: String(d.danger).toLowerCase() === 'true',
    dangerEvents,
    dangerTimeline: dangerEvents.length
      ? dangerEvents.map((evt) => `${evt.type} ${evt.year}`).join(' → ')
      : 'No recorded danger events',
    description: d.short_description_en || d.short_description_zh || '',
    iso: d.iso_codes,
    url: d.main_image_url?.url,
    criteriaText: d.criteria_txt
  };
}

function parseYear(value) {
  if (!value) return null;
  const match = String(value).match(/\d{4}/);
  return match ? +match[0] : null;
}

function parseCriteria(text) {
  if (!text) return [];
  const matches = text.match(/\(([ivx]+)\)/gi) || [];
  return matches.map((m) => m.replace(/[()]/g, '').toLowerCase());
}

function parseDangerList(text) {
  if (!text) return [];
  const events = [];
  const regex = /([A-Z])\s*(\d{4})/g;
  let match = regex.exec(text);
  while (match) {
    events.push({ type: match[1], year: +match[2] });
    match = regex.exec(text);
  }
  return events;
}

function updateYearSlider() {
  const slider = document.getElementById('yearSlider');
  slider.min = yearExtent[0];
  slider.max = yearExtent[1];
  slider.value = state.year;
  document.getElementById('yearValue').textContent = state.year;
}

function setYear(year, { pausePlayback = false } = {}) {
  const clamped = Math.max(yearExtent[0], Math.min(yearExtent[1], Math.round(year)));
  if (pausePlayback && state.playing) {
    stopPlayback();
  }
  state.year = clamped;
  updateYearSlider();
  render();
}

function setupCriteriaControls() {
  const container = d3.select('#criteriaList');
  const entries = criteriaOrder.map((code) => ({ code, desc: criteriaDefinitions[code] }));
  const labels = container
    .selectAll('label')
    .data(entries)
    .join('label')
    .html(
      (d) => `
        <input type="checkbox" value="${d.code}" />
        <span>${d.code.toUpperCase()}</span>
      `
    );

  labels
    .select('input')
    .on('change', function (event, d) {
      if (event.target.checked) {
        state.selectedStandards.add(d.code);
      } else {
        state.selectedStandards.delete(d.code);
      }
      render();
    });
}

function setupSearchOptions() {
  const list = d3.select('#searchOptions');
  const options = new Set();
  sites.forEach((site) => {
    options.add(site.name);
    site.countries.forEach((country) => options.add(country));
  });
  list
    .selectAll('option')
    .data(Array.from(options).sort())
    .join('option')
    .attr('value', (d) => d);
}

function setupControlListeners() {
  d3
    .select('#yearSlider')
    .on('input', (event) => setYear(+event.target.value, { pausePlayback: true }))
    .on('change', (event) => setYear(+event.target.value, { pausePlayback: true }))
    .on('pointerdown', () => stopPlayback());

  d3.select('#viewMode').on('change', (event) => {
    state.viewMode = event.target.value;
    updateLegends();
    render();
  });

  d3.select('#searchInput').on('input', (event) => {
    state.searchTerm = event.target.value.trim().toLowerCase();
    render();
  });

  d3.select('#dangerOnly').on('change', (event) => {
    state.dangerOnly = event.target.checked;
    render();
  });

  d3.select('#andDangerEvents').on('change', (event) => {
    state.showDangerEvents = event.target.checked;
    updateLegends();
    render();
  });

  d3.select('#criteriaMode').on('click', function () {
    state.standardMode = state.standardMode === 'OR' ? 'AND' : 'OR';
    d3.select(this)
      .attr('data-mode', state.standardMode)
      .text(state.standardMode === 'OR' ? 'Mode: match any' : 'Mode: match all');
    render();
  });

  d3.select('#playToggle').on('click', () => togglePlay());
  // Sunburst: number of visible rings (1 = drill-down donut; 2/3 = show deeper context)
  const ringsEl = document.getElementById('sunburstRings');
  const ringsValEl = document.getElementById('sunburstRingsValue');
  if (ringsEl && ringsValEl) {
    ringsEl.value = String(state.sunburstRings ?? 1);
    ringsValEl.textContent = ringsEl.value;
    ringsEl.addEventListener('input', (event) => {
      state.sunburstRings = Math.max(1, Math.min(3, +event.target.value || 1));
      ringsValEl.textContent = String(state.sunburstRings);
      render(); // rebuild sunburst with new ring layout + keep current selection
    });
  }


  breadcrumb.on('click', () => {
    state.sunburstSelection = null;
    breadcrumb.text('All Regions');
    if (sunburstState?.root && typeof sunburstState.zoomToNode === 'function') {
      sunburstState.zoomToNode(sunburstState.root, { animate: true });
      render({ updateSunburst: false });
      return;
    }
    render();
  });
}

function togglePlay() {
  if (state.playing) {
    stopPlayback();
  } else {
    state.playing = true;
    d3.select('#playToggle').text('⏸');
    playTimer = setInterval(() => {
      const nextYear = state.year >= yearExtent[1] ? yearExtent[0] : state.year + 1;
      setYear(nextYear);
    }, 800);
  }
}

function stopPlayback() {
  if (!state.playing) return;
  state.playing = false;
  d3.select('#playToggle').text('▶︎');
  clearInterval(playTimer);
}

function initMap() {
  const svg = d3.select('#map');
  const { width, height } = getDimensions(svg.node());
  svg.attr('viewBox', `0 0 ${width} ${height}`);

  mapProjection = d3.geoEqualEarth().fitSize([width, height], { type: 'Sphere' });
  mapPath = d3.geoPath(mapProjection);

  const defs = svg.append('defs');
  const gradient = defs.append('radialGradient').attr('id', 'oceanGradient');
  gradient
    .append('stop')
    .attr('offset', '0%')
    .attr('stop-color', '#0f172a');
  gradient
    .append('stop')
    .attr('offset', '100%')
    .attr('stop-color', '#020617');

  svg
    .append('path')
    .attr('class', 'sphere')
    .attr('d', mapPath({ type: 'Sphere' }))
    .attr('fill', 'url(#oceanGradient)');

  svg
    .append('path')
    .attr('class', 'graticule')
    .attr('d', mapPath(d3.geoGraticule10()))
    .attr('fill', 'none')
    .attr('stroke', 'rgba(148, 163, 184, 0.2)')
    .attr('stroke-width', 0.5);

  svg
    .append('g')
    .attr('class', 'countries')
    .selectAll('path')
    .data(worldGeo.features)
    .join('path')
    .attr('d', mapPath)
    .attr('fill', 'rgba(15, 23, 42, 0.8)')
    .attr('stroke', 'rgba(148, 163, 184, 0.2)')
    .attr('stroke-width', 0.5);

  mapSiteLayer = svg.append('g').attr('class', 'sites');
}

function updateMap(data) {
  mapSiteSelection = mapSiteLayer
    .selectAll('circle')
    .data(data, (d) => d.id)
    .join(
      (enter) =>
        enter
          .append('circle')
          .attr('class', 'site-point')
          .attr('r', 0)
          .attr('cx', (d) => mapProjection([d.lon, d.lat])[0])
          .attr('cy', (d) => mapProjection([d.lon, d.lat])[1])
          .attr('fill', (d) => categoryColor(d.category))
          .call((sel) => sel.transition().duration(400).attr('r', 4)),
      (update) => update,
      (exit) => exit.call((sel) => sel.transition().duration(200).attr('r', 0).remove())
    )
    .classed('danger', (d) => d.danger)
    .attr('fill', (d) => categoryColor(d.category))
    .attr('cx', (d) => mapProjection([d.lon, d.lat])[0])
    .attr('cy', (d) => mapProjection([d.lon, d.lat])[1])
    .on('mouseenter', (event, d) => showTooltip(event, d))
    .on('mousemove', (event) => moveTooltip(event))
    .on('mouseleave', hideTooltip);

  updateBrushHighlight();
}

function showTooltip(event, d) {
  const criteriaHtml = d.criteria.length
    ? `<ul>${d.criteria
        .map((code) => `<li><strong>${code.toUpperCase()}</strong> ${criteriaDefinitions[code]}</li>`)
        .join('')}</ul>`
    : '<p>No criteria listed</p>';
  tooltip
    .html(`
      <h3>${d.name}</h3>
      <div>${d.statesText}</div>
      <div>${d.year} ｜ ${d.category}</div>
      <div>${d.danger ? '<span class="danger-pill">In Danger</span>' : ''}</div>
      <div>${d.description}</div>
      <div><strong>Criteria</strong>${criteriaHtml}</div>
      <div><strong>Danger events:</strong> ${d.dangerTimeline}</div>
    `)
    .style('left', `${event.pageX + 16}px`)
    .style('top', `${event.pageY - 16}px`)
    .attr('hidden', null);
}

function moveTooltip(event) {
  tooltip.style('left', `${event.pageX + 16}px`).style('top', `${event.pageY - 16}px`);
}

function hideTooltip() {
  tooltip.attr('hidden', true);
}

function initTimeline() {
  const svg = d3.select('#timeline');
  const { width, height } = getDimensions(svg.node());
  svg.attr('viewBox', `0 0 ${width} ${height}`);
  const margin = { top: 20, right: 30, bottom: 30, left: 50 };

  timelineScales.x = d3.scaleLinear().range([margin.left, width - margin.right]);
  timelineScales.y = d3.scaleLinear().range([height - margin.bottom, margin.top]);

  timelineBars = svg.append('g').attr('class', 'timeline-bars');
  timelineAxisX = svg
    .append('g')
    .attr('class', 'axis axis--x')
    .attr('transform', `translate(0, ${height - margin.bottom})`);
  timelineAxisY = svg
    .append('g')
    .attr('class', 'axis axis--y')
    .attr('transform', `translate(${margin.left}, 0)`);

  const dangerGroup = svg.append('g').attr('class', 'danger-lines');
  dangerPaths.Y = dangerGroup
    .append('path')
    .attr('class', 'danger-line')
    .attr('stroke', dangerColors.Y);
  dangerPaths.R = dangerGroup
    .append('path')
    .attr('class', 'danger-line')
    .attr('stroke', dangerColors.R);

  timelineBrush = d3
    .brushX()
    .extent([
      [margin.left, margin.top],
      [width - margin.right, height - margin.bottom]
    ])
    .on('brush end', ({ selection }) => {
      if (selection) {
        const [x0, x1] = selection.map(timelineScales.x.invert);
        state.brushRange = [Math.round(x0), Math.round(x1)];
      } else {
        state.brushRange = null;
      }
      updateBrushHighlight();
    });

  timelineBrushGroup = svg.append('g').attr('class', 'timeline-brush').call(timelineBrush);
}

function prepareStackData(data) {
  const keys = state.viewMode === 'category' ? categoryColor.domain() : regionColor.domain();
  const yearRange = d3.range(yearExtent[0], yearExtent[1] + 1);
  const yearRecords = yearRange.map((year) => {
    const record = { year };
    keys.forEach((key) => {
      record[key] = 0;
    });
    return record;
  });
  const yearMap = new Map(yearRecords.map((record) => [record.year, record]));
  data.forEach((site) => {
    const groupingKey = state.viewMode === 'category' ? site.category : site.region;
    if (!yearMap.has(site.year)) return;
    yearMap.get(site.year)[groupingKey] += 1;
  });
  yearRecords.forEach((record) => {
    record.total = keys.reduce((sum, key) => sum + record[key], 0);
  });
  return { keys, yearRecords };
}

function updateTimeline(data) {
  const { keys, yearRecords } = prepareStackData(data);
  const stack = d3.stack().keys(keys)(yearRecords);
  const maxValue = d3.max(yearRecords, (d) => d.total) || 1;
  timelineScales.x.domain(yearExtent);
  timelineScales.y.domain([0, maxValue]).nice();

  const barWidth = Math.max(2, (timelineScales.x(yearExtent[0] + 1) - timelineScales.x(yearExtent[0])) * 0.6);
  const colorScale = state.viewMode === 'category' ? categoryColor : regionColor;

  const groups = timelineBars
    .selectAll('g.stack-layer')
    .data(stack, (d) => d.key)
    .join((enter) => enter.append('g').attr('class', 'stack-layer'))
    .attr('fill', (d) => colorScale(d.key));

  groups
    .selectAll('rect')
    .data((series) =>
      series.map((d) => ({
        year: d.data.year,
        key: series.key,
        y0: d[0],
        y1: d[1]
      }))
    )
    .join('rect')
    .attr('x', (d) => timelineScales.x(d.year) - barWidth / 2)
    .attr('width', barWidth)
    .attr('y', (d) => timelineScales.y(d.y1))
    .attr('height', (d) => Math.max(0, timelineScales.y(d.y0) - timelineScales.y(d.y1)))
    .attr('opacity', (d) => (d.year <= state.year ? 0.7 : 0.15));

  timelineBarSelection = timelineBars.selectAll('rect');

  timelineAxisX.call(d3.axisBottom(timelineScales.x).tickFormat(d3.format('d')));
  timelineAxisY.call(d3.axisLeft(timelineScales.y));

  if (state.showDangerEvents) {
    const dangerSeries = buildDangerSeries(data);
    const dangerLine = d3
      .line()
      .defined((d) => d.value !== null)
      .x((d) => timelineScales.x(d.year))
      .y((d) => timelineScales.y(d.value))
      .curve(d3.curveCatmullRom.alpha(0.5));
    dangerPaths.Y.attr('d', dangerLine(dangerSeries.Y)).style('display', 'block');
    dangerPaths.R.attr('d', dangerLine(dangerSeries.R)).style('display', 'block');
  } else {
    dangerPaths.Y.style('display', 'none');
    dangerPaths.R.style('display', 'none');
  }

  updateBrushHighlight();
}

function buildDangerSeries(data) {
  const yearRange = d3.range(yearExtent[0], yearExtent[1] + 1);
  const base = yearRange.map((year) => ({ year, value: year <= state.year ? 0 : null }));
  const seriesY = base.map((d) => ({ ...d }));
  const seriesR = base.map((d) => ({ ...d }));
  const yearIndex = new Map(base.map((d, i) => [d.year, i]));
  data.forEach((site) => {
    site.dangerEvents.forEach((evt) => {
      if (!yearIndex.has(evt.year) || evt.year > state.year) return;
      const idx = yearIndex.get(evt.year);
      if (evt.type === 'Y') seriesY[idx].value += 1;
      if (evt.type === 'R') seriesR[idx].value += 1;
    });
  });
  return { Y: seriesY, R: seriesR };
}

function initSunburst() {
  const svg = d3.select('#sunburst');
  const { width, height } = getDimensions(svg.node());
  svg.attr('viewBox', `0 0 ${width} ${height}`);

  const radius = Math.min(width, height) / 2 - 10;

  const g = svg
    .append('g')
    .attr('class', 'sunburst-root')
    .attr('transform', `translate(${width / 2}, ${height / 2})`);

  // Clickable center: zoom out to parent.
  g.append('circle').attr('class', 'sunburst-center').attr('r', radius * 0.28);

  g.append('g').attr('class', 'sunburst-arcs');
  g.append('g').attr('class', 'sunburst-labels');

  svg.node().__radius = radius;
  svg.node().__center = [width / 2, height / 2];
}

function updateSunburst(data) {
  const svg = d3.select('#sunburst');
  const rootGroup = svg.select('.sunburst-root');
  const arcsGroup = rootGroup.select('.sunburst-arcs');
  const labelsGroup = rootGroup.select('.sunburst-labels');
  const centerCircle = rootGroup.select('circle.sunburst-center');
  const radius = svg.node().__radius;

  const hierarchyData = buildHierarchy(data);
  const root = d3
    .hierarchy(hierarchyData)
    .sum((d) => d.value || 0)
    .sort((a, b) => b.value - a.value);

  const depthMax = root.height + 1; // depth units (root=0 ...)
  const visibleRings = Math.max(1, Math.min(3, state.sunburstRings ?? 1));
  const innerHole = Math.max(18, radius * 0.22);
  const ringScale = (radius - innerHole) / visibleRings;

  d3.partition().size([2 * Math.PI, depthMax])(root);

  // Use a separate object for animation interpolation.
  root.each((d) => {
    d.current = { x0: d.x0, x1: d.x1, y0: d.y0, y1: d.y1 };
  });

  const arc = d3
    .arc()
    .startAngle((d) => d.x0)
    .endAngle((d) => d.x1)
    .padAngle((d) => Math.min((d.x1 - d.x0) / 2, 0.01))
    .padRadius(radius * 1.5)
    .innerRadius((d) => innerHole + Math.max(0, d.y0) * ringScale)
    .outerRadius((d) => innerHole + Math.max(0, d.y1) * ringScale - 1);

  const key = (d) => d.ancestors().map((n) => n.data.name).reverse().join(' / ');
  const nodes = root.descendants().slice(1);

  const paths = arcsGroup
    .selectAll('path.sunburst-arc')
    .data(nodes, key)
    .join('path')
    .attr('class', 'sunburst-arc')
    .attr('fill', (d) => sunburstFill(d))
    .on('click', (event, d) => {
      event.stopPropagation();
      d3.select('#sb-tooltip').style('display', 'none');
      sunburstClicked(d);
    });

// Tooltip (show names only on hover)
const sbTooltip = d3.select('#sb-tooltip');

paths
  .on('pointerenter', (event) => {
    sbTooltip.style('display', 'block');
  })
  .on('pointermove', (event, d) => {
    const chain = d
      .ancestors()
      .reverse()
      .slice(1)
      .map((n) => n.data.name)
      .filter(Boolean);
    const title = chain.length ? chain.join(' → ') : d.data.name;

    sbTooltip
      .html(
        `<div class="t-title">${title}</div>` +
          `<div class="t-sub">Count: ${(d.value ?? 0).toLocaleString()}</div>`
      )
      .style('left', `${event.clientX + 12}px`)
      .style('top', `${event.clientY + 12}px`);
  })
  .on('pointerleave', () => {
    sbTooltip.style('display', 'none');
  });

  // Hide default labels; show names only on hover via tooltip.
  labelsGroup.selectAll('*').remove();

  // Pick focus based on current selection (if still exists).
  let focus = root;
  if (state.sunburstSelection) {
    const found = findNodeBySelection(root, state.sunburstSelection);
    if (found) focus = found;
  }
  // Avoid zooming into leaves (would render an empty view when showing only 1 ring).
  if (focus && !focus.children) focus = focus.parent || root;

  // Apply focus immediately (no animation) when the data is rebuilt.
  zoomTo(focus, { animate: false });

  // Center circle: zoom out to parent.
  centerCircle.on('click', (event) => {
    event.stopPropagation();
    const parent = focus.parent || root;
    sunburstClicked(parent);
  });

  // Expose zoom helpers (breadcrumb reset, etc.)
  sunburstState.root = root;
  sunburstState.zoomToNode = (node, { animate = true } = {}) => zoomTo(node || root, { animate });
  sunburstState.getFocus = () => focus;

  function arcVisible(d) {
    return d.y0 >= 0 && d.y1 > d.y0 && d.y1 <= visibleRings && d.x1 > d.x0;
  }

  function updateCenterStyle() {
    centerCircle.classed('active', focus !== root);
    // Keep the clickable area comfortably large.
    centerCircle.attr('r', innerHole * 0.92);
  }

  function zoomTo(p, { animate = true } = {}) {
    focus = p;

    // Compute targets relative to the clicked node.
    root.each((d) => {
      d.target = {
        x0: Math.max(0, Math.min(1, (d.x0 - p.x0) / (p.x1 - p.x0))) * 2 * Math.PI,
        x1: Math.max(0, Math.min(1, (d.x1 - p.x0) / (p.x1 - p.x0))) * 2 * Math.PI,
        y0: Math.max(0, Math.min(visibleRings, d.y0 - p.depth - 1)),
        y1: Math.max(0, Math.min(visibleRings, d.y1 - p.depth - 1))
      };
    });

    updateCenterStyle();

    if (!animate) {
      root.each((d) => (d.current = d.target));
      paths
        .attr('d', (d) => arc(d.current))
        .attr('fill-opacity', (d) => (arcVisible(d.current) ? (d.children ? 0.85 : 0.65) : 0))
        .classed('selected', (d) => matchesSunburstSelection(d));
return;
    }

    const t = rootGroup.transition().duration(700);

    paths
      .transition(t)
      .tween('data', (d) => {
        const i = d3.interpolate(d.current, d.target);
        return (t) => (d.current = i(t));
      })
      .filter(function (d) {
        return +this.getAttribute('fill-opacity') || arcVisible(d.target);
      })
      .attr('fill-opacity', (d) => (arcVisible(d.target) ? (d.children ? 0.85 : 0.65) : 0))
      .attrTween('d', (d) => () => arc(d.current));

    // Labels are disabled (hover tooltip only).

    // Update selection stroke.
    paths.classed('selected', (d) => matchesSunburstSelection(d));
  }

  function sunburstClicked(node) {
    // 1) Update selection (drives filtering for other views)
    setSunburstSelectionFromNode(node);

    // 2) Zoom (visual drill-down)
    // Keep the view meaningful: don't zoom into leaves (no children to show).
    const zoomNode = node.depth === 0 ? root : (node.children ? node : (node.parent || root));
    zoomTo(zoomNode, { animate: true });

    // 3) Update other views WITHOUT rebuilding the sunburst (keeps animation smooth)
    render({ updateSunburst: false });
  }

  function setSunburstSelectionFromNode(node) {
    if (!node || node.depth === 0) {
      state.sunburstSelection = null;
      breadcrumb.text('All Regions');
      return;
    }

    const ancestors = node.ancestors().reverse().slice(1);
    state.sunburstSelection = {
      region: ancestors[0]?.data.name,
      country: ancestors[1]?.data.name,
      category: ancestors[2]?.data.name
    };

    const labelParts = ancestors.map((d) => d.data.name).filter(Boolean);
    breadcrumb.text(labelParts.length ? labelParts.join(' → ') : 'All Regions');
  }

  function findNodeBySelection(rootNode, selection) {
    if (!selection) return rootNode;
    let node = rootNode;

    if (selection.region) {
      node = (node.children || []).find((c) => c.data.name === selection.region);
      if (!node) return null;
    }
    if (selection.country) {
      node = (node.children || []).find((c) => c.data.name === selection.country);
      if (!node) return null;
    }
    if (selection.category) {
      node = (node.children || []).find((c) => c.data.name === selection.category);
      if (!node) return null;
    }

    return node;
  }

  function sunburstFill(d) {
    if (d.depth === 3) return categoryColor(d.data.name) ?? '#38bdf8';
    if (d.depth === 1) return regionColor(d.data.name) ?? '#475569';
    if (d.depth === 2) {
      const base = regionColor(d.ancestors()[1]?.data.name) ?? '#475569';
      const colored = d3.color(base);
      return colored ? colored.brighter(0.4) : '#94a3b8';
    }
    return '#475569';
  }
}

function buildHierarchy(data) {
  const nested = d3.rollup(
    data.flatMap((site) => site.countries.map((country) => ({ ...site, country }))),
    (sitesByCountry) =>
      d3.rollup(
        sitesByCountry,
        (sitesByCategory) => sitesByCategory.length,
        (site) => site.category
      ),
    (site) => site.region,
    (site) => site.country
  );

  return { name: 'World', children: rollupToChildren(nested) };
}

function rollupToChildren(map) {
  if (!(map instanceof Map)) {
    return [];
  }
  return Array.from(map, ([key, value]) => {
    if (value instanceof Map) {
      return { name: key, children: rollupToChildren(value) };
    }
    return { name: key, value };
  });
}

function handleSunburstClick(node) {
  const ancestors = node.ancestors().reverse().slice(1);
  const selection = {
    region: ancestors[0]?.data.name,
    country: ancestors[1]?.data.name,
    category: ancestors[2]?.data.name
  };
  const same =
    state.sunburstSelection &&
    state.sunburstSelection.region === selection.region &&
    state.sunburstSelection.country === selection.country &&
    state.sunburstSelection.category === selection.category;
  state.sunburstSelection = same ? null : selection;
  const labelParts = [];
  if (state.sunburstSelection?.region) labelParts.push(state.sunburstSelection.region);
  if (state.sunburstSelection?.country) labelParts.push(state.sunburstSelection.country);
  if (state.sunburstSelection?.category) labelParts.push(state.sunburstSelection.category);
  breadcrumb.text(labelParts.length ? labelParts.join(' → ') : 'All Regions');
  render();
}

function matchesSunburstSelection(node) {
  if (!state.sunburstSelection) return false;
  const path = node.ancestors().reverse().slice(1);
  if (state.sunburstSelection.category) {
    return (
      path[0]?.data.name === state.sunburstSelection.region &&
      path[1]?.data.name === state.sunburstSelection.country &&
      path[2]?.data.name === state.sunburstSelection.category
    );
  }
  if (state.sunburstSelection.country) {
    return (
      path[0]?.data.name === state.sunburstSelection.region &&
      path[1]?.data.name === state.sunburstSelection.country
    );
  }
  return path[0]?.data.name === state.sunburstSelection.region;
}

function getFilteredSites({ ignoreSunburst = false } = {}) {
  return sites.filter((site) => {
    if (site.year > state.year) return false;
    if (state.dangerOnly && !site.danger) return false;
    if (state.searchTerm) {
      const haystack = `${site.name} ${site.statesText}`.toLowerCase();
      if (!haystack.includes(state.searchTerm)) return false;
    }
    if (state.selectedStandards.size > 0) {
      if (state.standardMode === 'OR') {
        const hasAny = site.criteria.some((c) => state.selectedStandards.has(c));
        if (!hasAny) return false;
      } else {
        const hasAll = Array.from(state.selectedStandards).every((c) => site.criteria.includes(c));
        if (!hasAll) return false;
      }
    }
    if (!ignoreSunburst && state.sunburstSelection) {
      if (state.sunburstSelection.region && site.region !== state.sunburstSelection.region) return false;
      if (state.sunburstSelection.country) {
        const matchCountry = site.countries.includes(state.sunburstSelection.country);
        if (!matchCountry) return false;
      }
      if (state.sunburstSelection.category && site.category !== state.sunburstSelection.category) return false;
    }
    return true;
  });
}

function render({ updateSunburst: shouldUpdateSunburst = true } = {}) {
  const baseFiltered = getFilteredSites({ ignoreSunburst: true });
  currentFiltered = getFilteredSites({ ignoreSunburst: false });
  updateSummary(currentFiltered);
  updateMap(currentFiltered);
  updateTimeline(currentFiltered);
  if (shouldUpdateSunburst) {
    updateSunburst(baseFiltered);
  }
  updateBrushHighlight();
}

function updateSummary(data) {
  const countries = new Set();
  data.forEach((site) => site.countries.forEach((c) => countries.add(c)));
  const dangerCount = data.filter((site) => site.danger).length;
  summaryCounts.html(
    `<div>${data.length.toLocaleString()} sites | ${countries.size} countries | ${dangerCount} In Danger</div>`
  );
}

function updateLegends() {
  const mapLegend = d3.select('#mapLegend');
  const mapItems = categoryColor
    .domain()
    .map((key) => ({ label: categoryLabels[key] ?? key, color: categoryColor(key) }));
  mapLegend
    .selectAll('span')
    .data([...mapItems, { label: 'In Danger', color: 'transparent', stroke: '#f97316' }])
    .join('span')
    .html((d) => {
      const style = d.stroke
        ? `style="border: 2px solid ${d.stroke}; width:0.9rem; height:0.9rem; border-radius:0.2rem; background:transparent;"`
        : `style="background:${d.color}"`;
      return `<i ${style}></i>${d.label}`;
    });

  const legend = d3.select('#timelineLegend');
  const keys = state.viewMode === 'category' ? categoryColor.domain() : regionColor.domain();
  const colorScale = state.viewMode === 'category' ? categoryColor : regionColor;
  const items = keys.map((key) => ({
    label: state.viewMode === 'category' ? categoryLabels[key] ?? key : key,
    color: colorScale(key)
  }));
  if (state.showDangerEvents) {
    items.push({ label: 'Added to danger list (Y)', color: dangerColors.Y });
    items.push({ label: 'Removed from danger (R)', color: dangerColors.R });
  }
  legend
    .selectAll('span')
    .data(items)
    .join('span')
    .html((d) => `<i style="background:${d.color}"></i>${d.label}`);
}

function updateBrushHighlight() {
  if (mapSiteSelection) {
    mapSiteSelection.classed('brushed', (d) => isInBrushRange(d.year));
  }
  if (timelineBarSelection) {
    timelineBarSelection.classed('brushed', (d) => isInBrushRange(d.year));
  }
}

function isInBrushRange(year) {
  if (!state.brushRange) return false;
  return year >= state.brushRange[0] && year <= state.brushRange[1];
}

function getDimensions(node) {
  const { width, height } = node.getBoundingClientRect();
  return {
    width: width || 900,
    height: height || 400
  };
}
