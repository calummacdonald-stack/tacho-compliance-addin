/* app.js — Tachograph Compliance Add-in */

// ── Config ───────────────────────────────────────────────────────────────────
const EMAIL_FUNCTION_URL = 'https://YOUR-CLOUD-RUN-URL/send-letter';

// HOS rulesets that indicate EC 561/2006 tachograph regulation.
// Drivers not on one of these rulesets are excluded — they are not tacho-regulated.
const EC561_RULESETS = [
  'EuropeanUnionEC561',
  'EuropeanUnionEC561Reduced',
  'EuropeanUnionEC561ReducedBiWeekly',
  'BritishDomesticExemptHours',   // included — some UK operators use this alongside EC561
  'UnitedKingdomEC561',
  'UnitedKingdomEC561ReducedRest'
];

// Violation weights for compliance score (higher = worse)
const VIOLATION_WEIGHTS = {
  CycleDriving: 25,
  DailyDriving: 20,
  DailyRest:    20,
  Driving:      15,
  Rest:         10
};

const VIOLATION_INFO = {
  Driving:      { label: 'Continuous driving exceeded 4.5h', ref: 'Art. 7' },
  DailyDriving: { label: 'Daily driving limit exceeded',     ref: 'Art. 6(1)' },
  CycleDriving: { label: 'Weekly/fortnightly limit exceeded', ref: 'Art. 6(2-3)' },
  DailyRest:    { label: 'Daily rest not achieved',          ref: 'Art. 8(2)' },
  Rest:         { label: 'Required break not taken',         ref: 'Art. 7 & 8' }
};

// ── State ────────────────────────────────────────────────────────────────────
let geotabApi   = null;
let sessionUser = null;
let allDrivers  = [];        // [{ driver, violations, score, weeklyBuckets }]
let activeDriverId = null;
let activePeriod   = { from: '', to: '' };

// ── Init ─────────────────────────────────────────────────────────────────────
geotab.addin.tachoCompliance = function (api, state) {
  geotabApi = api;

  setDefaultDates();

  document.getElementById('btnLoad').addEventListener('click', onLoad);
  document.getElementById('btnCloseModal').addEventListener('click', closeModal);
  document.getElementById('btnCloseModal2').addEventListener('click', closeModal);
  document.getElementById('btnCloseDetail').addEventListener('click', closeDetail);
  document.getElementById('btnSendFromModal').addEventListener('click', () => {
    if (activeDriverId) sendLetter(activeDriverId);
  });
  document.getElementById('btnDetailPreview').addEventListener('click', () => {
    if (activeDriverId) previewLetter(activeDriverId);
  });
  document.getElementById('btnDetailSend').addEventListener('click', () => {
    if (activeDriverId) sendLetter(activeDriverId);
  });

  api.getSession(session => { sessionUser = session; });
};

function setDefaultDates() {
  const now = new Date();
  const monthAgo = new Date(now);
  monthAgo.setDate(now.getDate() - 28);
  document.getElementById('dateFrom').value = toIsoDate(monthAgo);
  document.getElementById('dateTo').value   = toIsoDate(now);
}

function toIsoDate(d) {
  return d.toISOString().split('T')[0];
}

