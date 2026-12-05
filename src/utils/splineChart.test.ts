import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSplineChartData, computeSmoothSplinePaths } from './splineChart.ts';

test('buildSplineChartData builds a 7-day timeline ending on latest active transfer day', () => {
  assert.deepEqual(buildSplineChartData([]), []);

  const entries = [
    {
      id: 'tx-1',
      timestampIso: '2026-12-03T10:00:00',
      direction: 'sent' as const,
      mode: 'p2p' as const,
      fileNames: ['a.png'],
      totalBytes: 5_000_000,
    },
    {
      id: 'tx-2',
      timestampIso: '2026-12-05T14:00:00',
      direction: 'received' as const,
      mode: 'cloud' as const,
      fileNames: ['b.mov'],
      totalBytes: 25_000_000,
    },
    {
      id: 'tx-3',
      timestampIso: '2026-12-05T16:30:00',
      direction: 'sent' as const,
      mode: 'p2p' as const,
      fileNames: ['c.jpg'],
      totalBytes: 15_000_000,
    },
  ];

  const points = buildSplineChartData(entries, 7);
  assert.equal(points.length, 7);
  assert.equal(points[0].dateKey, '2026-11-29');
  assert.equal(points[0].isActive, false);
  assert.equal(points[0].totalBytes, 0);

  assert.equal(points[4].dateKey, '2026-12-03');
  assert.equal(points[4].isActive, true);
  assert.equal(points[4].totalBytes, 5_000_000);
  assert.equal(points[4].transferCount, 1);

  assert.equal(points[6].dateKey, '2026-12-05');
  assert.equal(points[6].isActive, true);
  assert.equal(points[6].totalBytes, 40_000_000);
  assert.equal(points[6].transferCount, 2);
});

test('computeSmoothSplinePaths generates smooth SVG cubic Bezier curves clamped within plot bounds', () => {
  const points = buildSplineChartData(
    [
      {
        id: '1',
        timestampIso: '2026-12-01T12:00:00',
        direction: 'sent',
        mode: 'p2p',
        fileNames: ['a.raw'],
        totalBytes: 120_000_000,
      },
      {
        id: '2',
        timestampIso: '2026-12-03T12:00:00',
        direction: 'received',
        mode: 'cloud',
        fileNames: ['b.mov'],
        totalBytes: 40_000_000,
      },
      {
        id: '3',
        timestampIso: '2026-12-05T12:00:00',
        direction: 'sent',
        mode: 'p2p',
        fileNames: ['c.png'],
        totalBytes: 240_000_000,
      },
    ],
    7
  );

  const bounds = { left: 54, right: 490, top: 12, bottom: 118 };
  const result = computeSmoothSplinePaths(points, bounds);

  assert.equal(result.coordinates.length, 7);
  assert.ok(result.linePath.startsWith('M '));
  assert.equal((result.linePath.match(/ C /g) || []).length, 6);
  assert.ok(result.areaPath.endsWith(' Z'));

  // All coordinate and Bezier control points must remain inside vertical bounds (no overshoot below baseline)
  const cmdRegex = /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = cmdRegex.exec(result.linePath)) !== null) {
    const yVal = Number(match[2]);
    assert.ok(yVal >= bounds.top - 0.01 && yVal <= bounds.bottom + 0.01, `Y out of bounds: ${yVal}`);
  }
});
