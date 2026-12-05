import React, { useMemo, useState } from 'react';
import { Lottie } from 'lottie-react';
import { AnimatePresence, motion } from 'motion/react';
import { Code2, Check, X } from 'lucide-react';
import { DeviceOS, HERO_DEVICE_PAIRS, getDeviceLabel } from '../utils/transferRules';

/**
 * Paste any custom LottieFiles JSON object here to override the built-in
 * emerald data-stream animation across the entire app.
 */
export const customLottieData: object | null = null;

/**
 * Built-in 60 FPS transparent vector Lottie animation (Bodymovin v5.7.4):
 * Two sleek modern terminals exchanging emerald-gradient data waves & packets
 * with smooth bounce easing on a fully transparent background.
 */
const DEFAULT_TRANSFER_LOTTIE_JSON = {
  v: '5.7.4',
  fr: 60,
  ip: 0,
  op: 120,
  w: 440,
  h: 108,
  nm: 'ShareaEmeraldStream',
  ddd: 0,
  assets: [],
  layers: [
    // Layer 1: Left Terminal (Smartphone silhouette)
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'SenderTerminal',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [64, 54, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [100, 100, 100], e: [106, 106, 100], i: { x: [0.25, 0.25, 0.25], y: [1, 1, 1] }, o: { x: [0.4, 0.4, 0.4], y: [0, 0, 0] } },
            { t: 18, s: [106, 106, 100], e: [100, 100, 100], i: { x: [0.4, 0.4, 0.4], y: [1, 1, 1] }, o: { x: [0.4, 0.4, 0.4], y: [0, 0, 0] } },
            { t: 40, s: [100, 100, 100], e: [100, 100, 100], i: { x: [0, 0, 0], y: [0, 0, 0] }, o: { x: [1, 1, 1], y: [1, 1, 1] } },
            { t: 120, s: [100, 100, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'rc', d: 1, s: { a: 0, k: [38, 62] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 8 }, nm: 'Body' },
            { ty: 'fl', c: { a: 0, k: [0.063, 0.725, 0.506, 1] }, o: { a: 0, k: 10 }, r: 1, nm: 'Fill' },
            { ty: 'st', c: { a: 0, k: [0.063, 0.725, 0.506, 1] }, o: { a: 0, k: 95 }, w: { a: 0, k: 2.4 }, lc: 2, lj: 2, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'PhoneFrame',
        },
        {
          ty: 'gr',
          it: [
            { ty: 'rc', d: 1, s: { a: 0, k: [12, 3] }, p: { a: 0, k: [0, -23] }, r: { a: 0, k: 1.5 }, nm: 'Island' },
            { ty: 'fl', c: { a: 0, k: [0.204, 0.827, 0.6, 1] }, o: { a: 0, k: 95 }, r: 1, nm: 'IslandFill' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'TopNotch',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
      bm: 0,
    },
    // Layer 2: Right Terminal (Laptop / Desktop Display silhouette)
    {
      ddd: 0,
      ind: 2,
      ty: 4,
      nm: 'ReceiverTerminal',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [372, 54, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [100, 100, 100], e: [100, 100, 100], i: { x: [0, 0, 0], y: [0, 0, 0] }, o: { x: [1, 1, 1], y: [1, 1, 1] } },
            { t: 70, s: [100, 100, 100], e: [107, 107, 100], i: { x: [0.2, 0.2, 0.2], y: [1, 1, 1] }, o: { x: [0.4, 0.4, 0.4], y: [0, 0, 0] } },
            { t: 90, s: [107, 107, 100], e: [100, 100, 100], i: { x: [0.4, 0.4, 0.4], y: [1, 1, 1] }, o: { x: [0.4, 0.4, 0.4], y: [0, 0, 0] } },
            { t: 120, s: [100, 100, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'rc', d: 1, s: { a: 0, k: [58, 40] }, p: { a: 0, k: [0, -4] }, r: { a: 0, k: 5 }, nm: 'Screen' },
            { ty: 'fl', c: { a: 0, k: [0.204, 0.827, 0.6, 1] }, o: { a: 0, k: 10 }, r: 1, nm: 'Fill' },
            { ty: 'st', c: { a: 0, k: [0.063, 0.725, 0.506, 1] }, o: { a: 0, k: 95 }, w: { a: 0, k: 2.4 }, lc: 2, lj: 2, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'LaptopLid',
        },
        {
          ty: 'gr',
          it: [
            { ty: 'rc', d: 1, s: { a: 0, k: [72, 5] }, p: { a: 0, k: [0, 20] }, r: { a: 0, k: 2.5 }, nm: 'Base' },
            { ty: 'fl', c: { a: 0, k: [0.063, 0.725, 0.506, 1] }, o: { a: 0, k: 85 }, r: 1, nm: 'BaseFill' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'LaptopBase',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
      bm: 0,
    },
    // Layer 3: Expanding Emerald Signal Wave on Sender
    {
      ddd: 0,
      ind: 3,
      ty: 4,
      nm: 'SenderWave',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [70], e: [0], i: { x: [0.2], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 54, s: [0], e: [0], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 120, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [64, 54, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [72, 72, 100], e: [160, 160, 100], i: { x: [0.2, 0.2, 0.2], y: [1, 1, 1] }, o: { x: [0.5, 0.5, 0.5], y: [0, 0, 0] } },
            { t: 54, s: [160, 160, 100], e: [160, 160, 100], i: { x: [0, 0, 0], y: [0, 0, 0] }, o: { x: [1, 1, 1], y: [1, 1, 1] } },
            { t: 120, s: [160, 160, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', d: 1, s: { a: 0, k: [52, 52] }, p: { a: 0, k: [0, 0] }, nm: 'Ring' },
            { ty: 'st', c: { a: 0, k: [0.063, 0.725, 0.506, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 2 }, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'RippleGroup',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
      bm: 0,
    },
    // Layer 4: Expanding Emerald Arrival Wave on Receiver
    {
      ddd: 0,
      ind: 4,
      ty: 4,
      nm: 'ReceiverWave',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [0], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 68, s: [0], e: [75], i: { x: [0.2], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 78, s: [75], e: [0], i: { x: [0.2], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 120, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [372, 54, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [75, 75, 100], e: [75, 75, 100], i: { x: [0, 0, 0], y: [0, 0, 0] }, o: { x: [1, 1, 1], y: [1, 1, 1] } },
            { t: 68, s: [75, 75, 100], e: [168, 168, 100], i: { x: [0.2, 0.2, 0.2], y: [1, 1, 1] }, o: { x: [0.5, 0.5, 0.5], y: [0, 0, 0] } },
            { t: 120, s: [168, 168, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', d: 1, s: { a: 0, k: [54, 54] }, p: { a: 0, k: [0, 0] }, nm: 'ArrivalRing' },
            { ty: 'st', c: { a: 0, k: [0.204, 0.827, 0.6, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 2 }, nm: 'Stroke' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'ArrivalRipple',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
      bm: 0,
    },
    // Layer 5: Sinusoidal Wave Stream Track connecting terminals
    {
      ddd: 0,
      ind: 5,
      ty: 4,
      nm: 'WaveTrack',
      sr: 1,
      ks: {
        o: { a: 0, k: 65 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [218, 54, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              d: 1,
              ks: {
                a: 0,
                k: {
                  i: [[0, 0], [-36, 0], [-36, 0]],
                  o: [[36, 0], [36, 0], [0, 0]],
                  v: [[-116, 0], [0, -11], [116, 0]],
                  c: false,
                },
              },
              nm: 'WaveArc',
            },
            {
              ty: 'st',
              c: { a: 0, k: [0.063, 0.725, 0.506, 1] },
              o: { a: 0, k: 75 },
              w: { a: 0, k: 2 },
              lc: 2,
              lj: 2,
              d: [
                { n: 'd', nm: 'dash', v: { a: 0, k: 5 } },
                { n: 'g', nm: 'gap', v: { a: 0, k: 6 } },
                {
                  n: 'o',
                  nm: 'offset',
                  v: {
                    a: 1,
                    k: [
                      { t: 0, s: [0], e: [-66], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
                      { t: 120, s: [-66] },
                    ],
                  },
                },
              ],
              nm: 'DashedArc',
            },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'ArcGroup',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
      bm: 0,
    },
    // Layer 6: Primary Emerald Gradient Data Packet gliding with smooth bounce
    {
      ddd: 0,
      ind: 6,
      ty: 4,
      nm: 'PrimaryPacket',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [100], i: { x: [0.2], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 14, s: [100], e: [100], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 72, s: [100], e: [0], i: { x: [0.2], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 90, s: [0], e: [0], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 120, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: {
          a: 1,
          k: [
            { t: 0, s: [92, 54, 0], e: [218, 43, 0], i: { x: [0.35], y: [1] }, o: { x: [0.45], y: [0] }, to: [42, -5, 0], ti: [-42, 0, 0] },
            { t: 44, s: [218, 43, 0], e: [338, 54, 0], i: { x: [0.35], y: [1] }, o: { x: [0.45], y: [0] }, to: [42, 0, 0], ti: [-42, -5, 0] },
            { t: 90, s: [338, 54, 0], e: [338, 54, 0], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 120, s: [338, 54, 0] },
          ],
        },
        a: { a: 0, k: [0, 0, 0] },
        s: {
          a: 1,
          k: [
            { t: 0, s: [72, 72, 100], e: [110, 110, 100], i: { x: [0.2, 0.2, 0.2], y: [1, 1, 1] }, o: { x: [0.4, 0.4, 0.4], y: [0, 0, 0] } },
            { t: 44, s: [110, 110, 100], e: [76, 76, 100], i: { x: [0.4, 0.4, 0.4], y: [1, 1, 1] }, o: { x: [0.4, 0.4, 0.4], y: [0, 0, 0] } },
            { t: 90, s: [76, 76, 100], e: [76, 76, 100], i: { x: [0, 0, 0], y: [0, 0, 0] }, o: { x: [1, 1, 1], y: [1, 1, 1] } },
            { t: 120, s: [76, 76, 100] },
          ],
        },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'rc', d: 1, s: { a: 0, k: [32, 22] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 6 }, nm: 'PacketCard' },
            {
              ty: 'gf',
              o: { a: 0, k: 100 },
              r: 1,
              bm: 0,
              g: {
                p: 2,
                k: { a: 0, k: [0, 0.063, 0.725, 0.506, 1, 0.204, 0.827, 0.6] },
              },
              s: { a: 0, k: [-16, 0] },
              e: { a: 0, k: [16, 0] },
              t: 1,
              nm: 'EmeraldGradient',
            },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'PacketGroup',
        },
        {
          ty: 'gr',
          it: [
            { ty: 'rc', d: 1, s: { a: 0, k: [14, 3] }, p: { a: 0, k: [0, -2] }, r: { a: 0, k: 1.5 }, nm: 'Line1' },
            { ty: 'rc', d: 1, s: { a: 0, k: [10, 3] }, p: { a: 0, k: [-2, 3.5] }, r: { a: 0, k: 1.5 }, nm: 'Line2' },
            { ty: 'fl', c: { a: 0, k: [1, 1, 1, 1] }, o: { a: 0, k: 94 }, r: 1, nm: 'WhiteGlyph' },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'PacketDetail',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
      bm: 0,
    },
    // Layer 7: Secondary Trailing Data Packet (staggered)
    {
      ddd: 0,
      ind: 7,
      ty: 4,
      nm: 'SecondaryPacket',
      sr: 1,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [0], e: [0], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 36, s: [0], e: [90], i: { x: [0.2], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 50, s: [90], e: [90], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 102, s: [90], e: [0], i: { x: [0.2], y: [1] }, o: { x: [0.5], y: [0] } },
            { t: 120, s: [0] },
          ],
        },
        r: { a: 0, k: 0 },
        p: {
          a: 1,
          k: [
            { t: 0, s: [92, 54, 0], e: [92, 54, 0], i: { x: [0], y: [0] }, o: { x: [1], y: [1] } },
            { t: 36, s: [92, 54, 0], e: [218, 65, 0], i: { x: [0.35], y: [1] }, o: { x: [0.45], y: [0] }, to: [42, 4, 0], ti: [-42, 0, 0] },
            { t: 76, s: [218, 65, 0], e: [338, 54, 0], i: { x: [0.35], y: [1] }, o: { x: [0.45], y: [0] }, to: [42, 0, 0], ti: [-42, 4, 0] },
            { t: 120, s: [338, 54, 0] },
          ],
        },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', d: 1, s: { a: 0, k: [11, 11] }, p: { a: 0, k: [0, 0] }, nm: 'Orb' },
            {
              ty: 'gf',
              o: { a: 0, k: 100 },
              r: 1,
              bm: 0,
              g: {
                p: 2,
                k: { a: 0, k: [0, 0.204, 0.827, 0.6, 1, 0.063, 0.725, 0.506] },
              },
              s: { a: 0, k: [-5, 0] },
              e: { a: 0, k: [5, 0] },
              t: 1,
              nm: 'OrbGradient',
            },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'OrbGroup',
        },
      ],
      ip: 0,
      op: 120,
      st: 0,
      bm: 0,
    },
  ],
};

interface TransferLottieBannerProps {
  livePair?: { from: DeviceOS; to: DeviceOS } | null;
  transferPhase?: 'idle' | 'active' | 'completed';
  compact?: boolean;
  customLottieData?: object | null;
}

export const TransferLottieBanner: React.FC<TransferLottieBannerProps> = ({
  livePair = null,
  transferPhase = 'idle',
  compact = false,
  customLottieData: propCustomLottieData = null,
}) => {
  const [pairIndex, setPairIndex] = useState(0);
  const [showCustomEditor, setShowCustomEditor] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [runtimeCustomData, setRuntimeCustomData] = useState<object | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);

  React.useEffect(() => {
    if (livePair) return;
    const interval = window.setInterval(() => {
      setPairIndex((prev) => (prev + 1) % HERO_DEVICE_PAIRS.length);
    }, 2800);
    return () => window.clearInterval(interval);
  }, [livePair]);

  const activeAnimationData = useMemo(() => {
    return runtimeCustomData ?? propCustomLottieData ?? customLottieData ?? DEFAULT_TRANSFER_LOTTIE_JSON;
  }, [propCustomLottieData, runtimeCustomData]);

  const currentPair = livePair ?? HERO_DEVICE_PAIRS[pairIndex];
  const isCompleted = transferPhase === 'completed';

  const handleApplyCustomLottie = () => {
    const trimmed = jsonInput.trim();
    if (!trimmed) {
      setRuntimeCustomData(null);
      setJsonError(null);
      setShowCustomEditor(false);
      return;
    }
    try {
      const parsed = JSON.parse(trimmed) as { layers?: unknown };
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.layers)) {
        setJsonError('JSON Lottie invalide (propriété "layers" manquante).');
        return;
      }
      setRuntimeCustomData(parsed);
      setJsonError(null);
      setShowCustomEditor(false);
    } catch {
      setJsonError('Syntaxe JSON invalide.');
    }
  };

  return (
    <div
      data-testid="transfer-lottie-banner"
      className={`relative mx-auto rounded-2xl border border-slate-300 bg-white shadow-sm dark:border-white/[0.08] dark:bg-zinc-900/55 dark:backdrop-blur-xl ${
        compact ? 'px-3.5 py-2.5' : 'mt-4 px-4 py-3 max-w-md sm:px-5'
      }`}
    >
      {/* Terminal Pair Header Caption */}
      <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-slate-800 dark:text-zinc-300">
        <AnimatePresence mode="wait">
          <motion.span
            key={`from-label-${currentPair.from}`}
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.18 }}
            className="whitespace-nowrap"
          >
            {getDeviceLabel(currentPair.from)}
          </motion.span>
        </AnimatePresence>

        <span className="text-[10px] font-semibold text-emerald-600 dark:font-medium dark:text-emerald-400">
          {isCompleted ? 'Transmis • 100 % brut' : 'Flux binaire sans perte'}
        </span>

        <AnimatePresence mode="wait">
          <motion.span
            key={`to-label-${currentPair.to}`}
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.18 }}
            className="whitespace-nowrap"
          >
            {getDeviceLabel(currentPair.to)}
          </motion.span>
        </AnimatePresence>
      </div>

      {/* Real lottie-react Vector Player */}
      <div className={`relative mx-auto w-full ${compact ? 'h-16 max-w-[300px]' : 'h-20 max-w-[360px]'}`}>
        <Lottie
          src={activeAnimationData}
          loop={!isCompleted}
          autoplay
          rendererSettings={{ preserveAspectRatio: 'xMidYMid meet' }}
          className="h-full w-full"
          aria-label="Animation vectorielle du flux de transfert entre appareils"
        />

        {/* Discreet Custom Lottie JSON Editor Trigger */}
        {!compact && (
          <button
            type="button"
            onClick={() => setShowCustomEditor((prev) => !prev)}
            title="Personnaliser le JSON Lottie (customLottieData)"
            aria-label="Personnaliser l'animation Lottie"
            className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 opacity-75 transition-opacity hover:opacity-100 hover:text-emerald-600 dark:text-zinc-500 dark:opacity-50 dark:hover:opacity-100 dark:hover:text-emerald-400"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Optional Discreet LottieFiles JSON Paste Drawer */}
      <AnimatePresence>
        {showCustomEditor && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="mt-2 space-y-2 border-t border-slate-300 pt-2.5 text-left dark:border-white/[0.08]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
                Coller un JSON LottieFiles (<code className="font-mono text-emerald-600 dark:text-emerald-400">customLottieData</code>)
              </span>
              <button
                type="button"
                onClick={() => setShowCustomEditor(false)}
                aria-label="Fermer l'éditeur JSON Lottie"
                className="text-slate-700 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              rows={2}
              value={jsonInput}
              onChange={(e) => {
                setJsonError(null);
                setJsonInput(e.target.value);
              }}
              placeholder='{"v":"5.7.4","fr":60,"layers":[...]} (laisser vide pour défaut)'
              className="w-full rounded-lg border border-slate-300 bg-slate-100 p-2 font-mono text-[11px] text-slate-900 placeholder:text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-white/10 dark:bg-[#07090B] dark:text-zinc-200 dark:placeholder:text-zinc-500"
            />
            {jsonError && <p className="text-[11px] text-red-600 dark:text-red-400">{jsonError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleApplyCustomLottie}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-zinc-950"
              >
                <Check className="h-3 w-3" />
                <span>Appliquer</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