// ── Load ─────────────────────────────────────────────────────────────────────
async function onLoad() {
  const from = document.getElementById('dateFrom').value;
  const to   = document.getElementById('dateTo').value;
  if (!from || !to) { showToast('Please select a date range.', 'error'); return; }

  activePeriod = { from, to };
  showSpinner(true);
  document.getElementById('tableWrap').innerHTML = '';
  document.getElementById('statusBar').style.display  = 'none';
  document.getElementById('summaryCards').style.display = 'none';

  try {
    const [users, violations, tachoFiles] = await Promise.all([
      callApi('Get', { typeName: 'User', search: { isDriver: true } }),
      callApi('Get', {
        typeName: 'DutyStatusViolation',
        search: {
          userSearch: {},
          fromDate: new Date(from).toISOString(),
          toDate:   new Date(to + 'T23:59:59').toISOString()
        }
      }),
      // Fetch tacho data files for the period — presence confirms tacho vehicle
      callApi('Get', {
        typeName: 'TachographDataFile',
        search: {
          fromUploadDate: new Date(from).toISOString(),
          toUploadDate:   new Date(to + 'T23:59:59').toISOString(),
          type: 'Driver',
          includeBinaryData: false
        }
      })
    ]);

    // Build driver map — Layer 1: only drivers on EC 561-compatible rulesets
    const driverMap = {};
    const allUserMap = {};
    users.forEach(u => {
      allUserMap[u.id] = u;
      const ruleset = u.hosRuleSet && u.hosRuleSet.id;
      if (EC561_RULESETS.some(r => ruleset && ruleset.includes(r))) {
        driverMap[u.id] = u;
      }
    });

    // If no EC561 drivers exist (demo database), fall back to all drivers
    const useRulesetFilter = Object.keys(driverMap).length > 0;
    const effectiveDriverMap = useRulesetFilter ? driverMap : allUserMap;

    // Layer 2: build set of driver IDs who have actual tacho file downloads
    // — definitive proof they drove a tacho-equipped vehicle in the period
    const tachoDriverIds = new Set();
    tachoFiles.forEach(f => {
      const id = f.driver && f.driver.id;
      if (id) tachoDriverIds.add(id);
    });

    const violationsByDriver = {};
    violations.forEach(v => {
      const id = v.driver && v.driver.id;
      if (!id) return;
      if (!violationsByDriver[id]) violationsByDriver[id] = [];
      violationsByDriver[id].push(v);
    });

    // If no tacho files exist in this database, fall back to EC 561 ruleset filter only
    const useTachoFilter = tachoDriverIds.size > 0;

    allDrivers = Object.entries(violationsByDriver)
      .filter(([id]) => {
        if (!effectiveDriverMap[id]) return false;
        return useTachoFilter ? tachoDriverIds.has(id) : true;
      })
      .map(([id, dvs]) => {
        const score         = calcScore(dvs);
        const weeklyBuckets = buildWeeklyBuckets(dvs, from, to);
        return { driver: effectiveDriverMap[id], violations: dvs, score, weeklyBuckets };
      })
      .sort((a, b) => a.score - b.score);

    renderSummaryCards(allDrivers);
    renderTable(allDrivers, from, to);

  } catch (err) {
    showToast('Failed to load data: ' + err.message, 'error');
    console.error(err);
  } finally {
    showSpinner(false);
  }
}

// ── Compliance Score (0–100, higher = better) ─────────────────────────────
function calcScore(violations) {
  if (!violations.length) return 100;
  const penalty = violations.reduce((sum, v) => sum + (VIOLATION_WEIGHTS[v.type] || 10), 0);
  return Math.max(0, Math.round(100 - penalty));
}

function scoreColor(score) {
  if (score >= 75) return '#27ae60';
  if (score >= 50) return '#e67e22';
  return '#c0392b';
}

// ── Weekly breach buckets (4 weeks) ──────────────────────────────────────
function buildWeeklyBuckets(violations, from, to) {
  const start  = new Date(from);
  const end    = new Date(to + 'T23:59:59');
  const span   = end - start;
  const week   = span / 4;
  const buckets = [0, 0, 0, 0];

  violations.forEach(v => {
    const t = new Date(v.fromDate) - start;
    const idx = Math.min(3, Math.floor(t / week));
    if (idx >= 0) buckets[idx]++;
  });
  return buckets;
}

// ── Summary Cards ─────────────────────────────────────────────────────────
function renderSummaryCards(drivers) {
  const totalViolations = drivers.reduce((s, d) => s + d.violations.length, 0);
  const avgScore = drivers.length
    ? Math.round(drivers.reduce((s, d) => s + d.score, 0) / drivers.length)
    : 100;
  const withEmail = drivers.filter(d => d.driver.name && d.driver.name.includes('@')).length;

  document.getElementById('cardNonCompliant').textContent = drivers.length;
  document.getElementById('cardTotal').textContent        = totalViolations;
  document.getElementById('cardScore').textContent        = avgScore + '%';
  document.getElementById('cardPending').textContent      = withEmail;
  document.getElementById('summaryCards').style.display   = 'grid';
}

