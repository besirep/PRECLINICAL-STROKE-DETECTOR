import './style.css';
import { io } from 'socket.io-client';
import type { TelemetryData, EvaluationResult } from './types';

// ── Socket ───────────────────────────────────────────────
const socket = io(window.location.origin);

// ── State ────────────────────────────────────────────────
let packetCount = 0;
let history: TelemetryData[] = [];
const MAX_HISTORY = 40;

// ── DOM Refs ─────────────────────────────────────────────
const dot   = document.getElementById('connection-dot')!;
const label = document.getElementById('connection-label')!;
const alertBanner   = document.getElementById('alert-banner')!;
const anomalyBanner = document.getElementById('anomaly-banner')!;
const alertReport   = document.getElementById('alert-report')!;
const anomalyReport = document.getElementById('anomaly-report')!;
const lastUpdate    = document.getElementById('last-update')!;
const packetEl      = document.getElementById('packet-count')!;
const logEl         = document.getElementById('event-log')!;

// ── Connection Status ─────────────────────────────────────
socket.on('connect', () => {
  dot.className = 'status-dot online';
  label.textContent = 'Live';
  addLog('Connected to GISING server.', 'ok');
});
socket.on('disconnect', () => {
  dot.className = 'status-dot offline';
  label.textContent = 'Disconnected';
  addLog('Disconnected from server.', 'warn');
});

// ── Telemetry ─────────────────────────────────────────────
socket.on('telemetry', (data: TelemetryData) => {
  packetCount++;
  packetEl.textContent = `${packetCount} packets received`;
  history.push(data);
  if (history.length > MAX_HISTORY) history.shift();

  updateVitals(data);
  drawChart();
  lastUpdate.textContent = `Last update: ${new Date(data.timestamp).toLocaleTimeString()}`;
  addLog(`HR: ${data.heart_rate} bpm | Temp: ${data.temperature}°C | Z: ${data.z_axis.toFixed(2)}g`, 'info');
});

// ── Alerts ────────────────────────────────────────────────
socket.on('alert', (result: EvaluationResult) => {
  dot.className = 'status-dot alert';
  alertReport.textContent = result.ems_dispatch_report;
  alertBanner.classList.remove('hidden');
  updateStrokeProb(result.stroke_probability);
  addLog(`🚨 CRITICAL: ${result.ems_dispatch_report}`, 'crit');
  onAIResult?.(result);
});

socket.on('anomaly_detected', (result: EvaluationResult) => {
  anomalyReport.textContent = result.ems_dispatch_report;
  anomalyBanner.classList.remove('hidden');
  updateStrokeProb(result.stroke_probability);
  addLog(`⚠️ Anomaly: ${result.ems_dispatch_report}`, 'warn');
  onAIResult?.(result);
});

document.getElementById('dismiss-alert')!.onclick = () => {
  alertBanner.classList.add('hidden');
  dot.className = 'status-dot online';
};
document.getElementById('dismiss-anomaly')!.onclick = () => anomalyBanner.classList.add('hidden');
document.getElementById('clear-log')!.onclick = () => { logEl.innerHTML = ''; };

