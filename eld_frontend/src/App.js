import React, { useState, useRef, useEffect } from 'react';
import axios from 'axios';
import { MapContainer, TileLayer, Marker, Popup, Polyline } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Fix leaflet default marker icon
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const API = 'http://localhost:8000/api/plan/';

const STATUS_COLORS = {
  off_duty:  '#64748b',
  sleeper:   '#7c3aed',
  driving:   '#16a34a',
  on_duty:   '#d97706',
};
const STATUS_LABELS = {
  off_duty: '1. Off Duty',
  sleeper:  '2. Sleeper Berth',
  driving:  '3. Driving',
  on_duty:  '4. On Duty (Not Driving)',
};
const STATUS_ROWS = ['off_duty','sleeper','driving','on_duty'];
const STOP_ICONS = {
  drive:      '🚛', pickup: '📦', dropoff: '🏁',
  fuel:       '⛽', on_duty: '📋', off_duty: '😴',
  rest_break: '☕',
};
const STOP_COLORS = {
  drive: '#16a34a', pickup: '#2563eb', dropoff: '#dc2626',
  fuel: '#d97706', on_duty: '#7c3aed', off_duty: '#475569',
  rest_break: '#0891b2',
};

// ── ELD Log Sheet Renderer ────────────────────────────────────────────────
function ELDLogSheet({ log, index }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !log) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // ── Header ──
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(0, 0, W, 50);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px Arial';
    ctx.fillText("DRIVER'S DAILY LOG", 20, 22);
    ctx.font = '11px Arial';
    ctx.fillText('(24 hours — One Calendar Day)', 20, 38);
    ctx.fillText(`${log.date_label}  —  Original: File at home terminal`, W/2, 22);
    ctx.fillText('Duplicate: Driver retains for 8 days', W/2, 36);

    // ── Info boxes ──
    const infoY = 60;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.font = '10px Arial';
    ctx.fillStyle = '#1e293b';

    const drawBox = (label, value, x, y, w, h) => {
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#64748b';
      ctx.font = '8px Arial';
      ctx.fillText(label, x + 4, y + 10);
      ctx.fillStyle = '#1e293b';
      ctx.font = '11px Arial';
      ctx.fillText(value, x + 4, y + 24);
    };

    drawBox('Name of Carrier / Carrier', 'ELD Trip Planner Co.', 10, infoY, 220, 32);
    drawBox('Main Office Address', '123 Logistics Ave, Chicago, IL 60601', 240, infoY, 260, 32);
    drawBox('Total Miles Driving Today', `${Math.round(log.totals.driving * 55)} mi`, 510, infoY, 130, 32);
    drawBox('Total Hours', `${log.totals.driving.toFixed(2)}h drive`, 650, infoY, 130, 32);

    const infoY2 = infoY + 40;
    drawBox('Driver Signature', 'J. Smith (ELD)', 10, infoY2, 220, 28);
    drawBox('Vehicle Numbers', 'TRK-001 / TRL-42', 240, infoY2, 150, 28);
    drawBox('Co-Driver', '—', 400, infoY2, 100, 28);
    drawBox('Shipping Doc / Manifest', 'SHP-2024-001', 510, infoY2, 270, 28);

    // ── GRID ──
    const gridTop = infoY2 + 46;
    const gridLeft = 100;
    const gridRight = W - 10;
    const gridWidth = gridRight - gridLeft;
    const rowH = 36;
    const numRows = 4;
    const gridHeight = rowH * numRows;

    // Hour columns (24 + tick marks)
    const ticksPerHour = 4; // 15-min resolution visible
    const totalTicks = 24 * ticksPerHour;
    const tickW = gridWidth / totalTicks;

    // Row backgrounds
    const rowBg = ['#f0f9ff','#faf5ff','#f0fdf4','#fffbeb'];
    STATUS_ROWS.forEach((_, ri) => {
      ctx.fillStyle = rowBg[ri];
      ctx.fillRect(gridLeft, gridTop + ri * rowH, gridWidth, rowH);
    });

    // Hour lines + labels header
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(gridLeft, gridTop - 24, gridWidth, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px Arial';

    const hourLabels = ['Mid-\nnight','1','2','3','4','5','6','7','8','9','10','11','Noon',
                        '13','14','15','16','17','18','19','20','21','22','23','Mid-\nnight'];
    hourLabels.forEach((lbl, i) => {
      const x = gridLeft + (i / 24) * gridWidth;
      ctx.fillStyle = '#ffffff';
      ctx.font = i === 0 || i === 12 || i === 24 ? 'bold 7px Arial' : '8px Arial';
      const lines = lbl.split('\n');
      lines.forEach((line, li) => {
        ctx.fillText(line, x + 1, gridTop - 24 + 8 + li * 9);
      });
      // Vertical tick at each hour
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = i % 6 === 0 ? 1.5 : 0.5;
      ctx.beginPath();
      ctx.moveTo(x, gridTop);
      ctx.lineTo(x, gridTop + gridHeight);
      ctx.stroke();
    });

    // Row labels
    ctx.fillStyle = '#1e293b';
    STATUS_ROWS.forEach((st, ri) => {
      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 9px Arial';
      const label = STATUS_LABELS[st];
      ctx.fillText(label, 4, gridTop + ri * rowH + rowH / 2 + 3);
    });

    // Draw filled segments for each status
    log.entries.forEach(entry => {
      const ri = STATUS_ROWS.indexOf(entry.status);
      if (ri < 0) return;
      const x1 = gridLeft + (entry.start_minutes / 1440) * gridWidth;
      const x2 = gridLeft + (entry.end_minutes / 1440) * gridWidth;
      if (x2 <= x1) return;
      const y = gridTop + ri * rowH + 4;
      const h = rowH - 8;

      // Fill
      ctx.fillStyle = STATUS_COLORS[entry.status] + '33'; // 20% opacity bg
      ctx.fillRect(x1, y, x2 - x1, h);

      // Bold line at center of row
      ctx.strokeStyle = STATUS_COLORS[entry.status];
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, gridTop + ri * rowH + rowH / 2);
      ctx.lineTo(x2, gridTop + ri * rowH + rowH / 2);
      ctx.stroke();

      // Vertical drop lines
      ctx.strokeStyle = STATUS_COLORS[entry.status];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x1, gridTop + ri * rowH + 4);
      ctx.lineTo(x1, gridTop + ri * rowH + rowH - 4);
      ctx.stroke();
    });

    // Grid outer border
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 2;
    ctx.strokeRect(gridLeft, gridTop, gridWidth, gridHeight);

    // Horizontal row dividers
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    STATUS_ROWS.forEach((_, ri) => {
      if (ri > 0) {
        ctx.beginPath();
        ctx.moveTo(gridLeft, gridTop + ri * rowH);
        ctx.lineTo(gridRight, gridTop + ri * rowH);
        ctx.stroke();
      }
    });

    // Total hours column on right
    const totalsX = gridRight + 2;
    STATUS_ROWS.forEach((st, ri) => {
      const hrs = log.totals[st] || 0;
      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 10px Arial';
      ctx.fillText(`${hrs.toFixed(2)}h`, totalsX, gridTop + ri * rowH + rowH / 2 + 4);
    });

    const totalAll = (log.totals.off_duty + log.totals.sleeper + log.totals.driving + log.totals.on_duty).toFixed(2);
    ctx.fillStyle = '#1e3a5f';
    ctx.font = 'bold 11px Arial';
    ctx.fillText(`= ${totalAll}h`, totalsX, gridTop + gridHeight + 14);

    // ── REMARKS section ──
    const rmkY = gridTop + gridHeight + 28;
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(10, rmkY, W - 20, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px Arial';
    ctx.fillText('REMARKS  — Enter city/location at each duty status change:', 14, rmkY + 12);

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(10, rmkY + 18, W - 20, 100);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.strokeRect(10, rmkY + 18, W - 20, 100);

    ctx.fillStyle = '#1e293b';
    ctx.font = '9px Arial';
    log.remarks.slice(0, 8).forEach((r, i) => {
      const col = i < 4 ? 0 : 1;
      const row = i % 4;
      ctx.fillText(`• ${r.slice(0, 70)}`, 16 + col * (W/2 - 20), rmkY + 30 + row * 20);
    });

    // ── Totals recap box ──
    const recapY = rmkY + 126;
    ctx.fillStyle = '#f0f9ff';
    ctx.fillRect(10, recapY, W - 20, 40);
    ctx.strokeStyle = '#1e3a5f';
    ctx.strokeRect(10, recapY, W - 20, 40);
    ctx.fillStyle = '#1e3a5f';
    ctx.font = 'bold 9px Arial';
    ctx.fillText('RECAP / TOTALS:', 16, recapY + 14);
    ctx.font = '9px Arial';
    ctx.fillStyle = '#1e293b';
    ctx.fillText(`Off Duty: ${log.totals.off_duty}h  |  Driving: ${log.totals.driving}h  |  On Duty (Not Driving): ${log.totals.on_duty}h  |  Sleeper Berth: ${log.totals.sleeper}h  |  TOTAL: ${totalAll}h`, 16, recapY + 28);

  }, [log]);

  return (
    <div style={styles.logSheet}>
      <div style={styles.logHeader}>
        <span style={styles.logDay}>{log.date_label}</span>
        <div style={styles.logBadges}>
          {Object.entries(log.totals).map(([k, v]) => v > 0 && (
            <span key={k} style={{...styles.badge, background: STATUS_COLORS[k] + '33', color: STATUS_COLORS[k], border: `1px solid ${STATUS_COLORS[k]}66`}}>
              {k.replace('_',' ')}: {v}h
            </span>
          ))}
        </div>
      </div>
      <canvas ref={canvasRef} width={800} height={320} style={styles.canvas} />
    </div>
  );
}