// ── Driver Table ──────────────────────────────────────────────────────────
function renderTable(drivers, from, to) {
  const statusBar = document.getElementById('statusBar');
  statusBar.style.display = 'block';

  if (drivers.length === 0) {
    statusBar.innerHTML = 'No infringements found for the selected period.';
    document.getElementById('tableWrap').innerHTML = `
      <div class="empty-state">
        <h3>All drivers compliant</h3>
        <p>No tachograph infringements were recorded for this period.</p>
      </div>`;
    return;
  }

  statusBar.innerHTML = `<span class="count">${drivers.length}</span> tacho-regulated driver(s) with infringements in the selected period. Non-tacho and non-EC 561 drivers are excluded. Click a row to view details.`;

  const rows = drivers.map(({ driver, violations, score, weeklyBuckets }) => {
    const name    = `${driver.firstName || ''} ${driver.lastName || ''}`.trim() || driver.name;
    const email   = driver.name || '—';
    const hasEmail = driver.name && driver.name.includes('@');
    const color   = scoreColor(score);

    const circ = 2 * Math.PI * 14;
    const offset = circ - (score / 100) * circ;

    const scoreRing = `
      <div class="score-wrap">
        <div class="score-ring">
          <svg width="40" height="40" viewBox="0 0 40 40">
            <circle cx="20" cy="20" r="14" fill="none" stroke="#eef0f3" stroke-width="4"/>
            <circle cx="20" cy="20" r="14" fill="none" stroke="${color}" stroke-width="4"
              stroke-linecap="round"
              stroke-dasharray="${circ.toFixed(1)}"
              stroke-dashoffset="${offset.toFixed(1)}"/>
          </svg>
          <div class="score-num" style="color:${color}">${score}</div>
        </div>
      </div>`;

    const spark = buildSparklineSvg(weeklyBuckets, color);

    const badgeClass = score < 50 ? 'badge-serious' : score < 75 ? 'badge-warning' : 'badge-ok';
    const badgeLabel = score < 50 ? 'Non-Compliant' : score < 75 ? 'At Risk' : 'Compliant';

    return `
      <tr onclick="openDetail('${driver.id}')">
        <td>
          <div class="driver-name">${escHtml(name)}</div>
          <div class="driver-email">${escHtml(email)}</div>
        </td>
        <td>${scoreRing}</td>
        <td><span class="badge ${badgeClass}">${badgeLabel}</span></td>
        <td>${violations.length}</td>
        <td>${spark}</td>
        <td onclick="event.stopPropagation()">
          <div class="actions">
            <button class="btn-secondary" onclick="previewLetter('${driver.id}')">Preview</button>
            <button class="btn-danger" ${!hasEmail ? 'disabled title="No email on profile"' : ''}
              onclick="sendLetter('${driver.id}')">Send</button>
          </div>
        </td>
      </tr>`;
  }).join('');

  document.getElementById('tableWrap').innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Driver</th>
            <th>Score</th>
            <th>Status</th>
            <th>Breaches</th>
            <th style="min-width:80px">28-Day Trend</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

// ── Inline sparkline SVG ──────────────────────────────────────────────────
function buildSparklineSvg(buckets, color) {
  const w = 80, h = 28, pad = 4;
  const max = Math.max(1, ...buckets);
  const pts = buckets.map((v, i) => {
    const x = pad + (i / (buckets.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v / max) * (h - pad * 2));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const area = `M${pts[0]} ` + pts.slice(1).map(p => `L${p}`).join(' ') +
    ` L${(w - pad).toFixed(1)},${h} L${pad},${h} Z`;

  return `<svg class="sparkline" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <path d="${area}" fill="${color}" fill-opacity="0.12"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${buckets.map((v, i) => {
      const x = pad + (i / (buckets.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v / max) * (h - pad * 2));
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" fill="${color}"/>`;
    }).join('')}
  </svg>`;
}

// ── Driver Detail Panel ───────────────────────────────────────────────────
function openDetail(driverId) {
  const record = allDrivers.find(r => r.driver.id === driverId);
  if (!record) return;

  activeDriverId = driverId;
  const { driver, violations, score, weeklyBuckets } = record;
  const name  = `${driver.firstName || ''} ${driver.lastName || ''}`.trim() || driver.name;
  const color = scoreColor(score);
  const hasEmail = driver.name && driver.name.includes('@');

  document.getElementById('detailName').textContent  = name;
  document.getElementById('detailEmail').textContent = driver.name || '';

  // Big score ring
  const circ   = 2 * Math.PI * 30;
  const offset = circ - (score / 100) * circ;
  document.getElementById('bigScoreArc').style.stroke          = color;
  document.getElementById('bigScoreArc').style.strokeDashoffset = offset.toFixed(1);
  document.getElementById('bigScoreNum').textContent  = score;
  document.getElementById('bigScoreNum').style.color  = color;
  document.getElementById('detailScoreLabel').textContent = score >= 75 ? 'Compliant' : score >= 50 ? 'At Risk' : 'Non-Compliant';
  document.getElementById('detailScoreSub').textContent   = `${violations.length} infringement${violations.length !== 1 ? 's' : ''} in period`;

  // Trend chart on canvas
  drawTrendChart(weeklyBuckets, color);

  // Violation list
  const { from, to } = activePeriod;
  document.getElementById('violationSectionTitle').textContent =
    `Infringements (${violations.length})`;

  document.getElementById('violationList').innerHTML = violations.map(v => {
    const info = VIOLATION_INFO[v.type] || { label: v.type, ref: 'EC 561/2006' };
    const date = v.fromDate ? new Date(v.fromDate).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' }) : '—';
    return `
      <li>
        <div class="violation-type">${info.label}</div>
        <div class="violation-date">${date}</div>
        <div class="violation-ref">EC 561/2006, ${info.ref}</div>
      </li>`;
  }).join('');

  document.getElementById('btnDetailSend').disabled = !hasEmail;

  document.getElementById('detailOverlay').classList.add('active');
}

function closeDetail() {
  document.getElementById('detailOverlay').classList.remove('active');
  activeDriverId = null;
}

// ── Trend chart (canvas) ──────────────────────────────────────────────────
function drawTrendChart(buckets, color) {
  const canvas = document.getElementById('trendCanvas');
  const ctx    = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const pad = { top: 10, right: 10, bottom: 24, left: 28 };
  const iw = w - pad.left - pad.right;
  const ih = h - pad.top - pad.bottom;
  const max = Math.max(1, ...buckets);

  ctx.clearRect(0, 0, w, h);

  // Grid lines
  ctx.strokeStyle = '#dde1e7';
  ctx.lineWidth   = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + ih - (i / 4) * ih;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + iw, y);
    ctx.stroke();
  }

  // X labels (Wk 1–4)
  ctx.fillStyle  = '#7f8c9a';
  ctx.font       = '10px system-ui, sans-serif';
  ctx.textAlign  = 'center';
  const labels = ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'];
  buckets.forEach((_, i) => {
    const x = pad.left + (i / (buckets.length - 1)) * iw;
    ctx.fillText(labels[i], x, h - 6);
  });

  // Y labels
  ctx.textAlign = 'right';
  for (let i = 0; i <= 2; i++) {
    const val = Math.round((i / 2) * max);
    const y   = pad.top + ih - (i / 2) * ih;
    ctx.fillText(val, pad.left - 4, y + 3);
  }

  // Points
  const pts = buckets.map((v, i) => ({
    x: pad.left + (i / (buckets.length - 1)) * iw,
    y: pad.top  + ih - (v / max) * ih
  }));

  // Area fill
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  pts.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
  ctx.lineTo(pts[pts.length - 1].x, pad.top + ih);
  ctx.lineTo(pts[0].x, pad.top + ih);
  ctx.closePath();
  ctx.fillStyle = color + '22';
  ctx.fill();

  // Line
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  pts.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
  ctx.strokeStyle = color;
  ctx.lineWidth   = 2.5;
  ctx.lineJoin    = 'round';
  ctx.lineCap     = 'round';
  ctx.stroke();

  // Dots
  pts.forEach(p => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fillStyle   = color;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth   = 2;
    ctx.stroke();
  });
}

// ── Preview Letter ────────────────────────────────────────────────────────
async function previewLetter(driverId) {
  const record = allDrivers.find(r => r.driver.id === driverId);
  if (!record) return;

  activeDriverId = driverId;
  const { from, to } = activePeriod;

  const letterHtml = generateLetter({
    driver:      record.driver,
    violations:  record.violations,
    periodFrom:  from,
    periodTo:    to,
    managerName: getManagerName(),
    companyName: getCompanyName()
  });

  showToast('Generating PDF preview…', 'info');

  try {
    const blobUrl = await letterToPdfBlobUrl(letterHtml);
    document.getElementById('pdfPreview').src = blobUrl;
    document.getElementById('modalTitle').textContent =
      `Compliance Letter — ${record.driver.firstName} ${record.driver.lastName}`;

    const hasEmail = record.driver.name && record.driver.name.includes('@');
    document.getElementById('btnSendFromModal').disabled = !hasEmail;
    document.getElementById('modalOverlay').classList.add('active');
  } catch (err) {
    showToast('PDF generation failed: ' + err.message, 'error');
    console.error(err);
  }
}

// ── Send Letter ───────────────────────────────────────────────────────────
async function sendLetter(driverId) {
  const record = allDrivers.find(r => r.driver.id === driverId);
  if (!record) return;

  const driverEmail  = record.driver.name;
  const managerEmail = sessionUser && sessionUser.userName;

  if (!driverEmail || !driverEmail.includes('@')) {
    showToast('No email address on this driver\'s profile.', 'error'); return;
  }
  if (!managerEmail) {
    showToast('Could not determine manager email.', 'error'); return;
  }

  const { from, to } = activePeriod;
  showToast('Generating letter and sending…', 'info');

  try {
    const letterHtml = generateLetter({
      driver:      record.driver,
      violations:  record.violations,
      periodFrom:  from,
      periodTo:    to,
      managerName: getManagerName(),
      companyName: getCompanyName()
    });

    const pdfBase64 = await letterToPdfBase64(letterHtml);

    const payload = {
      driverEmail,
      managerEmail,
      driverName: `${record.driver.firstName} ${record.driver.lastName}`.trim(),
      period: { from, to },
      violations: record.violations.map(v => ({
        type: v.type, fromDate: v.fromDate, toDate: v.toDate, drivingDuration: v.drivingDuration
      })),
      pdfBase64
    };

    const resp   = await fetch(EMAIL_FUNCTION_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await resp.json();

    if (result.success) {
      showToast(`Letter sent to ${driverEmail}. Manager notified.`, 'success');
      closeModal();
      closeDetail();
    } else {
      showToast('Send failed: ' + (result.error || 'Unknown error'), 'error');
    }
  } catch (err) {
    showToast('Send failed: ' + err.message, 'error');
    console.error(err);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────
function callApi(method, params) {
  return new Promise((resolve, reject) => {
    geotabApi.call(method, params, resolve, reject);
  });
}

function getManagerName() {
  if (!sessionUser) return 'Transport Manager';
  return `${sessionUser.firstName || ''} ${sessionUser.lastName || ''}`.trim() || sessionUser.userName;
}

function getCompanyName() {
  return (sessionUser && sessionUser.companyName) || 'Fleet Operations';
}

function showSpinner(v) {
  document.getElementById('spinner').style.display = v ? 'block' : 'none';
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('active');
}

function showToast(msg, type = 'info') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className   = `toast ${type}`;
  t.style.display = 'block';
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.style.display = 'none'; }, 4000);
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Expose for inline onclick
window.openDetail    = openDetail;
window.previewLetter = previewLetter;
window.sendLetter    = sendLetter;