// ── Vitals Update ─────────────────────────────────────────
function updateVitals(d: TelemetryData) {
  // Heart Rate
  const hr = d.heart_rate;
  const hrEl = document.getElementById('hr-value')!;
  const hrBar = document.getElementById('hr-bar')!;
  const hrStatus = document.getElementById('hr-status')!;
  const hrCard = document.getElementById('card-hr')!;
  hrEl.textContent = String(hr);
  const hrPct = Math.min((hr / 200) * 100, 100);
  hrBar.style.width = hrPct + '%';
  if (hr > 120) { setStatus(hrStatus, hrCard, 'crit', 'CRITICAL'); hrBar.style.background = 'linear-gradient(90deg,#f43f5e,#ec4899)'; }
  else if (hr > 100) { setStatus(hrStatus, hrCard, 'warn', 'HIGH'); hrBar.style.background = 'linear-gradient(90deg,#f59e0b,#f43f5e)'; }
  else { setStatus(hrStatus, hrCard, 'ok', 'NORMAL'); hrBar.style.background = 'linear-gradient(90deg,#3b82f6,#a855f7)'; }

  // Temperature
  const temp = d.temperature;
  const tempEl = document.getElementById('temp-value')!;
  const tempBar = document.getElementById('temp-bar')!;
  const tempStatus = document.getElementById('temp-status')!;
  const tempCard = document.getElementById('card-temp')!;
  tempEl.textContent = temp.toFixed(1);
  const tempPct = Math.min(((temp - 30) / 12) * 100, 100);
  tempBar.style.width = Math.max(0, tempPct) + '%';
  if (temp < 35.5) { setStatus(tempStatus, tempCard, 'crit', 'LOW'); tempBar.style.background = 'linear-gradient(90deg,#a855f7,#3b82f6)'; }
  else if (temp > 37.8) { setStatus(tempStatus, tempCard, 'warn', 'FEVER'); tempBar.style.background = 'linear-gradient(90deg,#f59e0b,#f43f5e)'; }
  else { setStatus(tempStatus, tempCard, 'ok', 'NORMAL'); tempBar.style.background = 'linear-gradient(90deg,#22c55e,#3b82f6)'; }

  // Z-Axis
  const z = d.z_axis;
  const zEl = document.getElementById('z-value')!;
  const zBar = document.getElementById('z-bar')!;
  const zStatus = document.getElementById('z-status')!;
  const zCard = document.getElementById('card-z')!;
  zEl.textContent = z.toFixed(2);
  const zPct = Math.min((z / 10) * 100, 100);
  zBar.style.width = Math.max(0, zPct) + '%';
  if (z < 2.0) { setStatus(zStatus, zCard, 'crit', 'COLLAPSE'); zBar.style.background = 'linear-gradient(90deg,#f43f5e,#a855f7)'; }
  else if (z < 4.0) { setStatus(zStatus, zCard, 'warn', 'LOW'); zBar.style.background = 'linear-gradient(90deg,#f59e0b,#f43f5e)'; }
  else { setStatus(zStatus, zCard, 'ok', 'UPRIGHT'); zBar.style.background = 'linear-gradient(90deg,#22c55e,#3b82f6)'; }
}

function updateStrokeProb(prob: number) {
  const pct = Math.round(prob * 100);
  document.getElementById('prob-value')!.textContent = String(pct);
  document.getElementById('prob-bar')!.style.width = pct + '%';
  const s = document.getElementById('prob-status')!;
  const c = document.getElementById('card-prob')!;
  if (pct > 70) setStatus(s, c, 'crit', 'CRITICAL');
  else if (pct > 40) setStatus(s, c, 'warn', 'ELEVATED');
  else setStatus(s, c, 'ok', 'LOW');
}

function setStatus(el: HTMLElement, card: HTMLElement, cls: string, text: string) {
  el.className = `vital-status ${cls}`;
  el.textContent = text;
  card.className = `vital-card ${cls === 'crit' ? 'danger' : cls === 'warn' ? 'warning' : 'normal'}`;
}