// ── Map Component ─────────────────────────────────────────────────────────
function TripMap({ coords }) {
  const points = [];
  if (coords.origin) points.push([coords.origin.lat, coords.origin.lon]);
  if (coords.pickup) points.push([coords.pickup.lat, coords.pickup.lon]);
  if (coords.dropoff) points.push([coords.dropoff.lat, coords.dropoff.lon]);

  if (points.length === 0) return null;

  const center = points[Math.floor(points.length / 2)];
  const markerColors = { origin: '#f59e0b', pickup: '#3b82f6', dropoff: '#ef4444' };

  const makeIcon = (color, label) => L.divIcon({
    html: `<div style="background:${color};color:white;border-radius:50%;width:32px;height:32px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:bold;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.4);">${label}</div>`,
    className: '',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });

  return (
    <div style={styles.mapWrap}>
      <MapContainer center={center} zoom={5} style={{ height: '100%', width: '100%', borderRadius: 12 }}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='© <a href="https://openstreetmap.org">OpenStreetMap</a>' />
        {points.length > 1 && <Polyline positions={points} color="#3b82f6" weight={4} opacity={0.8} dashArray="8 4" />}
        {coords.origin && (
          <Marker position={[coords.origin.lat, coords.origin.lon]} icon={makeIcon('#f59e0b','S')}>
            <Popup><strong>🚛 Start</strong><br />{coords.origin.name}</Popup>
          </Marker>
        )}
        {coords.pickup && (
          <Marker position={[coords.pickup.lat, coords.pickup.lon]} icon={makeIcon('#3b82f6','P')}>
            <Popup><strong>📦 Pickup</strong><br />{coords.pickup.name}</Popup>
          </Marker>
        )}
        {coords.dropoff && (
          <Marker position={[coords.dropoff.lat, coords.dropoff.lon]} icon={makeIcon('#ef4444','D')}>
            <Popup><strong>🏁 Dropoff</strong><br />{coords.dropoff.name}</Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
}

// ── Stop Timeline ─────────────────────────────────────────────────────────
function StopTimeline({ stops }) {
  const fmtHrs = (h) => {
    const days = Math.floor(h / 24);
    const hrs = Math.floor(h % 24);
    const mins = Math.round((h % 1) * 60);
    return days > 0 ? `Day ${days+1} ${hrs}:${String(mins).padStart(2,'0')}` : `${hrs}:${String(mins).padStart(2,'0')}`;
  };

  return (
    <div style={styles.timeline}>
      {stops.map((stop, i) => (
        <div key={i} style={styles.timelineItem}>
          <div style={{...styles.timelineDot, background: STOP_COLORS[stop.type] || '#64748b'}}>
            <span style={{fontSize:14}}>{STOP_ICONS[stop.type] || '•'}</span>
          </div>
          {i < stops.length - 1 && <div style={{...styles.timelineLine, background: STOP_COLORS[stop.type] + '44'}} />}
          <div style={styles.timelineContent}>
            <div style={styles.timelineHeader}>
              <span style={{...styles.stopBadge, background: STOP_COLORS[stop.type] + '22', color: STOP_COLORS[stop.type], border:`1px solid ${STOP_COLORS[stop.type]}44`}}>
                {stop.type.replace('_',' ').toUpperCase()}
              </span>
              <span style={styles.timelineTime}>Day {stop.day} · {fmtHrs(stop.start_time)} → {fmtHrs(stop.end_time)}</span>
            </div>
            <div style={styles.timelineLoc}>{stop.location}</div>
            <div style={styles.timelineDesc}>{stop.description}</div>
            {stop.miles_from_prev > 0 && <div style={styles.timelineMiles}>📍 {stop.miles_from_prev} miles</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────
export default function App() {
  const [form, setForm] = useState({
    current_location: '',
    pickup_location: '',
    dropoff_location: '',
    cycle_hours_used: '',
  });
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('map');
  const [activeLog, setActiveLog] = useState(0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const res = await axios.post(API, {
        ...form,
        cycle_hours_used: parseFloat(form.cycle_hours_used) || 0,
      });
      setResult(res.data);
      setActiveTab('map');
      setActiveLog(0);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to connect to backend. Make sure Django is running on port 8000.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.root}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.headerInner}>
          <div style={styles.logo}>
            <span style={styles.logoIcon}>🚛</span>
            <div>
              <div style={styles.logoTitle}>ELD Trip Planner</div>
              <div style={styles.logoSub}>FMCSA-Compliant Hours of Service · 70hr/8-Day Rule</div>
            </div>
          </div>
          {result && (
            <div style={styles.summaryBadges}>
              {[
                ['🗺️', `${result.summary.total_miles} mi`, '#3b82f6'],
                ['⏱️', `${result.summary.total_trip_hours}h trip`, '#8b5cf6'],
                ['🚗', `${result.summary.total_driving_hours}h driving`, '#16a34a'],
                ['📅', `${result.summary.total_days} days`, '#f59e0b'],
              ].map(([icon, label, color]) => (
                <div key={label} style={{...styles.sumBadge, background: color + '22', border: `1px solid ${color}44`}}>
                  <span>{icon}</span><span style={{color}}>{label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </header>

      <main style={styles.main}>
        {/* Input Form */}
        <section style={styles.formCard}>
          <h2 style={styles.sectionTitle}>Trip Details</h2>
          <form onSubmit={handleSubmit} style={styles.form}>
            <div style={styles.formGrid}>
              {[
                ['current_location', '🏠 Current Location', 'e.g. Chicago, IL'],
                ['pickup_location',  '📦 Pickup Location',  'e.g. Dallas, TX'],
                ['dropoff_location', '🏁 Dropoff Location', 'e.g. Los Angeles, CA'],
                ['cycle_hours_used', '⏳ Cycle Hours Used (0–70)', 'e.g. 20'],
              ].map(([key, label, ph]) => (
                <div key={key} style={styles.fieldWrap}>
                  <label style={styles.label}>{label}</label>
                  <input
                    style={styles.input}
                    placeholder={ph}
                    value={form[key]}
                    type={key === 'cycle_hours_used' ? 'number' : 'text'}
                    min={0} max={70} step={0.5}
                    onChange={e => setForm(f => ({...f, [key]: e.target.value}))}
                    required
                    onFocus={e => e.target.style.borderColor = '#3b82f6'}
                    onBlur={e => e.target.style.borderColor = '#334155'}
                  />
                </div>
              ))}
            </div>
            <button type="submit" style={styles.btn} disabled={loading}
              onMouseEnter={e => e.target.style.background = '#2563eb'}
              onMouseLeave={e => e.target.style.background = '#3b82f6'}>
              {loading ? '⏳ Planning Route...' : '🗺️ Plan My Trip'}
            </button>
          </form>
          {error && <div style={styles.error}>⚠️ {error}</div>}
        </section>

        {/* Results */}
        {result && (
          <section style={styles.results}>
            {/* Tabs */}
            <div style={styles.tabs}>
              {[['map','🗺️ Route Map'],['logs','📋 ELD Log Sheets'],['timeline','🕐 Stop Timeline']].map(([id,label]) => (
                <button key={id} onClick={() => setActiveTab(id)}
                  style={{...styles.tab, ...(activeTab === id ? styles.tabActive : {})}}>
                  {label}
                </button>
              ))}
            </div>

            {/* Map Tab */}
            {activeTab === 'map' && (
              <div>
                <TripMap coords={result.coords} />
                <div style={styles.infoGrid}>
                  <div style={styles.infoCard}>
                    <div style={styles.infoTitle}>📍 Route</div>
                    <div style={styles.infoRow}><span>From</span><strong>{result.input.origin}</strong></div>
                    <div style={styles.infoRow}><span>Pickup</span><strong>{result.input.pickup}</strong></div>
                    <div style={styles.infoRow}><span>Dropoff</span><strong>{result.input.dropoff}</strong></div>
                    <div style={styles.infoRow}><span>Miles to Pickup</span><strong>{result.input.miles_to_pickup} mi</strong></div>
                    <div style={styles.infoRow}><span>Miles to Dropoff</span><strong>{result.input.miles_pickup_to_dropoff} mi</strong></div>
                  </div>
                  <div style={styles.infoCard}>
                    <div style={styles.infoTitle}>⏱️ HOS Summary</div>
                    <div style={styles.infoRow}><span>Total Miles</span><strong>{result.summary.total_miles} mi</strong></div>
                    <div style={styles.infoRow}><span>Trip Duration</span><strong>{result.summary.total_trip_hours}h</strong></div>
                    <div style={styles.infoRow}><span>Driving Hours</span><strong>{result.summary.total_driving_hours}h</strong></div>
                    <div style={styles.infoRow}><span>On-Duty Hours</span><strong>{result.summary.total_on_duty_hours}h</strong></div>
                    <div style={styles.infoRow}><span>Total Days</span><strong>{result.summary.total_days} days</strong></div>
                    <div style={styles.infoRow}><span>Cycle Used</span><strong>{result.summary.cycle_hours_at_end}h / 70h</strong></div>
                  </div>
                  <div style={styles.infoCard}>
                    <div style={styles.infoTitle}>📋 FMCSA Rules Applied</div>
                    {['11-hr driving limit per shift','14-hr on-duty window','10-hr off-duty reset','30-min break after 8 cumulative drive hrs','70-hr/8-day cycle limit','Fuel stop every 1,000 miles (30 min)','1-hr pickup + 1-hr dropoff time','0.5-hr pre/post-trip inspection'].map(r => (
                      <div key={r} style={styles.ruleRow}>✅ {r}</div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ELD Logs Tab */}
            {activeTab === 'logs' && (
              <div>
                <div style={styles.logTabs}>
                  {result.daily_logs.map((log, i) => (
                    <button key={i} onClick={() => setActiveLog(i)}
                      style={{...styles.logTab, ...(activeLog === i ? styles.logTabActive : {})}}>
                      {log.date_label}
                      <div style={styles.logTabSub}>{log.totals.driving}h drive · {log.totals.on_duty}h on-duty</div>
                    </button>
                  ))}
                </div>
                {result.daily_logs[activeLog] && (
                  <ELDLogSheet log={result.daily_logs[activeLog]} index={activeLog} />
                )}
                <div style={styles.legend}>
                  {Object.entries(STATUS_COLORS).map(([k, v]) => (
                    <div key={k} style={styles.legendItem}>
                      <div style={{...styles.legendDot, background: v}} />
                      <span>{STATUS_LABELS[k]}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Timeline Tab */}
            {activeTab === 'timeline' && <StopTimeline stops={result.stops} />}
          </section>
        )}
      </main>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────
const styles = {
  root: { minHeight:'100vh', background:'#0f172a', color:'#e2e8f0' },
  header: { background:'#1e293b', borderBottom:'1px solid #334155', position:'sticky', top:0, zIndex:100, backdropFilter:'blur(12px)' },
  headerInner: { maxWidth:1200, margin:'0 auto', padding:'12px 24px', display:'flex', alignItems:'center', gap:16, flexWrap:'wrap', justifyContent:'space-between' },
  logo: { display:'flex', alignItems:'center', gap:12 },
  logoIcon: { fontSize:32 },
  logoTitle: { fontSize:20, fontWeight:700, color:'#f1f5f9' },
  logoSub: { fontSize:11, color:'#64748b' },
  summaryBadges: { display:'flex', gap:8, flexWrap:'wrap' },
  sumBadge: { display:'flex', alignItems:'center', gap:6, padding:'6px 12px', borderRadius:20, fontSize:12, fontWeight:600 },
  main: { maxWidth:1200, margin:'0 auto', padding:'24px 16px' },
  formCard: { background:'#1e293b', borderRadius:16, padding:24, border:'1px solid #334155', marginBottom:24 },
  sectionTitle: { fontSize:18, fontWeight:700, color:'#f1f5f9', marginBottom:16 },
  form: { display:'flex', flexDirection:'column', gap:16 },
  formGrid: { display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(220px, 1fr))', gap:16 },
  fieldWrap: { display:'flex', flexDirection:'column', gap:6 },
  label: { fontSize:13, fontWeight:500, color:'#94a3b8' },
  input: { background:'#0f172a', border:'1.5px solid #334155', borderRadius:10, padding:'10px 14px', color:'#f1f5f9', fontSize:14, outline:'none', transition:'border-color 0.2s' },
  btn: { background:'#3b82f6', color:'#fff', border:'none', borderRadius:12, padding:'14px 28px', fontSize:15, fontWeight:700, cursor:'pointer', transition:'background 0.2s', alignSelf:'flex-start' },
  error: { background:'#450a0a', border:'1px solid #dc2626', borderRadius:10, padding:'10px 14px', color:'#fca5a5', marginTop:12, fontSize:13 },
  results: { background:'#1e293b', borderRadius:16, border:'1px solid #334155', overflow:'hidden' },
  tabs: { display:'flex', borderBottom:'1px solid #334155', background:'#0f172a' },
  tab: { padding:'14px 24px', background:'none', border:'none', color:'#64748b', cursor:'pointer', fontSize:14, fontWeight:500, borderBottom:'3px solid transparent', transition:'all 0.2s' },
  tabActive: { color:'#3b82f6', borderBottomColor:'#3b82f6', background:'#1e293b' },
  mapWrap: { height:420, margin:16, borderRadius:12, overflow:'hidden', border:'1px solid #334155' },
  infoGrid: { display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(240px,1fr))', gap:16, padding:16 },
  infoCard: { background:'#0f172a', borderRadius:12, padding:16, border:'1px solid #334155' },
  infoTitle: { fontWeight:700, fontSize:13, color:'#94a3b8', marginBottom:10, textTransform:'uppercase', letterSpacing:'0.05em' },
  infoRow: { display:'flex', justifyContent:'space-between', fontSize:13, padding:'4px 0', borderBottom:'1px solid #1e293b' },
  ruleRow: { fontSize:12, color:'#86efac', padding:'3px 0' },
  logTabs: { display:'flex', gap:8, padding:'12px 16px', flexWrap:'wrap', borderBottom:'1px solid #334155' },
  logTab: { background:'#0f172a', border:'1px solid #334155', borderRadius:10, padding:'8px 16px', color:'#94a3b8', cursor:'pointer', fontSize:13, textAlign:'center', transition:'all 0.2s' },
  logTabActive: { background:'#1e40af22', border:'1px solid #3b82f6', color:'#3b82f6' },
  logTabSub: { fontSize:10, opacity:0.7, marginTop:2 },
  logSheet: { margin:'16px', background:'#fff', borderRadius:12, overflow:'hidden', border:'1px solid #334155' },
  logHeader: { background:'#1e3a5f', padding:'8px 12px', display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:8 },
  logDay: { fontWeight:700, fontSize:14, color:'#fff' },
  logBadges: { display:'flex', gap:6, flexWrap:'wrap' },
  badge: { padding:'2px 8px', borderRadius:10, fontSize:11, fontWeight:600 },
  canvas: { display:'block', width:'100%', height:'auto' },
  legend: { display:'flex', gap:16, padding:'12px 16px', flexWrap:'wrap', borderTop:'1px solid #334155' },
  legendItem: { display:'flex', alignItems:'center', gap:6, fontSize:12, color:'#94a3b8' },
  legendDot: { width:12, height:12, borderRadius:3 },
  timeline: { padding:16 },
  timelineItem: { display:'flex', gap:12, paddingBottom:20, position:'relative' },
  timelineDot: { width:36, height:36, borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, zIndex:2 },
  timelineLine: { position:'absolute', left:17, top:36, width:2, bottom:-4, zIndex:1 },
  timelineContent: { flex:1, paddingBottom:8 },
  timelineHeader: { display:'flex', alignItems:'center', gap:8, marginBottom:4, flexWrap:'wrap' },
  stopBadge: { padding:'2px 8px', borderRadius:6, fontSize:10, fontWeight:700 },
  timelineTime: { fontSize:11, color:'#64748b' },
  timelineLoc: { fontSize:14, fontWeight:600, color:'#f1f5f9', marginBottom:2 },
  timelineDesc: { fontSize:12, color:'#94a3b8', marginBottom:2 },
  timelineMiles: { fontSize:11, color:'#3b82f6' },
};
