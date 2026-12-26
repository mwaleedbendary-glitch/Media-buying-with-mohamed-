import React from 'react';

// Dependency-free SVG line chart. points: [{x: label, y: number|null}]. Null points are skipped (gap).
export function LineChart({ title, points, format = (v) => v, height = 120 }) {
  const valid = points.filter((p) => p.y !== null && p.y !== undefined && Number.isFinite(p.y));
  if (valid.length === 0) return <div className="chart"><div className="metric-label">{title}</div><p className="muted small">—</p></div>;
  const W = 320; const H = height; const pad = 6;
  const ys = valid.map((p) => p.y);
  const min = Math.min(0, ...ys); const max = Math.max(...ys, min + 1e-9);
  const xAt = (i) => (points.length === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (points.length - 1));
  const yAt = (v) => H - pad - ((v - min) / (max - min)) * (H - 2 * pad);
  const segs = []; let cur = [];
  points.forEach((p, i) => {
    if (p.y === null || p.y === undefined || !Number.isFinite(p.y)) { if (cur.length) segs.push(cur); cur = []; } else cur.push([xAt(i), yAt(p.y)]);
  });
  if (cur.length) segs.push(cur);
  const last = valid[valid.length - 1];
  const label = `${title}: ${valid.length} points, latest ${format(last.y)} on ${last.x}, min ${format(Math.min(...ys))}, max ${format(Math.max(...ys))}`;
  return (
    <div className="chart">
      <div className="row between"><span className="metric-label">{title}</span><b className="small">{format(last.y)}</b></div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="none">
        {segs.map((s, i) => (s.length === 1
          ? <circle key={i} cx={s[0][0]} cy={s[0][1]} r="3" fill="var(--primary)" />
          : <polyline key={i} points={s.map((p) => p.join(',')).join(' ')} fill="none" stroke="var(--primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />))}
      </svg>
      <div className="row between small muted"><span>{points[0].x}</span><span>{points[points.length - 1].x}</span></div>
    </div>
  );
}