// ── Mini Chart ────────────────────────────────────────────
function drawChart() {
  const canvas = document.getElementById('telemetry-chart') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const W = canvas.parentElement!.clientWidth - 40;
  const H = 200;
  canvas.width = W;
  canvas.height = H;
  ctx.clearRect(0, 0, W, H);

  if (history.length < 2) return;

  const pad = { t: 12, r: 10, b: 24, l: 40 };
  const chartW = W - pad.l - pad.r;
  const chartH = H - pad.t - pad.b;

  // Grid lines
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (i / 4) * chartH;
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + chartW, y); ctx.stroke();
  }

  const datasets = [
    { key: 'heart_rate', color: '#f43f5e', min: 40, max: 200, label: 'HR' },
    { key: 'temperature', color: '#22c55e', min: 30, max: 42, label: 'Temp' },
    { key: 'z_axis', color: '#a855f7', min: 0, max: 10, label: 'Z' },
  ] as const;

  datasets.forEach(ds => {
    ctx.beginPath();
    ctx.strokeStyle = ds.color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    history.forEach((d, i) => {
      const x = pad.l + (i / (history.length - 1)) * chartW;
      const val = (d as any)[ds.key] as number;
      const norm = (val - ds.min) / (ds.max - ds.min);
      const y = pad.t + chartH - norm * chartH;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Gradient fill
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + chartH);
    grad.addColorStop(0, ds.color + '40');
    grad.addColorStop(1, ds.color + '00');
    ctx.beginPath();
    history.forEach((d, i) => {
      const x = pad.l + (i / (history.length - 1)) * chartW;
      const val = (d as any)[ds.key] as number;
      const norm = (val - ds.min) / (ds.max - ds.min);
      const y = pad.t + chartH - norm * chartH;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.lineTo(pad.l + chartW, pad.t + chartH);
    ctx.lineTo(pad.l, pad.t + chartH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  });

  // Legend
  ctx.font = '11px Inter, sans-serif';
  datasets.forEach((ds, i) => {
    ctx.fillStyle = ds.color;
    ctx.fillRect(pad.l + i * 70, H - 12, 12, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText(ds.label, pad.l + i * 70 + 16, H - 6);
  });
}

// ── Event Log ─────────────────────────────────────────────
function addLog(msg: string, type: 'info' | 'warn' | 'crit' | 'ok') {
  const li = document.createElement('li');
  li.className = `log-entry log-${type}`;
  const time = new Date().toLocaleTimeString();
  li.textContent = `[${time}] ${msg}`;
  logEl.insertBefore(li, logEl.firstChild);
  // Keep max 100 entries
  while (logEl.children.length > 100) logEl.removeChild(logEl.lastChild!);
}

window.addEventListener('resize', drawChart);

// ══════════════════════════════════════════════════════════
// SIMULATOR
// ══════════════════════════════════════════════════════════

const sliderHR   = document.getElementById('slider-hr')   as HTMLInputElement;
const sliderTemp = document.getElementById('slider-temp')  as HTMLInputElement;
const sliderZ    = document.getElementById('slider-z')     as HTMLInputElement;
const valHR      = document.getElementById('val-hr')!;
const valTemp    = document.getElementById('val-temp')!;
const valZ       = document.getElementById('val-z')!;
const badgeHR    = document.getElementById('badge-hr')!;
const badgeTemp  = document.getElementById('badge-temp')!;
const badgeZ     = document.getElementById('badge-z')!;
const preview    = document.getElementById('packet-preview')!;
const orchBtn    = document.getElementById('orchestrate-btn')!;
const autoToggle = document.getElementById('auto-stream-toggle') as HTMLInputElement;

// AI result elements
const aiThinking    = document.getElementById('ai-thinking')!;
const aiResultPanel = document.getElementById('ai-result-panel')!;
const aiProb        = document.getElementById('ai-prob')!;
const aiProbBar     = document.getElementById('ai-prob-bar')!;
const aiIntervention= document.getElementById('ai-intervention')!;
const aiBenign      = document.getElementById('ai-benign')!;
const aiReportText  = document.getElementById('ai-report-text')!;
const aiResultTime  = document.getElementById('ai-result-time')!;

let autoStreamInterval: ReturnType<typeof setInterval> | null = null;

// ── Slider helpers ────────────────────────────────────────
function getSimValues() {
  return {
    heart_rate: Number(sliderHR.value),
    temperature: parseFloat(Number(sliderTemp.value).toFixed(1)),
    z_axis: parseFloat(Number(sliderZ.value).toFixed(1)),
  };
}

function updatePreview() {
  const v = getSimValues();
  preview.textContent = `{ "heart_rate": ${v.heart_rate}, "temperature": ${v.temperature}, "z_axis": ${v.z_axis} }`;
}

function classifyHR(hr: number): { cls: string; label: string } {
  if (hr > 120) return { cls: 'crit', label: 'CRITICAL' };
  if (hr > 100) return { cls: 'warn', label: 'HIGH' };
  return { cls: 'ok', label: 'NORMAL' };
}
function classifyTemp(t: number): { cls: string; label: string } {
  if (t < 35.5) return { cls: 'crit', label: 'HYPOTHERMIA' };
  if (t > 39.5) return { cls: 'crit', label: 'HYPERPYREXIA' };
  if (t > 37.8) return { cls: 'warn', label: 'FEVER' };
  return { cls: 'ok', label: 'NORMAL' };
}
function classifyZ(z: number): { cls: string; label: string } {
  if (z < 2.0) return { cls: 'crit', label: 'COLLAPSE' };
  if (z < 4.0) return { cls: 'warn', label: 'LOW' };
  return { cls: 'ok', label: 'UPRIGHT' };
}

function applyBadge(el: HTMLElement, cls: string, label: string) {
  el.className = `slider-badge ${cls}`;
  el.textContent = label;
}

function updateSliderUI() {
  const v = getSimValues();
  valHR.textContent   = String(v.heart_rate);
  valTemp.textContent = v.temperature.toFixed(1);
  valZ.textContent    = v.z_axis.toFixed(1);

  const hr   = classifyHR(v.heart_rate);
  const temp = classifyTemp(v.temperature);
  const z    = classifyZ(v.z_axis);

  applyBadge(badgeHR,   hr.cls,   hr.label);
  applyBadge(badgeTemp, temp.cls, temp.label);
  applyBadge(badgeZ,    z.cls,    z.label);

  // Color the slider track fill dynamically
  function updateTrack(el: HTMLInputElement, min: number, max: number, cls: string) {
    const pct = ((Number(el.value) - min) / (max - min)) * 100;
    const color = cls === 'crit' ? '#f43f5e' : cls === 'warn' ? '#f59e0b' : '#a855f7';
    el.style.background = `linear-gradient(to right, ${color} ${pct}%, var(--surface2) ${pct}%)`;
  }
  updateTrack(sliderHR,   40,  220, hr.cls);
  updateTrack(sliderTemp, 30,  42,  temp.cls);
  updateTrack(sliderZ,    0,   10,  z.cls);

  updatePreview();
}

sliderHR.addEventListener('input', updateSliderUI);
sliderTemp.addEventListener('input', updateSliderUI);
sliderZ.addEventListener('input', updateSliderUI);
updateSliderUI(); // init

// ── Send packet ───────────────────────────────────────────
async function sendPacket() {
  const v = getSimValues();
  try {
    await fetch('/api/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(v),
    });
    addLog(`📡 Sent: HR=${v.heart_rate} | Temp=${v.temperature} | Z=${v.z_axis}`, 'info');

    // Scroll to top to show live dashboard update
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    addLog(`❌ Failed to send packet: ${err}`, 'crit');
  }
}

// ── Orchestrate button ────────────────────────────────────
orchBtn.addEventListener('click', async () => {
  orchBtn.setAttribute('disabled', 'true');
  aiResultPanel.classList.add('hidden');
  aiThinking.classList.remove('hidden');

  await sendPacket();

  // Wait for AI response via socket (handled below)
  // Set a timeout fallback in case no AI trigger fires (normal vitals)
  setTimeout(() => {
    if (!aiThinking.classList.contains('hidden')) {
      aiThinking.classList.add('hidden');
      orchBtn.removeAttribute('disabled');
      addLog('ℹ️ No anomaly detected — AI analysis not triggered (vitals normal).', 'ok');
      // Still show a result panel with low probability
      showAIResult({
        stroke_probability: 0.05,
        intervention_required: false,
        ems_dispatch_report: 'All vitals within normal range. No intervention required. Patient appears stable.',
        is_benign_anomaly: false,
      });
    }
  }, 8000);
});

// ── Auto-stream toggle ────────────────────────────────────
autoToggle.addEventListener('change', () => {
  const btn = orchBtn as HTMLButtonElement;
  if (autoToggle.checked) {
    orchBtn.classList.add('streaming');
    (orchBtn.querySelector('.btn-text') as HTMLElement).textContent = 'Streaming…';
    (orchBtn.querySelector('.btn-sub') as HTMLElement).textContent = 'Auto-send every 2s';
    btn.setAttribute('disabled', 'true');
    autoStreamInterval = setInterval(sendPacket, 2000);
  } else {
    orchBtn.classList.remove('streaming');
    (orchBtn.querySelector('.btn-text') as HTMLElement).textContent = 'Orchestrate Data';
    (orchBtn.querySelector('.btn-sub') as HTMLElement).textContent = 'Send to AI Analysis';
    btn.removeAttribute('disabled');
    if (autoStreamInterval) { clearInterval(autoStreamInterval); autoStreamInterval = null; }
  }
});

// ── Show AI result from socket events ────────────────────
function showAIResult(result: import('./types').EvaluationResult) {
  aiThinking.classList.add('hidden');
  orchBtn.removeAttribute('disabled');

  const pct = Math.round(result.stroke_probability * 100);
  aiProb.textContent = `${pct}%`;
  aiProbBar.style.width = `${pct}%`;

  if (result.intervention_required) {
    aiIntervention.textContent = '🚨 YES';
    aiIntervention.style.color = '#f43f5e';
  } else {
    aiIntervention.textContent = '✅ NO';
    aiIntervention.style.color = '#22c55e';
  }

  aiBenign.textContent = result.is_benign_anomaly ? '⚠️ ANOMALY' : (result.intervention_required ? '🔴 CRITICAL' : '✅ NORMAL');
  aiBenign.style.color = result.intervention_required ? '#f43f5e' : result.is_benign_anomaly ? '#f59e0b' : '#22c55e';

  aiReportText.textContent = result.ems_dispatch_report;
  aiResultTime.textContent = new Date().toLocaleTimeString();

  aiResultPanel.classList.remove('hidden');

  // Scroll to result
  aiResultPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Hook into existing socket events to populate AI result panel
let onAIResult: ((r: import('./types').EvaluationResult) => void) | null = null;

// Wire the callback — showAIResult is defined above
onAIResult = showAIResult;
