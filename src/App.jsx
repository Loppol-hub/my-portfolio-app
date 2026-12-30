import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Plus, Pencil, Trash2, RefreshCw, X, TrendingUp, TrendingDown, Inbox, Zap, Wallet, ChevronRight, ArrowUpDown, PlusCircle, MinusCircle, Gift, Sliders, Home, LayoutGrid, BarChart3, Settings, Search, History, Calendar, ChevronRight as ChevronRightIcon } from 'lucide-react';
import { LineChart, Line, BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, LabelList } from 'recharts';
import MoonAssistantChat from './MoonAssistantChat';

const getEffectiveRate = (type, rate) => {
  return parseFloat(rate) || 36.5;
};
const calcAssetMarketValue = (h, fxRateVal) => {
  if (!h || h.type === 'cash') return 0;
  const qty = parseFloat(h.quantity) || 0;
  const price = parseFloat(h.currentPrice) || 0;
  const currency = h.currency === 'USD' ? 'USD' : 'THB';
  const isDr = h.instrumentType === 'dr';
  const effRate = (currency === 'USD' && !isDr) ? getEffectiveRate(h.type, fxRateVal) : 1;
  return qty * price * effRate;
};
const calcAssetCostValue = (h, fxRateVal) => {
  if (!h || h.type === 'cash') return 0;
  const qty = parseFloat(h.quantity) || 0;
  const avg = parseFloat(h.avgCost) || 0;
  const currency = h.currency === 'USD' ? 'USD' : 'THB';
  const isDr = h.instrumentType === 'dr';
  const fixedRate = (currency === 'USD' && !isDr) ? (h.createdFxRate || fxRateVal) : 1;

  if (h.totalCostThb !== undefined && h.totalCostThb !== null) {
    return Number(h.totalCostThb);
  }
  return qty * avg * fixedRate;
};
// ---------- ประวัติพอร์ต: สร้างจุดที่เก็บค่าครบ ----------
const isThHolding = (h) => h.type === 'th_stock' && h.instrumentType !== 'dr';
const isUsHolding = (h) => h.type === 'foreign_stock' || (h.type === 'th_stock' && h.instrumentType === 'dr');

const buildHistoryPoint = (date, list, rate, tc, ca) => {
  const inv = (list || []).filter((h) => h && h.type !== 'cash');
  const sum = (arr, fn) => arr.reduce((s, h) => s + fn(h, rate), 0);
  const investedValue = sum(inv, calcAssetMarketValue);
  const investedCost = sum(inv, calcAssetCostValue);
  return {
    date,
    value: investedValue + (tc - investedCost + ca),   // มูลค่าสินทรัพย์รวม (รวมเงินสด)
    capital: tc,                                        // เงินต้น ณ ตอนนั้น
    investedValue,
    investedCost,
    thValue: sum(inv.filter(isThHolding), calcAssetMarketValue),
    thCost: sum(inv.filter(isThHolding), calcAssetCostValue),
    usValue: sum(inv.filter(isUsHolding), calcAssetMarketValue),
    usCost: sum(inv.filter(isUsHolding), calcAssetCostValue),
  };
};

// ---------- ตัวสำรองสำหรับจุดเก่าที่ยังไม่มีฟิลด์ (คำนวณย้อนหลังจากวันที่ในรายการ) ----------
const capitalAtDate = (date, initialCapital, ledger) => {
  let c = Number(initialCapital) || 0;
  (ledger || []).forEach((e) => {
    if (!e || !e.date || String(e.date) > date) return;
    const amt = parseFloat(e.amount) || 0;
    if (e.type === 'capital_add') c += amt;
    else if (e.type === 'capital_reduce') c -= amt;
  });
  return c;
};

const logCostThb = (l) => {
  if (l.totalCostThb != null && !isNaN(Number(l.totalCostThb))) return Number(l.totalCostThb);
  const isUsd = l.currency === 'USD' && l.assetType !== 'th_stock' && l.instrumentType !== 'dr';
  return (parseFloat(l.quantity) || 0) * (parseFloat(l.price) || 0) * (isUsd ? (parseFloat(l.tradeFx) || 36.5) : 1);
};

const costAtDate = (date, tradeLogs, filterFn = () => true) => {
  let c = 0;
  (tradeLogs || []).forEach((l) => {
    if (!l || !l.date || String(l.date) > date || !filterFn(l)) return;
    if (l.action === 'buy') c += logCostThb(l);
    else if (l.action === 'sell') c -= logCostThb(l);
  });
  return c;
};
const isThLog = (l) => l.assetType === 'th_stock' && l.instrumentType !== 'dr';
const isUsLog = (l) => l.assetType === 'foreign_stock' || (l.assetType === 'th_stock' && l.instrumentType === 'dr');
const ASSET_TYPES = [
  { key: 'th_stock', label: 'หุ้นไทย', color: '#C7A344', market: 'th', defaultCurrency: 'THB' },
  { key: 'foreign_stock', label: 'หุ้นนอก', color: '#38bdf8', market: 'us', defaultCurrency: 'USD' },
  { key: 'fund', label: 'กองทุน', color: '#C17B86', market: null, defaultCurrency: 'THB' },
  { key: 'gold', label: 'ทองคำ', color: '#D9823F', market: 'gold', defaultCurrency: 'USD' },
  { key: 'crypto', label: 'คริปโต', color: '#967ACC', market: 'crypto', defaultCurrency: 'USD' },
  { key: 'cash', label: 'เงินสด', color: '#7C8B9E', market: null, defaultCurrency: 'THB' },
  { key: 'other', label: 'อื่นๆ', color: '#4F9E93', market: null, defaultCurrency: 'THB' },
];
const typeInfo = (key) => ASSET_TYPES.find((t) => t && t.key === key) || ASSET_TYPES[ASSET_TYPES.length - 1];
const TICKER_HINT = {
  th_stock: 'เช่น PTT หรือ PTT.BK',
  foreign_stock: 'เช่น AAPL, MSFT',
  crypto: 'เช่น BTC, ETH',
  gold: 'เช่น XAU (ถ้ามี)',
};

const LEDGER_LABELS = { capital_add: 'เพิ่มทุน', capital_reduce: 'ลดทุน', profit: 'กำไรจากการขาย', loss: 'ขาดทุนจากการขาย', dividend: 'ปันผล', rebalance: 'รีบาลานซ์' };

const getEffectiveInstrumentType = (type, instType) => {
  return (type === 'th_stock' || type === 'foreign_stock') ? (instType || 'stock') : 'stock';
};

const checkIsDirectFee = (type, instType) => {
  const effInst = getEffectiveInstrumentType(type, instType);
  return ['foreign_stock', 'gold'].includes(type) || ['dr', 'etf'].includes(effInst);
};

const isFeeExcludedFromAssetCost = (type, instrumentType) => {
  const effInst = getEffectiveInstrumentType(type, instrumentType);
  if (type === 'th_stock' && effInst === 'stock') return false;
  if (type === 'crypto') return false;
  return true;
};
const getSellPnlNetThb = (log, fxRateVal) => {
  const isUsd = log.currency === 'USD' && log.assetType !== 'th_stock' && log.instrumentType !== 'dr';
  const fx = isUsd ? (parseFloat(log.tradeFx) || fxRateVal) : 1;
  const raw = log.pnlThb !== undefined ? Number(log.pnlThb) : (parseFloat(log.pnl) || 0) * fx;
  const excl = isFeeExcludedFromAssetCost(log.assetType, getEffectiveInstrumentType(log.assetType, log.instrumentType));
  return excl ? raw - (parseFloat(log.feeThbRecord) || 0) : raw;
};
const sanitizeAndPruneHistory = (histList) => {
  if (!Array.isArray(histList)) return [];
  const map = {};
  histList.forEach((item) => {
    if (item && item.date && Number.isFinite(item.value)) map[item.date] = item; // เก็บทุกฟิลด์
  });
  return Object.keys(map)
    .sort()
    .filter((date) => date >= APP_START_DATE)
    .slice(-12)
    .map((date) => ({ ...map[date], date }));
};

const sanitizeAndPruneYearlyHistory = (histList) => {
  if (!Array.isArray(histList)) return [];
  const map = {};
  histList.forEach((item) => {
    if (item && item.date && Number.isFinite(item.value)) {
      const yr = String(item.date).slice(0, 4);
      map[yr] = { ...item, date: yr };
    }
  });
  return Object.keys(map)
    .sort()
    .slice(-10)
    .map((yr) => map[yr]);
};

const getBiMonthlySlotDate = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const day = now.getDate();
  const lastDay = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, '0');

  let slotDate = null;
  if (day >= 15 && day < lastDay) {
    slotDate = `${y}-${mm}-15`;
  } else if (day >= lastDay) {
    slotDate = `${y}-${mm}-${String(lastDay).padStart(2, '0')}`;
  }

  if (slotDate && slotDate < '2026-11-30') return null;
  return slotDate;
};

const getYearEndSlotDate = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const h = now.getHours();
  if (m === 12 && d === 31) {

    return `${y}-12-31`;
  }
  return null;
};

function hexToHsl(hex) {
  const c = (hex || '').replace('#', '');
  if (c.length < 6) return { h: 0, s: 0, l: 50 };
  const r = parseInt(c.substring(0, 2), 16) / 255;
  const g = parseInt(c.substring(2, 4), 16) / 255;
  const b = parseInt(c.substring(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}
function hslToHex(h, s, l) {
  h /= 360; s /= 100; l /= 100;
  let r, g, b;
  if (s === 0) { r = g = b = l; } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3); g = hue2rgb(p, q, h); b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
function shadeSet(hex, n) {
  if (n <= 0) return [];
  if (n === 1) return [hex];
  const { h, s, l } = hexToHsl(hex);
  const arr = [];
  for (let i = 0; i < n; i++) {
    const delta = (i - (n - 1) / 2) * (34 / (n - 1 || 1));
    const nl = Math.min(82, Math.max(22, l + delta));
    arr.push(hslToHex(h, Math.max(20, s), nl));
  }
  return arr;
}
function darken(hex, amt) {
  const { h, s, l } = hexToHsl(hex);
  return hslToHex(h, s, Math.max(8, l - amt));
}

function ExplodedPie3D({ data, rx = 88, depth = 20, explode = 7 }) {
  const safeData = Array.isArray(data) ? data : [];
  const cleanedData = safeData
    .map((d) => ({
      ...d,
      value: Math.max(0, Number(d?.value) || 0),
    }))
    .filter((d) => d.value > 0);
  const totalCleaned = cleanedData.reduce((sum, d) => sum + d.value, 0);

  const ry = rx * 0.55;
  const pad = explode + 12;
  const width = rx * 2 + pad * 2;
  const height = ry * 2 + depth + pad * 2;
  const cx = rx + pad;
  const cy = ry + pad;

  if (isNaN(totalCleaned) || totalCleaned <= 0 || cleanedData.length === 0) {
    return <div className="pf-pie-empty" style={{ width, height }} />;
  }

  const topPt = (theta, ox, oy) => ({ x: ox + rx * Math.sin(theta), y: oy - ry * Math.cos(theta) });
  const botPt = (theta, ox, oy) => { const p = topPt(theta, ox, oy); return { x: p.x, y: p.y + depth }; };

let cursor = 0;
const slices = cleanedData.map((d) => {
  let frac = totalCleaned > 0 ? d.value / totalCleaned : 0;
  if (frac >= 0.9999 || cleanedData.length === 1) frac = 0.99999;
  const a0 = cursor;
  const a1 = cursor + frac * Math.PI * 2;
  cursor = a1;
  const mid = (a0 + a1) / 2;
  const ox = cx + Math.sin(mid) * explode;
  const oy = cy - Math.cos(mid) * explode * (ry / rx);
  return { ...d, a0, a1, mid, frac, ox, oy };
});

  const FRONT_START = Math.PI / 2, FRONT_END = Math.PI * 1.5;
  const sidePaths = slices.map((sl) => {
    const s = Math.max(sl.a0, FRONT_START);
    const e = Math.min(sl.a1, FRONT_END);
    if (e <= s) return null;
    const large = (e - s) > Math.PI ? 1 : 0;
    const tS = topPt(s, sl.ox, sl.oy), tE = topPt(e, sl.ox, sl.oy);
    const bS = botPt(s, sl.ox, sl.oy), bE = botPt(e, sl.ox, sl.oy);
    const path = `M ${tS.x} ${tS.y} A ${rx} ${ry} 0 ${large} 1 ${tE.x} ${tE.y} L ${bE.x} ${bE.y} A ${rx} ${ry} 0 ${large} 0 ${bS.x} ${bS.y} Z`;
    return { key: sl.key, path, fill: darken(sl.color, 20) };
  }).filter(Boolean);

  const topPaths = slices.map((sl) => {
    const large = (sl.a1 - sl.a0) > Math.PI ? 1 : 0;
    const p0 = topPt(sl.a0, sl.ox, sl.oy), p1 = topPt(sl.a1, sl.ox, sl.oy);
    const path = `M ${sl.ox} ${sl.oy} L ${p0.x} ${p0.y} A ${rx} ${ry} 0 ${large} 1 ${p1.x} ${p1.y} Z`;
    const pct = sl.frac * 100;
    const labelR = rx * 0.58;
    const lx = sl.ox + Math.sin(sl.mid) * labelR;
    const ly = sl.oy - Math.cos(sl.mid) * (ry * 0.58) + depth * 0.32;
    return { key: sl.key, path, fill: sl.color, pct, lx, ly, showLabel: pct >= 5 };
  });

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="pf-pie3d-svg" style={{ background: 'transparent' }}>
      {sidePaths.map((s) => <path key={`side-${s.key}`} d={s.path} fill={s.fill} />)}
      {topPaths.map((s) => <path key={`top-${s.key}`} d={s.path} fill={s.fill} stroke="var(--bg)" strokeWidth="2" />)}
      {topPaths.map((s) => s.showLabel && (
        <text key={`label-${s.key}`} x={s.lx} y={s.ly} textAnchor="middle" dominantBaseline="middle" className="pf-pie3d-label">
          {Math.round(s.pct)}%
        </text>
      ))}
    </svg>
  );
}

const fmt = (n, digits = 2, isCrypto = false) => {
  const num = parseFloat(n);
  if (n === null || n === undefined || isNaN(num)) return '-';
  if (isCrypto) {
    const absN = Math.abs(num);
    if (absN > 0 && absN < 1) {
      const str = num.toString();
      if (!str.includes('e')) {
        const decimals = str.split('.')[1] || '';
        let firstNonZeroIdx = 0;
        for (let i = 0; i < decimals.length; i++) {
          if (decimals[i] !== '0') {
            firstNonZeroIdx = i + 1;
            break;
          }
        }
        const d = Math.max(2, firstNonZeroIdx);
        return new Intl.NumberFormat('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d }).format(num);
      }
    }
  }
  return new Intl.NumberFormat('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(num);
};

const todayStr = () => {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const thaiDateAD = (iso) => {
  if (!iso) return '-';
  const cleanIso = String(iso).split('T')[0];
  const parts = cleanIso.split('-');
  if (parts.length === 3) {
    const [yyyy, mm, dd] = parts;
    return `${dd}-${mm}-${yyyy}`;
  }
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
};

const calcDaysAgo = (dateStr) => {
  if (!dateStr) return 0;
  // ตัดเวลา (ถ้ามี) ออกให้เหลือเฉพาะ YYYY-MM-DD
  const cleanIso = String(dateStr).split('T')[0];
  const parts = cleanIso.split('-');
  if (parts.length !== 3) return 0;
  
  const [y, m, d] = parts.map(Number);
  const targetDate = new Date(y, m - 1, d);
  if (isNaN(targetDate.getTime())) return 0;

  const now = new Date();
  // เคลียร์ชั่วโมง นาที วินาที ของวันปัจจุบันเพื่อให้คำนวณจำนวนวันได้แม่นยำ
  const nowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const diffTime = nowDate - targetDate;
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
};

const emptyForm = { 
  name: '', ticker: '', type: 'th_stock', quantity: '', avgCost: '', currentPrice: '', currency: 'THB', industry: '', instrumentType: 'stock',
  feePct: '0', feeCurrency: 'THB', tradeDate: todayStr(), note: '',
  tradeAction: 'none', tradeQty: '', tradePrice: '', tradeFx: ''
};

const INSTRUMENT_TYPES = [
  { key: 'stock', label: 'หุ้นรายตัว' },
  { key: 'dr', label: 'DR (Depositary Receipt)' },
  { key: 'etf', label: 'ETF' },
];
const INSTRUMENT_RANK = { stock: 0, dr: 1, etf: 2 };

const getDynamicDomain = (val1, val2) => {
  const v1 = parseFloat(val1) || 0;
  const v2 = parseFloat(val2) || 0;

  const minVal = Math.min(v1, v2);
  const maxVal = Math.max(v1, v2);

  if (minVal === 0 && maxVal === 0) return [0, 10000];

  const range = maxVal - minVal;
  const padding = Math.max(range * 0.5, Math.abs(maxVal) * 0.05, Math.abs(minVal) * 0.05, 2000);

  const bottom = minVal >= 0
    ? Math.max(0, Math.floor((minVal - padding) / 1000) * 1000)
    : Math.floor((minVal - padding) / 1000) * 1000;
  const top = Math.ceil((maxVal + padding) / 1000) * 1000;

  return [bottom, top];
};

const getSeriesDomain = (series, keys, extraVals = []) => {
  const nums = [];
  (series || []).forEach((pt) => {
    if (!pt) return;
    keys.forEach((k) => {
      if (typeof pt[k] === 'number' && !isNaN(pt[k])) nums.push(pt[k]);
    });
  });
  extraVals.forEach((v) => {
    const n = parseFloat(v);
    if (!isNaN(n)) nums.push(n);
  });
  if (nums.length === 0) return [0, 10000];
  return getDynamicDomain(Math.min(...nums), Math.max(...nums));
};

const APP_START_DATE = '2026-12-31';
// สลอตของเดือนปัจจุบัน = วันสิ้นเดือน และเขียนทับทุกครั้งที่อัปเดตราคา
// พอข้ามเดือน สลอตเดือนเก่าจะไม่ถูกแตะอีก กลายเป็นค่าล็อกโดยอัตโนมัติ
const getCurrentSlotDate = (now = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  const y = now.getFullYear(), m = now.getMonth() + 1;
  const slot = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
  return slot >= APP_START_DATE ? slot : null;
};

export default function PortfolioApp() {
  const [activeTab, setActiveTab] = useState(3);
  const [holdings, setHoldings] = useState([]);
  const [tradeLogs, setTradeLogs] = useState([]);
  const [history, setHistory] = useState([]);
  const [yearlyHistory, setYearlyHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [panel, setPanel] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [updateDraft, setUpdateDraft] = useState({});
  const [toast, setToast] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState(null);
  
  const [editingLog, setEditingLog] = useState(null);
  const [tradeLogForm, setTradeLogForm] = useState({ quantity: '', price: '', fee: '', pnl: '', date: todayStr(), note: '' });

  const [pendingImport, setPendingImport] = useState(null);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef(null);
  const [chartModeByType, setChartModeByType] = useState({});
  const cashCtxRef = useRef({ totalCapital: 0, cashAdjTotal: 0 });
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [tradeFilterType, setTradeFilterType] = useState('all');
  const [showCatMenu, setShowCatMenu] = useState(false);
  const [tradeSearchQuery, setTradeSearchQuery] = useState('');
  const [tradeStartDate, setTradeStartDate] = useState('');
  const [tradeEndDate, setTradeEndDate] = useState('');

  const [expandedLotsId, setExpandedLotsId] = useState(null);

  const [sortModeByType, setSortModeByType] = useState({});
  const cycleSortMode = (typeKey, maxMode = 2) => {
    setSortModeByType((prev) => {
      const current = prev[typeKey] || 0;
      const next = (current + 1) % (maxMode + 1);
      return { ...prev, [typeKey]: next };
    });
  };

  const [excludedTypes, setExcludedTypes] = useState({});
  const toggleChartMode = (typeKey) => {
    setChartModeByType((prev) => ({ ...prev, [typeKey]: prev[typeKey] === 'industry' ? 'holding' : 'industry' }));
  };

  const toggleTypeInclusion = (typeKey) => {
    setExcludedTypes((prev) => {
      const next = { ...prev, [typeKey]: !prev[typeKey] };
      window.storage.set('excluded-types', JSON.stringify(next), false).catch(() => {});
      return next;
    });
  };

  const [backendUrl, setBackendUrl] = useState('');
  const [backendDraft, setBackendDraft] = useState('');
  const [fetchingPrices, setFetchingPrices] = useState(false);
  const [fetchIssues, setFetchIssues] = useState([]);
  const [fxRate, setFxRate] = useState(36.5);
  const [fxDraft, setFxDraft] = useState('36.5');
  const [fetchingFx, setFetchingFx] = useState(false);
  const holdingsRef = useRef(holdings);
  const historyRef = useRef(history);
  const yearlyHistoryRef = useRef(yearlyHistory);
  const fxRateRef = useRef(fxRate);
  const backendUrlRef = useRef(backendUrl);
  useEffect(() => { holdingsRef.current = holdings; }, [holdings]);
  useEffect(() => { historyRef.current = history; }, [history]);
  useEffect(() => { yearlyHistoryRef.current = yearlyHistory; }, [yearlyHistory]);
  useEffect(() => { fxRateRef.current = fxRate; }, [fxRate]);
  useEffect(() => { backendUrlRef.current = backendUrl; }, [backendUrl]);
  const [initialCapital, setInitialCapital] = useState(0);
  const [initialCapitalDraft, setInitialCapitalDraft] = useState('');
  const [ledger, setLedger] = useState([]);
  const [ledgerType, setLedgerType] = useState(null);
  const [ledgerAmount, setLedgerAmount] = useState('');
  const [ledgerSign, setLedgerSign] = useState('+');
  const [ledgerError, setLedgerError] = useState('');
  const [ledgerNote, setLedgerNote] = useState('');
  const [ledgerDate, setLedgerDate] = useState('');

  const openLedgerForm = (type) => {
    setLedgerType(type);
    setLedgerAmount('');
    setLedgerSign('+');
    setLedgerError('');
    setLedgerNote('');
    setLedgerDate(todayStr());
    setPanel('ledger');
  };

  const submitLedger = () => {
    const amt = parseFloat(ledgerAmount);
    if (isNaN(amt) || amt <= 0) {
      setLedgerError('กรอกจำนวนเงินให้ถูกต้อง');
      return;
    }
    const finalAmount = ledgerType === 'rebalance' && ledgerSign === '-' ? -amt : amt;
    const newEntry = {
      id: Date.now().toString(),
      type: ledgerType,
      amount: ledgerType === 'rebalance' ? finalAmount : Math.abs(finalAmount),
      date: ledgerDate || todayStr(),
      note: ledgerNote.trim(),
      ...(ledgerType === 'dividend' ? { invested: totalInvestedCost } : {})
    };
    const next = [newEntry, ...(ledger || [])];
    saveLedger(next);
    setPanel('cashManage');
    showToast('บันทึกสำเร็จ');
  };

  const [ledgerSearchQuery, setLedgerSearchQuery] = useState('');

  const [graphModeTotal, setGraphModeTotal] = useState('all');
  const [graphModeGain, setGraphModeGain] = useState('all');
  const [graphModeTh, setGraphModeTh] = useState('all');
  const [graphModeUs, setGraphModeUs] = useState('all');

  useEffect(() => { load(); }, []);

 useEffect(() => {
  if (loading || loadError) return;
  saveHistoryIfNeeded(holdingsRef.current, fxRateRef.current); // บันทึกก่อน แม้ไม่มี Backend
  runAutoPriceUpdate();                                         // ถ้าดึงราคาได้ จะเขียนทับด้วยราคาใหม่
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [loading, loadError]);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2200); };

  const load = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      let h = [];
      let logs = [];
      let hist = [];
      let yHist = [];
      try {
        const r = await window.storage.get('holdings', false);
        if (r && r.value) h = JSON.parse(r.value);
      } catch (e) { /* no data */ }
      try {
        const rLogs = await window.storage.get('trade-logs', false);
        if (rLogs && rLogs.value) logs = JSON.parse(rLogs.value);
      } catch (e) { /* no data */ }
      try {
        const r2 = await window.storage.get('portfolio-history', false);
        if (r2 && r2.value) hist = sanitizeAndPruneHistory(JSON.parse(r2.value));
      } catch (e) { /* no data */ }
      try {
        const rY = await window.storage.get('portfolio-yearly-history', false);
        if (rY && rY.value) yHist = sanitizeAndPruneYearlyHistory(JSON.parse(rY.value));
      } catch (e) { /* no data */ }

      let url = '';
      try {
        const r3 = await window.storage.get('backend-url', false);
        if (r3 && r3.value) url = r3.value;
      } catch (e) { /* not set */ }
      let fx = 36.5;
      try {
        const r4 = await window.storage.get('fx-usdthb', false);
        if (r4 && r4.value) fx = parseFloat(r4.value) || 36.5;
      } catch (e) { /* not set */ }
      let capital = 0;
      try {
        const r5 = await window.storage.get('initial-capital', false);
        if (r5 && r5.value) capital = parseFloat(r5.value) || 0;
      } catch (e) { /* not set */ }
      let ledgerData = [];
      try {
        const r6 = await window.storage.get('cash-ledger', false);
        if (r6 && r6.value) ledgerData = JSON.parse(r6.value);
      } catch (e) { /* not set */ }
      let excluded = {};
      try {
        const r7 = await window.storage.get('excluded-types', false);
        if (r7 && r7.value) excluded = JSON.parse(r7.value);
      } catch (e) { /* not set */ }

      setHoldings(Array.isArray(h) ? h : []);
      setTradeLogs(Array.isArray(logs) ? logs : []);
      setHistory(Array.isArray(hist) ? hist : []);
      setYearlyHistory(Array.isArray(yHist) ? yHist : []);
      setBackendUrl(url);
      setBackendDraft(url);
      setFxRate(isNaN(fx) ? 36.5 : fx);
      setFxDraft(String(isNaN(fx) ? 36.5 : fx));
      setInitialCapital(isNaN(capital) ? 0 : capital);
      setInitialCapitalDraft(capital > 0 ? String(capital) : '');
      setLedger(Array.isArray(ledgerData) ? ledgerData : []);
      setExcludedTypes(excluded && typeof excluded === 'object' ? excluded : {});
      const currentYear = new Date().getFullYear();

      const lastSavedYear = localStorage.getItem('pf_last_saved_year');

      if (!lastSavedYear || parseInt(lastSavedYear) < currentYear - 1) {

      const targetYear = currentYear - 1;

      console.log(`บันทึกข้อมูลสรุปสิ้นปี ${targetYear} เรียบร้อย`);

      localStorage.setItem('pf_last_saved_year', targetYear);
     }
    } catch (e) {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const saveHoldings = async (next) => {
    const arr = Array.isArray(next) ? next : [];
    setHoldings(arr);
    try { await window.storage.set('holdings', JSON.stringify(arr), false); }
    catch (e) { showToast('บันทึกไม่สำเร็จ'); }
  };

  const saveTradeLogs = async (next) => {
    const arr = Array.isArray(next) ? next : [];
    setTradeLogs(arr);
    try { await window.storage.set('trade-logs', JSON.stringify(arr), false); }
    catch (e) { showToast('บันทึกประวัติการซื้อขายไม่สำเร็จ'); }
  };

  const saveHistory = async (next) => {
    const pruned = sanitizeAndPruneHistory(next);
    setHistory(pruned);
    try { await window.storage.set('portfolio-history', JSON.stringify(pruned), false); }
    catch (e) { showToast('บันทึกประวัติไม่สำเร็จ'); }
  };

  const saveYearlyHistory = async (next) => {
    const pruned = sanitizeAndPruneYearlyHistory(next);
    setYearlyHistory(pruned);
    try { await window.storage.set('portfolio-yearly-history', JSON.stringify(pruned), false); }
    catch (e) { showToast('บันทึกประวัติรายปีไม่สำเร็จ'); }
  };

  const saveHistoryIfNeeded = async (list, rate) => {
    const { totalCapital: tc, cashAdjTotal: ca } = cashCtxRef.current;

    const slot = getCurrentSlotDate();
    if (slot) {
      const rest = (historyRef.current || []).filter((p) => p && p.date !== slot);
      await saveHistory([...rest, buildHistoryPoint(slot, list, rate, tc, ca)]);
    }

    const yr = String(new Date().getFullYear());
    if (`${yr}-12-31` >= APP_START_DATE) {
      const restY = (yearlyHistoryRef.current || []).filter((p) => p && String(p.date).slice(0, 4) !== yr);
      await saveYearlyHistory([...restY, buildHistoryPoint(`${yr}-12-31`, list, rate, tc, ca)]);
    }
  };

  const saveLedger = async (next) => {
    const arr = Array.isArray(next) ? next : [];
    setLedger(arr);
    try { await window.storage.set('cash-ledger', JSON.stringify(arr), false); } catch (e) { /* ignore */ }
  };

  const getEffectiveRate = (type, rate) => {
    return parseFloat(rate) || 36.5;
  };

    const enriched = useMemo(() => {
    const safeHoldings = Array.isArray(holdings) ? holdings : [];
    return safeHoldings.map((h) => {
      const qty = parseFloat(h?.quantity) || 0;
      const avg = parseFloat(h?.avgCost) || 0;
      const price = parseFloat(h?.currentPrice) || 0;
      const currency = h?.currency === 'USD' ? 'USD' : 'THB';
      const isDr = h?.instrumentType === 'dr';

      // เรียกใช้ Helper ที่เราเพิ่งประกาศไว้ด้านบน
      const marketValue = calcAssetMarketValue(h, fxRate);
      const costValue = calcAssetCostValue(h, fxRate);

      const gain = marketValue - costValue;
      const gainPct = costValue > 0 ? (gain / costValue) * 100 : 0;

      let effectiveType = h?.type;
      if (effectiveType === 'th_stock' && h?.instrumentType === 'dr') {
        effectiveType = 'foreign_stock';
      }
      return { 
        ...h, 
        type: effectiveType, 
        qty: isNaN(qty) ? 0 : qty, 
        avg: isNaN(avg) ? 0 : avg, 
        price: isNaN(price) ? 0 : price, 
        currency, 
        marketValue: isNaN(marketValue) ? 0 : marketValue, 
        costValue: isNaN(costValue) ? 0 : costValue, 
        gain: isNaN(gain) ? 0 : gain, 
        gainPct: isNaN(gainPct) ? 0 : gainPct 
      };
    });
  }, [holdings, fxRate]);

  const totalInvestedValue = useMemo(() => (enriched || []).filter((h) => h?.type !== 'cash').reduce((s, h) => s + (h?.marketValue || 0), 0), [enriched]);
  const totalInvestedCost = useMemo(() => (enriched || []).filter((h) => h?.type !== 'cash').reduce((s, h) => s + (h?.costValue || 0), 0), [enriched]);

  const capitalAddTotal = useMemo(() => (ledger || []).filter((e) => e && e.type === 'capital_add').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0), [ledger]);
  const capitalReduceTotal = useMemo(() => (ledger || []).filter((e) => e && e.type === 'capital_reduce').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0), [ledger]);
  const capitalAdjTotal = useMemo(() => capitalAddTotal - capitalReduceTotal, [capitalAddTotal, capitalReduceTotal]);

      const combinedLedger = useMemo(() => {
    let list = Array.isArray(ledger) ? ledger.filter(e => e) : [];
    (tradeLogs || []).forEach((log) => {
      if (log && log.action === 'sell' && log.pnl !== undefined) {
        const logFx = (log.currency === 'USD' && log.assetType !== 'th_stock' && log.instrumentType !== 'dr') ? (parseFloat(log.tradeFx) || fxRate) : 1;
        let pnlThb = log.pnlThb !== undefined ? log.pnlThb : ((log.currency === 'USD' || log.assetType === 'foreign_stock') ? ((parseFloat(log.pnl) || 0) * logFx) : (parseFloat(log.pnl) || 0));
        
        // ดึงค่า pnlThb จาก log มาใช้ตรงๆ โดยไม่มีการหักค่าธรรมเนียมซ้ำซ้อนอีก
        if (!isNaN(pnlThb) && Math.abs(pnlThb) > 0.001) {
          list.push({
            id: 'log_pnl_' + log.id,
            type: pnlThb >= 0 ? 'profit' : 'loss',
            amount: Math.abs(pnlThb),
            date: log.date || todayStr(),
            note: `ขาย ${log.assetName || ''}` + (log.note ? ` (${log.note})` : '')
          });
        }
      }
    });
    return list;
  }, [ledger, tradeLogs, fxRate]);

  const totalFees = useMemo(() => (ledger || []).filter(e => e && e.type === 'fee').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0), [ledger]);
  const performanceTotal = useMemo(() => (
    (combinedLedger || []).filter((e) => e && e.type === 'profit').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0)
    - (combinedLedger || []).filter((e) => e && (e.type === 'loss' || e.type === 'fee')).reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0)
  ), [combinedLedger]);

  const rebalanceTotal = useMemo(() => (
    (combinedLedger || []).filter((e) => e && e.type === 'rebalance').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0)
  ), [combinedLedger]);

  const cashAdjTotal = useMemo(() => (
    performanceTotal + (combinedLedger || []).filter((e) => e && e.type === 'dividend').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0) + rebalanceTotal
  ), [combinedLedger, performanceTotal, rebalanceTotal]);

  const profitAdjTotal = useMemo(() => (
    performanceTotal + (combinedLedger || []).filter((e) => e && e.type === 'dividend').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0)
  ), [combinedLedger, performanceTotal]);

  const totalCapital = initialCapital + capitalAdjTotal;
  const computedCash = (totalCapital - totalInvestedCost + cashAdjTotal);
  cashCtxRef.current = { totalCapital, cashAdjTotal };
    const cashRatio = useMemo(() => {
    const invVal = totalInvestedValue;
    if (invVal <= 0) return 0;
    return (computedCash / invVal) * 100;
  }, [totalInvestedValue, computedCash]);

  const cashPctOfTotal = useMemo(() => {
    const totalVal = totalInvestedValue + computedCash;
    if (totalVal <= 0) return 0;
    return (computedCash / totalVal) * 100;
  }, [totalInvestedValue, computedCash]);

  const totalRealizedPnL = performanceTotal;

  const realizedPnLByType = useMemo(() => {
    const pnlMap = { th_stock: 0, foreign_stock: 0, fund: 0, gold: 0, crypto: 0, other: 0 };
    (tradeLogs || []).forEach((log) => {
      if (log && log.action === 'sell' && log.pnl !== undefined) {
        let t = log.assetType || 'th_stock';
        if (t === 'th_stock' && log.instrumentType === 'dr') {
          t = 'foreign_stock';
        }
    const pnlThb = getSellPnlNetThb(log, fxRate);

        if (!isNaN(pnlThb)) {
          pnlMap[t] = (pnlMap[t] || 0) + pnlThb;
        }
      }
    });
    return pnlMap;
  }, [tradeLogs, fxRate]);
  
    const monthlySummaries = useMemo(() => {
    const map = {};
    (tradeLogs || []).forEach(log => {
      if (!log || !log.date) return;
      const ym = String(log.date).slice(0, 7); // 'YYYY-MM'
      if (!map[ym]) {
        map[ym] = {
          month: ym,
          buyCount: 0,
          buyVolumeThb: 0,
          buyFeeThb: 0,
          sellCount: 0,
          sellVolumeThb: 0,
          sellFeeThb: 0,
          realizedPnLThb: 0
        };
      }
      const logFx = (log.currency === 'USD' && log.assetType !== 'th_stock' && log.instrumentType !== 'dr') ? (parseFloat(log.tradeFx) || fxRate) : 1;
      const qty = parseFloat(log.quantity) || 0;
      const price = parseFloat(log.price) || 0;
      const subtotalThb = (log.currency === 'USD' && log.instrumentType !== 'dr') ? (qty * price * logFx) : (qty * price);
      const feeThb = log.feeThbRecord || 0;

      if (log.action === 'buy') {
        map[ym].buyCount += 1;
        map[ym].buyVolumeThb += subtotalThb;
        map[ym].buyFeeThb += feeThb;
      } else if (log.action === 'sell') {
        map[ym].sellCount += 1;
        map[ym].sellVolumeThb += subtotalThb;
        map[ym].sellFeeThb += feeThb;

        let pnlThb = log.pnlThb !== undefined ? log.pnlThb : ((log.currency === 'USD' || log.assetType === 'foreign_stock') ? ((parseFloat(log.pnl) || 0) * logFx) : (parseFloat(log.pnl) || 0));
        const effInst = getEffectiveInstrumentType(log.assetType, log.instrumentType);
        const excludeFee = isFeeExcludedFromAssetCost(log.assetType, effInst);
        if (excludeFee && feeThb) {
          pnlThb -= feeThb;
        }
        map[ym].realizedPnLThb += pnlThb;
      }
    });
    return Object.values(map).sort((a, b) => b.month.localeCompare(a.month));
  }, [tradeLogs, fxRate]);
  
  const recentLedger = useMemo(() => {
    let list = Array.isArray(combinedLedger) ? combinedLedger.slice().sort((a, b) => (b?.date || '').localeCompare(a?.date || '') || String(b?.id || '').localeCompare(String(a?.id || ''))) : [];
    const q = ledgerSearchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((e) => {
        if (!e) return false;
        const label = String(LEDGER_LABELS[e.type] || e.type || '').toLowerCase();
        const note = String(e.note || '').toLowerCase();
        const amt = String(e.amount ?? '');
        return label.includes(q) || note.includes(q) || amt.includes(q);
      });
    }
    return list;
  }, [combinedLedger, ledgerSearchQuery]);

  const currentYearKey = String(new Date().getFullYear());
  const [selectedYear, setSelectedYear] = useState(currentYearKey);
  const yearOptions = useMemo(() => {
    const set = new Set([currentYearKey, ...(combinedLedger || []).map((e) => (e?.date || '').slice(0, 4)).filter(Boolean), ...(history || []).map((h) => (h?.date || '').slice(0, 4)).filter(Boolean)]);
    return Array.from(set).sort((a, b) => b.localeCompare(a)).slice(0, 5);
  }, [combinedLedger, history, currentYearKey]);

  useEffect(() => {
    if (!yearOptions.includes(selectedYear)) setSelectedYear(yearOptions[0] || currentYearKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearOptions]);

  const yearSummary = useMemo(() => {
    const d = { capital_add: 0, capital_reduce: 0, profit: 0, loss: 0, dividend: 0, rebalance: 0, fee: 0 };
    let rebalanceIn = 0;
    let rebalanceOut = 0;
    (combinedLedger || []).forEach((e) => {
      if (e && (e?.date || '').slice(0, 4) === selectedYear) {
        const amt = parseFloat(e.amount) || 0;
        if (e.type === 'rebalance') {
          d.rebalance = (d.rebalance || 0) + amt;
          if (amt >= 0) rebalanceIn += amt;
          else rebalanceOut += Math.abs(amt);
        } else if (e.type === 'fee') {
          d.fee = (d.fee || 0) + amt;
        } else if (d[e.type] !== undefined) {
          d[e.type] = (d[e.type] || 0) + amt;
        }
      }
    });
    const net = d.capital_add - d.capital_reduce - d.fee + d.profit - d.loss + d.dividend + d.rebalance;
    const totalIn = d.capital_add + d.profit + d.dividend + rebalanceIn;
    const totalOut = d.capital_reduce + d.fee + d.loss + rebalanceOut;
    const totalFlow = totalIn + totalOut;
    const inPct = totalFlow > 0 ? (totalIn / totalFlow) * 100 : 0;
    return { ...d, net, totalIn, totalOut, inPct };
  }, [combinedLedger, selectedYear]);

  const totalGain = totalInvestedValue - totalInvestedCost;
  const totalGainPct = totalInvestedCost > 0 ? (totalGain / totalInvestedCost) * 100 : 0;

  const byType = useMemo(() => {
    const map = {};
    (enriched || []).forEach((h) => { if (h && h.type !== 'cash') map[h.type] = (map[h.type] || 0) + (h.marketValue || 0); });
    const list = ASSET_TYPES.filter((t) => t && t.key !== 'cash').map((t) => ({ ...t, value: map[t.key] || 0 })).filter((t) => t.value > 0);
    const cashType = ASSET_TYPES.find((t) => t && t.key === 'cash');
    list.push({ ...cashType, value: computedCash });
    return list.sort((a, b) => b.value - a.value);
  }, [enriched, computedCash]);

  const displayByType = useMemo(() => (byType || []).filter((t) => t && !excludedTypes[t.key]), [byType, excludedTypes]);
  const displayTotalValue = useMemo(() => (displayByType || []).reduce((s, t) => s + (t?.value || 0), 0), [displayByType]);
  
  const visibleInvestedCost = useMemo(() => {
    return (enriched || []).filter((h) => h && h.type !== 'cash' && !excludedTypes[h.type]).reduce((s, h) => s + (h?.costValue || 0), 0);
  }, [enriched, excludedTypes]);

  const visibleInvestedGain = useMemo(() => {
    return (enriched || []).filter((h) => h && h.type !== 'cash' && !excludedTypes[h.type]).reduce((s, h) => s + (h?.gain || 0), 0);
  }, [enriched, excludedTypes]);

  const heroProfitAmount = useMemo(() => {
    return visibleInvestedGain + profitAdjTotal;
  }, [visibleInvestedGain, profitAdjTotal]);

  const heroProfitPct = useMemo(() => {
    const base = totalCapital > 0 ? totalCapital : visibleInvestedCost;
    return base > 0 ? (heroProfitAmount / base) * 100 : null;
  }, [heroProfitAmount, totalCapital, visibleInvestedCost]);

  const lastUpdated = useMemo(() => {
    const dates = (holdings || []).map((h) => h?.lastUpdated).filter(Boolean).sort();
    return dates.length ? dates[dates.length - 1] : null;
  }, [holdings]);

  const historyMonthly = useMemo(() => {
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  // จุดอดีตที่บันทึกไว้ (ไม่รวมเดือนปัจจุบัน) เก็บเดือนละ 1 จุด
  const byMonth = {};
  (history || [])
    .filter((h) => h && h.date && h.date >= APP_START_DATE && !String(h.date).startsWith(currentYm))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .forEach((h) => { byMonth[String(h.date).slice(0, 7)] = h; });

  // จุดล่าสุด = ค่าสดของเดือนนี้
  const live = buildHistoryPoint(`${currentYm}-01`, holdings, fxRate, totalCapital, cashAdjTotal);
  const all = [...Object.keys(byMonth).sort().map((ym) => byMonth[ym]), live].slice(-12);

  return all.map((h) => {
    const [yyyy, mm] = String(h.date).split('-');
    return {
      ...h,                                   // เก็บฟิลด์ capital, investedCost ฯลฯ ไว้
      rawDate: h.date,
      date: `${months[parseInt(mm, 10) - 1] || ''}${(yyyy || '').slice(-2)}`,
    };
  });
}, [history, holdings, fxRate, totalCapital, cashAdjTotal]);

const historyYearlyIndependent = useMemo(() => {
  const currentYr = String(new Date().getFullYear());
  const startYr = APP_START_DATE.slice(0, 4);
  const past = (yearlyHistory || [])
    .filter((h) => h && h.date)
    .map((h) => ({ ...h, date: String(h.date).slice(0, 4) }))
    .filter((h) => h.date >= startYr && h.date !== currentYr)
    .sort((a, b) => a.date.localeCompare(b.date));

  const live = buildHistoryPoint(currentYr, holdings, fxRate, totalCapital, cashAdjTotal);
  return [...past, live].slice(-10).map((h) => ({ ...h, rawDate: `${h.date}-12-31` }));
}, [yearlyHistory, holdings, fxRate, totalCapital, cashAdjTotal]);
  
   const chartDataTotal = useMemo(() => {
  const src = graphModeTotal === 'year' ? historyYearlyIndependent : historyMonthly;
  return src.map((h) => ({
    date: h.date,
    value: h.value,
    principal: typeof h.capital === 'number' ? h.capital : capitalAtDate(h.rawDate, initialCapital, ledger),
  }));
}, [historyMonthly, historyYearlyIndependent, graphModeTotal, initialCapital, ledger]);

   const chartDataGainCard = useMemo(() => {
  const src = graphModeGain === 'year' ? historyYearlyIndependent : historyMonthly;
  return src.map((h) => ({
    date: h.date,
    gain: typeof h.investedValue === 'number' ? h.investedValue : null,
    cost: typeof h.investedCost === 'number' ? h.investedCost : costAtDate(h.rawDate, tradeLogs),
  }));
}, [historyMonthly, historyYearlyIndependent, graphModeGain, tradeLogs]);

  const dividendYears = useMemo(() => {
    const y = new Date().getFullYear();
    return [y - 4, y - 3, y - 2, y - 1, y].map(String);
  }, []);

  const dividendByYear = useMemo(() => {
    return dividendYears.map((y) => {
      const entries = (combinedLedger || []).filter((e) => e && e.type === 'dividend' && (e?.date || '').slice(0, 4) === y);
      const divSum = entries.reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0);
      const snaps = entries.map((e) => e?.invested).filter((v) => typeof v === 'number' && v > 0);
      const investedSnap = snaps.length ? snaps[snaps.length - 1] : totalInvestedCost;
      return {
        year: y,
        dividend: divSum,
        invested: divSum > 0 ? investedSnap : 0,
        yieldPct: divSum > 0 && investedSnap > 0 ? (divSum / investedSnap) * 100 : 0,
      };
    });
  }, [dividendYears, combinedLedger, totalInvestedCost]);

  const dividendChartData = useMemo(() => {
    return dividendByYear;
  }, [dividendByYear]);

  const totalDividendAmount = useMemo(() => {
    return (combinedLedger || []).filter((e) => e && e.type === 'dividend').reduce((s, e) => s + (parseFloat(e?.amount) || 0), 0);
  }, [combinedLedger]);

  const dividendMaxVal = useMemo(() => {
    const rawMax = Math.max(...dividendChartData.map((d) => Math.max(d?.dividend || 0, d?.invested || 0)), 1000);
    const step = Math.ceil(rawMax / 4 / 500) * 500 || 1000;
    return step * 4;
  }, [dividendChartData]);

  const chartDataTh = useMemo(() => {
  const src = graphModeTh === 'year' ? historyYearlyIndependent : historyMonthly;
  return src.map((h) => ({
    date: h.date,
    gain: typeof h.thValue === 'number' ? h.thValue : null,
    cost: typeof h.thCost === 'number' ? h.thCost : costAtDate(h.rawDate, tradeLogs, isThLog),
  }));
}, [historyMonthly, historyYearlyIndependent, graphModeTh, tradeLogs]);

    const chartDataUs = useMemo(() => {
  const src = graphModeUs === 'year' ? historyYearlyIndependent : historyMonthly;
  return src.map((h) => ({
    date: h.date,
    gain: typeof h.usValue === 'number' ? h.usValue : null,
    cost: typeof h.usCost === 'number' ? h.usCost : costAtDate(h.rawDate, tradeLogs, isUsLog),
  }));
}, [historyMonthly, historyYearlyIndependent, graphModeUs, tradeLogs]);

  const openAdd = () => { 
    setForm({ 
      ...emptyForm, 
      feePct: '0', 
      feeCurrency: 'THB',
      tradeDate: todayStr(),
      note: '',
      tradeFx: ''
    }); 
    setEditingId(null); 
    setFormError(''); 
    setPanel('form'); 
  };

  const openEdit = (item) => {
    if (!item) return;
    const h = (holdings || []).find(x => x && x.id === item.id) || item;
    setForm({ 
      name: h.name || '', 
      ticker: h.ticker || '', 
      type: h.type || 'th_stock', 
      quantity: String(h.quantity || ''), 
      avgCost: String(h.avgCost || ''), 
      currentPrice: String(h.currentPrice || ''), 
      currency: h.currency === 'USD' ? 'USD' : 'THB', 
      industry: h.industry || '', 
      instrumentType: h.instrumentType || 'stock',
      feePct: '0',
      feeCurrency: 'THB',
      tradeDate: todayStr(),
      note: '',
      tradeAction: 'none',
      tradeQty: '',
      tradePrice: String(h.currentPrice || ''),
      tradeFx: ''
    });
    setEditingId(h.id); 
    setFormError(''); 
    setPanel('form');
  };

  const closePanel = () => { setPanel(null); setEditingId(null); setUpdateDraft({}); setLedgerSearchQuery(''); setEditingLog(null); };
  
  const onFormTypeChange = (type) => {
    setForm((f) => ({ 
      ...f, 
      type, 
      currency: editingId ? f.currency : typeInfo(type).defaultCurrency,
      instrumentType: (type === 'th_stock' || type === 'foreign_stock') ? f.instrumentType : 'stock'
    }));
  };

    const getAssetLots = (assetId, currentQty, currentPrice, assetCurrency, assetType, instrumentType) => {
  try {
    const targetHolding = (holdings || []).find(h => h && h.id === assetId);
    if (!targetHolding) return [];

    // 1. ดึงประวัติซื้อและขาย เรียงตามลำดับวันที่จากเก่าไปใหม่
    const assetBuyLogs = (tradeLogs || [])
      .filter(l => l && l.assetId === assetId && l.action === 'buy')
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.id || '').localeCompare(String(b.id || '')));
    
    const assetSellLogs = (tradeLogs || [])
      .filter(l => l && l.assetId === assetId && l.action === 'sell')
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || String(a.id || '').localeCompare(String(b.id || '')));

    const isDr = instrumentType === 'dr';
    const isUsd = assetCurrency === 'USD' && !isDr;

    // 2. แปลงประวัติซื้อให้เป็นรายการ Lot ตั้งต้น
    let lots = assetBuyLogs.map(log => {
      const logQty = parseFloat(log.quantity) || 0;
      const logPrice = parseFloat(log.price) || 0;
      const logFx = (log.currency === 'USD' && log.assetType !== 'th_stock' && log.instrumentType !== 'dr') ? (parseFloat(log.tradeFx) || fxRate) : 1;
      const originalCostThb = log.totalCostThb !== undefined ? log.totalCostThb : (logQty * logPrice * logFx);
      
      return {
        date: log.date || todayStr(),
        qty: logQty,
        originalQty: logQty,
        price: logPrice,
        currency: log.currency,
        tradeFx: log.tradeFx || fxRate,
        instrumentType: log.instrumentType,
        originalCostThb,
        isUsd
      };
    });

    // 3. นำประวัติการขายมาหักลบออกจาก Lot เก่าสุดก่อน (FIFO)
    assetSellLogs.forEach(sellLog => {
      let sellQty = parseFloat(sellLog.quantity) || 0;
      while (sellQty > 0 && lots.length > 0) {
        const firstLot = lots[0];
        if (firstLot.qty <= sellQty) {
          sellQty -= firstLot.qty;
          lots.shift(); // ขายหมด Lot นี้ เอาออกจากรายการ
        } else {
          firstLot.qty -= sellQty; // ขายบางส่วน ลดจำนวนใน Lot ลง
          sellQty = 0;
        }
      }
    });

    // 4. กรณีสำรองถ้าไม่มีประวัติซื้อใน tradeLogs ให้ใช้ข้อมูลภาพรวมปัจจุบันแทน
    if (lots.length === 0 && currentQty > 0) {
      const hQty = parseFloat(targetHolding.quantity) || 0;
      const hCostThb = targetHolding.totalCostThb !== undefined && targetHolding.totalCostThb !== null 
        ? targetHolding.totalCostThb 
        : (hQty * (parseFloat(targetHolding.avgCost) || 0) * (isUsd ? (targetHolding.createdFxRate || fxRate) : 1));
      lots = [{
        date: targetHolding.lastUpdated || todayStr(),
        qty: hQty,
        originalQty: hQty,
        price: targetHolding.avgCost,
        currency: targetHolding.currency,
        tradeFx: targetHolding.createdFxRate || fxRate,
        instrumentType: targetHolding.instrumentType,
        originalCostThb: hCostThb,
        isUsd
      }];
    }

    // 5. คำนวณผลกำไร/ขาดทุน (%) ของแต่ละ Lot ที่เหลืออยู่จริง
    return lots.map(lot => {
      const lotCostThb = lot.originalQty > 0 ? (lot.originalCostThb * (lot.qty / lot.originalQty)) : 0;
      const marketValThb = lot.qty * currentPrice * (lot.isUsd ? getEffectiveRate(assetType, fxRate) : 1);
      const gainPct = lotCostThb > 0 ? ((marketValThb - lotCostThb) / lotCostThb) * 100 : 0;

      return {
        date: lot.date,
        qty: lot.qty,
        price: lot.price,
        currency: lot.currency,
        tradeFx: lot.tradeFx,
        instrumentType: lot.instrumentType,
        days: calcDaysAgo(lot.date),
        gainPct,
        isUsd: lot.isUsd
      };
    });
  } catch (e) {
    return [];
  }
};

  const fetchFxRateValue = async () => {
    const url = backendUrlRef.current;
    if (!url) return null;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ id: '__fx__', ticker: 'USDTHB', market: 'fx' }] }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const fxResult = (data.results || []).find((r) => r && r.id === '__fx__');
      if (fxResult && typeof fxResult.price === 'number') {
        return fxResult.price;
      }
    } catch (e) { /* ignore */ }
    return null;
  };

  const fetchFxRate = async () => {
    if (!backendUrl) { showToast('ยังไม่ได้ตั้งค่า Backend URL'); return; }
    setFetchingFx(true);
    const price = await fetchFxRateValue();
    if (price) {
      setFxDraft(String(price));
      setFxRate(price);
      try { await window.storage.set('fx-usdthb', String(price), false); } catch (e) { /* ignore */ }
      showToast(`ดึงอัตราแลกเปลี่ยนแล้ว: 1 USD ≈ ฿${fmt(price, 2)}`);
    } else {
      showToast('เชื่อมต่อ Backend ไม่สำเร็จ');
    }
    setFetchingFx(false);
  };

  const fetchAutoPrices = async () => {
    if (!backendUrl) { showToast('ยังไม่ได้ตั้งค่า Backend URL'); return; }
    const eligible = (holdings || []).filter((h) => h && typeInfo(h.type).market && (h.ticker || h.type === 'gold'));
    if (eligible.length === 0) { showToast('ไม่มีรายการที่ใส่สัญลักษณ์ไว้'); return; }
    setFetchingPrices(true);
    try {
      const next = { ...updateDraft };
      const failedNames = [];
      let okCount = 0;
      let currentFx = typeof fxRate === 'number' ? fxRate : 1;

      for (let i = 0; i < eligible.length; i += 49) {
        const chunk = eligible.slice(i, i + 49);
        const items = chunk.map((h) => ({ id: h.id, ticker: h.ticker || (h.type === 'gold' ? 'XAU' : ''), market: typeInfo(h.type).market }));
        if (i === 0) items.push({ id: '__fx__', ticker: 'USDTHB', market: 'fx' });
        const res = await fetch(backendUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items }),
        });
        if (!res.ok) throw new Error('bad response');
        const data = await res.json();
        const fxResult = (data.results || []).find((r) => r && r.id === '__fx__');
        if (fxResult && typeof fxResult.price === 'number') {
          setFxRate(fxResult.price);
          setFxDraft(String(fxResult.price));
          window.storage.set('fx-usdthb', String(fxResult.price), false).catch(() => {});
          currentFx = fxResult.price;
        }
        (data.results || []).forEach((r) => {
          if (!r || r.id === '__fx__') return;
          if (typeof r.price === 'number') {
            okCount++;
            const holding = chunk.find((x) => x && x.id === r.id);
            let updatedPrice = r.price;
            if (holding && (holding.type === 'crypto' || holding.type === 'gold') && holding.currency === 'THB') {
              updatedPrice = r.price * currentFx;
            }
            next[r.id] = String(updatedPrice);
          } else {
            const h = chunk.find((x) => x && x.id === r.id);
            failedNames.push(h ? h.name : r.id);
          }
        });
      }
      setUpdateDraft(next);
      setFetchIssues(failedNames);
      showToast(`ดึงราคาสำเร็จ จำนวน ${okCount} ตัว`);
    } catch (e) {
      showToast('เชื่อมต่อ Backend ไม่สำเร็จ');
    } finally {
      setFetchingPrices(false);
    }
  };

  const submitForm = () => {
    const isCash = form.type === 'cash';
    const name = (form.name || '').trim();
    if (!name) { setFormError('กรอกชื่อสินทรัพย์ก่อนนะ'); return; }

    const currency = form.currency === 'USD' ? 'USD' : 'THB';
    const industry = (form.industry || '').trim();
    const ticker = (form.ticker || '').trim();
    
    const instrumentType = getEffectiveInstrumentType(form.type, form.instrumentType);
    const isDirectFee = checkIsDirectFee(form.type, form.instrumentType);
    const excludeFeeFromCost = isFeeExcludedFromAssetCost(form.type, instrumentType);

    const isForeignOrGoldOrEtf = form.type === 'foreign_stock' || form.type === 'gold' || instrumentType === 'etf' || (form.currency === 'USD' && instrumentType !== 'dr');
    const enteredTradeFx = parseFloat(form.tradeFx);
    const customFx = isForeignOrGoldOrEtf && !isNaN(enteredTradeFx) && enteredTradeFx > 0 ? enteredTradeFx : fxRate;

      if (editingId) {
      const target = (holdings || []).find((h) => h && h.id === editingId);
      if (!target) return;

      const qty = parseFloat(form.quantity);
      const avg = isCash ? 1 : parseFloat(form.avgCost);
      let currentPrice = parseFloat(target.currentPrice) || parseFloat(form.currentPrice) || 0;

      let currentQty = parseFloat(target.quantity) || 0;
      let currentAvg = parseFloat(target.avgCost) || 0;
      
      const oldQty = currentQty;
      const oldAvg = currentAvg;
      const isUsdAsset = currency === 'USD' && instrumentType !== 'dr';

      // เช็กว่าจำนวนและทุนเฉลี่ยไม่ได้เปลี่ยน (เทียบด้วยตัวเลข)
      const unchanged = Math.abs(qty - oldQty) < 1e-9 && Math.abs(avg - oldAvg) < 1e-9;

      // ล็อกต้นทุนบาทเดิมไว้ถ้าไม่ได้แก้จำนวน/ทุน
      let currentTotalCostThb = 0;
      if (isCash) {
        currentTotalCostThb = 0;
      } else if (unchanged && target.totalCostThb != null) {
        currentTotalCostThb = Number(target.totalCostThb); // ล็อกค่าเดิมเป๊ะๆ ไม่เอาเรทวันนี้มาคิดทับ
      } else {
        const keepFx = (oldQty * oldAvg > 0 && target.totalCostThb != null)
          ? target.totalCostThb / (oldQty * oldAvg)
          : (target.createdFxRate || fxRate);
        currentTotalCostThb = qty * avg * (isUsdAsset ? keepFx : 1);
      }
      let newLedgerEntries = [...ledger];
      let newLogs = [...tradeLogs];

      if (form.tradeAction === 'buy') {
        const addQty = parseFloat(form.tradeQty);
        const addPrice = parseFloat(form.tradePrice);
        const feeInputVal = parseFloat(form.feePct) || 0;
        if (isNaN(addQty) || addQty <= 0 || isNaN(addPrice) || addPrice < 0) {
          setFormError('กรอกจำนวนและราคาซื้อเพิ่มให้ถูกต้อง');
          return;
        }
        const subtotal = addQty * addPrice;
        const isUsdAsset = currency === 'USD' && instrumentType !== 'dr';

        let feeAmount = 0;
        let feeThb = 0;
        let recordFeeForDisplay = 0;
        if (isDirectFee) {
          if (isUsdAsset) {
            if (form.feeCurrency === 'THB') {
              feeThb = feeInputVal;
              feeAmount = customFx > 0 ? feeInputVal / customFx : 0;
              recordFeeForDisplay = feeInputVal;
            } else {
              feeAmount = form.feeCurrency === 'USD' ? feeInputVal : feeInputVal;
              feeThb = feeAmount * (isUsdAsset ? customFx : 1);
              recordFeeForDisplay = feeInputVal;
            }
          } else {
            feeAmount = form.feeCurrency === 'USD' ? feeInputVal * customFx : feeInputVal;
            feeThb = feeAmount;
            recordFeeForDisplay = feeAmount;
          }
        } else {
          feeAmount = (subtotal * feeInputVal) / 100;
          feeThb = isUsdAsset ? feeAmount * customFx : feeAmount;
          recordFeeForDisplay = feeThb;
        }

        const subtotalThb = isUsdAsset ? subtotal * customFx : subtotal;
        const addTotalCostThb = excludeFeeFromCost ? subtotalThb : (subtotalThb + feeThb);
        const addAvgCostImpact = excludeFeeFromCost ? subtotal : (subtotal + feeAmount);

        const newQty = currentQty + addQty;
        const totalCostBefore = currentQty * currentAvg;
        const newAvg = newQty > 0 ? (totalCostBefore + addAvgCostImpact) / newQty : 0;
        
        currentAvg = newAvg;
        currentQty = newQty;
        currentTotalCostThb = currentTotalCostThb + addTotalCostThb;
        if (!form.tradeDate || form.tradeDate >= todayStr()) {
          currentPrice = addPrice;
        }

        const feeEntryId = Date.now().toString() + '_fee';
        if (excludeFeeFromCost && feeThb > 0) {
          newLedgerEntries.push({
            id: feeEntryId,
            type: 'fee',
            amount: feeThb,
            date: form.tradeDate || todayStr(),
            note: `ค่าธรรมเนียมซื้อ ${name}`
          });
        }

        newLogs.unshift({
          id: Date.now().toString(),
          assetId: target.id,
          assetName: name,
          assetType: form.type,
          instrumentType: instrumentType,
          ticker: ticker || target.ticker || '',
          industry: industry || target.industry || '',
          action: 'buy',
          quantity: addQty,
          price: addPrice,
          fee: recordFeeForDisplay,
          feeThbRecord: feeThb,
          ledgerFeeId: excludeFeeFromCost && feeThb > 0 ? feeEntryId : null,
          currency: currency,
          tradeFx: customFx,
          date: form.tradeDate || todayStr(),
          note: (form.note || '').trim(),
          totalCostThb: addTotalCostThb
        });
      } else if (form.tradeAction === 'sell') {
        const sellQty = parseFloat(form.tradeQty);
        const sellPrice = parseFloat(form.tradePrice);
        const feeInputVal = parseFloat(form.feePct) || 0;
        if (isNaN(sellQty) || sellQty <= 0 || sellQty > currentQty + 1e-8 || isNaN(sellPrice) || sellPrice < 0) {
          setFormError('จำนวนหรือราคาขายไม่ถูกต้อง (ห้ามขายเกินจำนวนที่มี)');
          return;
        }

        const isUsdAsset = currency === 'USD' && instrumentType !== 'dr';
        const saleThb = sellQty * sellPrice * (isUsdAsset ? customFx : 1);
        
        const costThbSold = currentTotalCostThb * (sellQty / currentQty);

        let feeThb = 0;
        let feeAmount = 0;
        if (form.type === 'th_stock' && instrumentType === 'stock') {
          feeThb = (saleThb * feeInputVal) / 100;
          feeAmount = feeThb;
        } else if (isDirectFee) {
          feeAmount = feeInputVal;
          feeThb = form.feeCurrency === 'USD' ? (feeInputVal * customFx) : feeInputVal;
        } else {
          feeThb = (saleThb * feeInputVal) / 100;
          feeAmount = feeThb;
        }

        let netPnlThb = 0;
        const sellFeeEntryId = Date.now().toString() + '_sell_fee';
        if (excludeFeeFromCost) {
          netPnlThb = saleThb - costThbSold;
          if (feeThb > 0) {
            newLedgerEntries.push({
              id: sellFeeEntryId,
              type: 'fee',
              amount: feeThb,
              date: form.tradeDate || todayStr(),
              note: `ค่าธรรมเนียมขาย ${name}`
            });
          }
        } else {
          netPnlThb = saleThb - costThbSold - feeThb;
        }

        const pnlAssetCurrency = isUsdAsset && customFx > 0 ? netPnlThb / customFx : netPnlThb;

        currentQty = currentQty - sellQty;
        if (currentQty <= 1e-8) currentQty = 0;

        currentTotalCostThb = currentTotalCostThb - costThbSold;
        if (currentQty === 0) currentTotalCostThb = 0;
        if (!form.tradeDate || form.tradeDate >= todayStr()) {
          currentPrice = sellPrice;
        }

        newLogs.unshift({
          id: Date.now().toString(),
          assetId: target.id,
          assetName: name,
          assetType: form.type,
          instrumentType: instrumentType,
          ticker: ticker || target.ticker || '',
          industry: industry || target.industry || '',
          action: 'sell',
          quantity: sellQty,
          price: sellPrice,
          fee: feeAmount,
          isFeeThb: form.type === 'th_stock' || !isDirectFee || form.feeCurrency !== 'USD',
          feeThbRecord: feeThb,
          ledgerFeeId: excludeFeeFromCost && feeThb > 0 ? sellFeeEntryId : null,
          pnl: pnlAssetCurrency,
          pnlThb: netPnlThb,
          currency: currency,
          tradeFx: customFx,
          date: form.tradeDate || todayStr(),
          note: form.note.trim(),
          totalCostThb: costThbSold
        });
      } else {
        const price = isCash ? 1 : parseFloat(form.currentPrice);
        if (isNaN(qty) || qty <= 0) { setFormError('จำนวนต้องเป็นตัวเลขมากกว่า 0'); return; }
        if (!isCash && (isNaN(avg) || avg < 0)) { setFormError('ราคาต้นทุน (ทุนเฉลี่ย) ไม่ถูกต้อง'); return; }
        if (!isCash && (isNaN(price) || price < 0)) { setFormError('ราคาปัจจุบันไม่ถูกต้อง'); return; }
        
        currentQty = qty;
        currentAvg = avg;
        currentPrice = price;

      }

      saveLedger(newLedgerEntries);
      saveTradeLogs(newLogs);

      let next;
      if (form.tradeAction === 'sell' && currentQty <= 1e-8) {
        next = (holdings || []).filter((h) => h && h.id !== editingId);
        showToast('ขายหมดและลบสินทรัพย์ออกจากพอร์ตแล้ว');
      } else {
        next = (holdings || []).map((h) => h && h.id === editingId ? { 
          ...h, 
          name, 
          ticker, 
          type: form.type, 
          quantity: currentQty, 
          avgCost: Number(currentAvg), 
          currentPrice: currentPrice, 
          currency, 
          industry, 
          instrumentType,
          totalCostThb: currentTotalCostThb 
        } : h);
        showToast('บันทึกข้อมูลเรียบร้อย');
      }
      saveHoldings(next);
    } else {
      const qty = parseFloat(form.quantity);
      const avg = isCash ? 1 : parseFloat(form.avgCost);
      const price = isCash ? 1 : parseFloat(form.currentPrice);
      const feeInputVal = parseFloat(form.feePct) || 0;
      if (isNaN(qty) || qty <= 0) { setFormError(isCash ? 'จำนวนเงินต้องมากกว่า 0' : 'จำนวนต้องเป็นตัวเลขมากกว่า 0'); return; }
      if (!isCash && (isNaN(avg) || avg < 0)) { setFormError('ราคาต้นทุนไม่ถูกต้อง'); return; }
      if (!isCash && (isNaN(price) || price < 0)) { setFormError('ราคาปัจจุบันไม่ถูกต้อง'); return; }

      const subtotal = qty * avg;
      const isUsdAsset = currency === 'USD' && instrumentType !== 'dr';

      let feeAmount = 0;
      let feeThb = 0;
      let recordFeeForDisplay = 0;

      if (!isCash) {
        if (isDirectFee) {
          if (isUsdAsset) {
            if (form.feeCurrency === 'THB') {
              feeThb = feeInputVal;
              feeAmount = customFx > 0 ? feeInputVal / customFx : 0;
              recordFeeForDisplay = feeInputVal;
            } else {
              feeAmount = form.feeCurrency === 'USD' ? feeInputVal : feeInputVal;
              feeThb = feeAmount * (isUsdAsset ? customFx : 1);
              recordFeeForDisplay = feeInputVal;
            }
          } else {
            feeAmount = form.feeCurrency === 'USD' ? feeInputVal * customFx : feeInputVal;
            feeThb = feeAmount;
            recordFeeForDisplay = feeAmount;
          }
        } else {
          feeAmount = (subtotal * feeInputVal) / 100;
          feeThb = isUsdAsset ? feeAmount * customFx : feeAmount;
          recordFeeForDisplay = feeThb;
        }
      }

      const subtotalThb = isUsdAsset ? subtotal * customFx : subtotal;
      const totalCostThb = isCash ? 0 : (excludeFeeFromCost ? subtotalThb : (subtotalThb + feeThb));
      const calculatedAvg = qty > 0 ? (excludeFeeFromCost ? subtotal : (subtotal + feeAmount)) / qty : avg;

      let newLedger = [...ledger];
      const feeEntryId = Date.now().toString() + '_fee';
      if (!isCash && excludeFeeFromCost && feeThb > 0) {
        newLedger.push({
          id: feeEntryId,
          type: 'fee',
          amount: feeThb,
          date: form.tradeDate || todayStr(),
          note: `ค่าธรรมเนียมซื้อ ${name}`
        });
      }

      const newId = Date.now().toString();
      const nextHoldings = [...(holdings || []), { 
        id: newId, 
        name, 
        ticker, 
        type: form.type, 
        quantity: qty, 
        avgCost: calculatedAvg, 
        currentPrice: price, 
        currency, 
        industry, 
        instrumentType, 
        totalCostThb: totalCostThb,
        createdFxRate: customFx,
        lastUpdated: todayStr() 
      }];

      const newLogs = [{
        id: Date.now().toString(),
        assetId: newId,
        assetName: name,
        assetType: form.type,
        instrumentType: instrumentType,
        ticker: ticker,
        industry: industry,
        action: 'buy',
        quantity: qty,
        price: avg,
        fee: recordFeeForDisplay,
        feeThbRecord: feeThb,
        ledgerFeeId: excludeFeeFromCost && feeThb > 0 ? feeEntryId : null,
        currency: currency,
        tradeFx: customFx,
        date: form.tradeDate || todayStr(),
        note: (form.note || '').trim(),
        totalCostThb: totalCostThb
      }, ...(tradeLogs || [])];

      saveHoldings(nextHoldings);
      saveTradeLogs(newLogs);
      saveLedger(newLedger);
      showToast('เพิ่มสินทรัพย์แล้ว');
    }
    closePanel();
  };

  const deleteHolding = (id) => {
    saveHoldings((holdings || []).filter((h) => h && h.id !== id));
    showToast('ลบรายการแล้ว');
  };

  const deleteLedgerEntry = (id) => {
    saveLedger((ledger || []).filter((e) => e && e.id !== id));
    showToast('ลบรายการแล้ว');
  };

  const executeDeleteTradeLog = (logId) => {
    const targetLog = (tradeLogs || []).find(l => l && l.id === logId);
    if (targetLog && targetLog.ledgerFeeId) {
      saveLedger((ledger || []).filter(e => e && e.id !== targetLog.ledgerFeeId));
    }
    const nextLogs = (tradeLogs || []).filter(l => l && l.id !== logId);
    saveTradeLogs(nextLogs);
    setConfirmDeleteTarget(null);
    showToast('ลบประวัติซื้อขายสำเร็จ');
  };

      const submitEditLog = () => {
    if (!editingLog) return;
    const qty = parseFloat(tradeLogForm.quantity);
    const price = parseFloat(tradeLogForm.price);
    const inputFee = parseFloat(tradeLogForm.fee);
    const inputPnl = parseFloat(tradeLogForm.pnl);

    if (isNaN(qty) || qty <= 0 || isNaN(price) || price < 0) {
      showToast('กรอกจำนวนและราคาให้ถูกต้อง');
      return;
    }

    const isUsdLog = editingLog.currency === 'USD' && editingLog.assetType !== 'th_stock' && editingLog.instrumentType !== 'dr';
    const fx = parseFloat(editingLog.tradeFx) || fxRate;

    // คำนวณค่าธรรมเนียมในหน่วยบาทและหน่วยดอลลาร์
    const feeThb = !isNaN(inputFee) ? inputFee : (editingLog.feeThbRecord || 0);
    const feeVal = isUsdLog && fx > 0 ? feeThb / fx : feeThb;
    const excludeFee = isFeeExcludedFromAssetCost(editingLog.assetType, editingLog.instrumentType);
    const subtotalThb = qty * price * (isUsdLog ? fx : 1);
    const recalculatedTotalCostThb = editingLog.action === 'buy'
      ? subtotalThb + (excludeFee ? 0 : feeThb)
      : editingLog.totalCostThb;

    const patch = {
      quantity: qty,
      price: price,
      fee: feeVal,
      feeThbRecord: feeThb,
      date: tradeLogForm.date,
      note: tradeLogForm.note.trim(),
      ...(recalculatedTotalCostThb !== undefined ? { totalCostThb: recalculatedTotalCostThb } : {})
    };

    if (editingLog.action === 'sell' && !isNaN(inputPnl)) {
      const preFeePnlThb = excludeFee ? (inputPnl + feeThb) : inputPnl;
      patch.pnlThb = preFeePnlThb;
      patch.pnl = isUsdLog && fx > 0 ? preFeePnlThb / fx : preFeePnlThb;
    }

    // อัปเดตประวัติการซื้อขาย
    const nextLogs = (tradeLogs || []).map(l => l && l.id === editingLog.id ? {
      ...l,
      ...patch
    } : l);
    saveTradeLogs(nextLogs);

    // ถ้ามีรายการค่าธรรมเนียมเชื่อมกับ Ledger อยู่ให้อัปเดตยอดเงินตามไปด้วย
    if (editingLog.ledgerFeeId) {
      const nextLedger = (ledger || []).map(e => e && e.id === editingLog.ledgerFeeId ? {
        ...e,
        amount: feeThb,
        date: tradeLogForm.date
      } : e);
      saveLedger(nextLedger);
    }

    setEditingLog(null);
    showToast('แก้ไขประวัติซื้อขายสำเร็จ');
  };

    const requestDelete = (type, id, label) => {
    let extra = {};
    if (type === 'tradelog') {
      const target = (tradeLogs || []).find(l => l && l.id === id);
      if (target) extra.isSell = target.action === 'sell';
    }
    setConfirmDeleteTarget({ type, id, label, ...extra });
  };

  const performDelete = () => {
    if (!confirmDeleteTarget) return;
    if (confirmDeleteTarget.type === 'holding') deleteHolding(confirmDeleteTarget.id);
    else if (confirmDeleteTarget.type === 'ledger') deleteLedgerEntry(confirmDeleteTarget.id);
    else if (confirmDeleteTarget.type === 'tradelog') executeDeleteTradeLog(confirmDeleteTarget.id);
    setConfirmDeleteTarget(null);
  };

  const openUpdatePrices = () => {
    const draft = {};
    (holdings || []).filter((h) => h && h.type !== 'cash').forEach((h) => { draft[h.id] = String(h.currentPrice); });
    setUpdateDraft(draft);
    setPanel('update');
  };

  const runAutoPriceUpdate = async () => {
    const url = backendUrlRef.current;
    if (!url) return;
    const currentHoldings = holdingsRef.current;
    const eligible = (currentHoldings || []).filter((h) => h && typeInfo(h.type).market && (h.ticker || h.type === 'gold'));
    if (eligible.length === 0) return;
    try {
      const priceById = {};
      const failedNames = [];
      let rate = fxRateRef.current;

      for (let i = 0; i < eligible.length; i += 49) {
        const chunk = eligible.slice(i, i + 49);
        const items = chunk.map((h) => ({ id: h.id, ticker: h.ticker || (h.type === 'gold' ? 'XAU' : ''), market: typeInfo(h.type).market }));
        if (i === 0) items.push({ id: '__fx__', ticker: 'USDTHB', market: 'fx' });
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items }),
        });
        if (!res.ok) throw new Error('bad response');
        const data = await res.json();
        const results = data.results || [];
        const fxResult = results.find((r) => r && r.id === '__fx__');
        if (fxResult && typeof fxResult.price === 'number') {
          rate = fxResult.price;
          setFxRate(rate);
          setFxDraft(String(rate));
          try { await window.storage.set('fx-usdthb', String(rate), false); } catch (e) { /* ignore */ }
        }
        results.forEach((r) => {
          if (!r || r.id === '__fx__') return;
          if (typeof r.price === 'number') priceById[r.id] = r.price;
          else {
            const h = chunk.find((x) => x && x.id === r.id);
            failedNames.push(h ? h.name : r.id);
          }
        });
      }

      const latestHoldings = holdingsRef.current;
      const nextHoldings = (latestHoldings || []).map((h) => {
        if (!h || priceById[h.id] === undefined) return h;
        let updatedPrice = priceById[h.id];
        if ((h.type === 'crypto' || h.type === 'gold') && h.currency === 'THB') { updatedPrice = updatedPrice * rate; }
        return { ...h, currentPrice: updatedPrice, lastUpdated: todayStr() };
      });
      await saveHoldings(nextHoldings);

      await saveHistoryIfNeeded(nextHoldings, rate);

      setFetchIssues(failedNames);
      const okCount = Object.keys(priceById).length;
      showToast(`ดึงราคาสำเร็จ จำนวน ${okCount} ตัว`);
    } catch (e) { /* background silent */ }
  };

  const submitUpdatePrices = async () => {
    const next = (holdings || []).map((h) => {
      if (!h) return h;
      const v = parseFloat(updateDraft[h.id]);
      if (isNaN(v) || v < 0) return h;
      return { ...h, currentPrice: v, lastUpdated: todayStr() };
    });
    saveHoldings(next);

    let rate = fxRate;
    if (backendUrl) {
      const fetched = await fetchFxRateValue();
      if (fetched) {
        rate = fetched;
        setFxRate(fetched);
        setFxDraft(String(fetched));
        try { await window.storage.set('fx-usdthb', String(fetched), false); } catch (e) { /* ignore */ }
      }
    }

    await saveHistoryIfNeeded(next, rate);

    showToast(`ดึงราคาสำเร็จ จำนวน ${Object.keys(updateDraft).length} ตัว`);
    closePanel();
  };

  const saveBackendUrl = async () => {
    const url = backendDraft.trim();
    const fx = parseFloat(fxDraft);
    setBackendUrl(url);
    try { await window.storage.set('backend-url', url, false); } catch (e) { /* ignore */ }
    if (!isNaN(fx) && fx > 0) {
      setFxRate(fx);
      try { await window.storage.set('fx-usdthb', String(fx), false); } catch (e) { /* ignore */ }
    }
    showToast('บันทึกการตั้งค่าแล้ว');
    closePanel();
  };

  const saveInitialCapital = async () => {
    const capital = parseFloat(initialCapitalDraft);
    const nextCapital = !isNaN(capital) && capital >= 0 ? capital : 0;
    setInitialCapital(nextCapital);
    try { await window.storage.set('initial-capital', String(nextCapital), false); } catch (e) { /* ignore */ }
    showToast('บันทึกทุนเริ่มต้นแล้ว');
  };

  const exportData = () => {
    const payload = { app: 'portfolio-tracker', version: 2, exportedAt: new Date().toISOString(), holdings, tradeLogs, history, yearlyHistory, fxRate, backendUrl, initialCapital, ledger, excludedTypes };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `portfolio-backup-${todayStr()}.json`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('ส่งออกไฟล์สำรองข้อมูลแล้ว');
  };

  const triggerImport = () => {
    setImportError('');
    if (fileInputRef.current) fileInputRef.current.click();
  };

  const handleImportFile = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.holdings)) throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
        setPendingImport(data);
        setImportError('');
      } catch (err) {
        setImportError('อ่านไฟล์ไม่สำเร็จ');
      }
    };
    reader.readAsText(file);
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    await saveHoldings(Array.isArray(pendingImport.holdings) ? pendingImport.holdings : []);
    await saveTradeLogs(Array.isArray(pendingImport.tradeLogs) ? pendingImport.tradeLogs : []);
    await saveHistory(Array.isArray(pendingImport.history) ? sanitizeAndPruneHistory(pendingImport.history) : []);
    await saveYearlyHistory(Array.isArray(pendingImport.yearlyHistory) ? sanitizeAndPruneYearlyHistory(pendingImport.yearlyHistory) : []);
    
    const fx = typeof pendingImport.fxRate === 'number' && pendingImport.fxRate > 0 ? pendingImport.fxRate : 36.5;
    setFxRate(fx);
    setFxDraft(String(fx));
    try { await window.storage.set('fx-usdthb', String(fx), false); } catch (e) { /* ignore */ }

    const url = typeof pendingImport.backendUrl === 'string' ? pendingImport.backendUrl : '';
    setBackendUrl(url);
    setBackendDraft(url);
    try { await window.storage.set('backend-url', url, false); } catch (e) { /* ignore */ }

    const capital = typeof pendingImport.initialCapital === 'number' && pendingImport.initialCapital >= 0 ? pendingImport.initialCapital : 0;
    setInitialCapital(capital);
    setInitialCapitalDraft(capital > 0 ? String(capital) : '');
    try { await window.storage.set('initial-capital', String(capital), false); } catch (e) { /* ignore */ }

    await saveLedger(Array.isArray(pendingImport.ledger) ? pendingImport.ledger : []);
    const importedExcluded = pendingImport.excludedTypes && typeof pendingImport.excludedTypes === 'object' ? pendingImport.excludedTypes : {};
    setExcludedTypes(importedExcluded);
    try { await window.storage.set('excluded-types', JSON.stringify(importedExcluded), false); } catch (e) { /* ignore */ }
    setPendingImport(null);
    showToast('นำเข้าข้อมูลสำเร็จ');
  };

  const clearAll = async () => {
    await saveHoldings([]); 
    await saveTradeLogs([]); 
    await saveHistory([]); 
    await saveYearlyHistory([]);
    await saveLedger([]);
    setExcludedTypes({});
    try { await window.storage.set('excluded-types', '{}', false); } catch (e) { /* ignore */ }
    setInitialCapital(0);
    setInitialCapitalDraft('');
    try { await window.storage.set('initial-capital', '0', false); } catch (e) { /* ignore */ }
    try { localStorage.removeItem('portfolio-snapshot'); localStorage.removeItem('pf_last_saved_year'); } catch (e) { /* ignore */ }
    setConfirmClear(false);
    showToast('ล้างข้อมูลทั้งหมดแล้ว');
  };

  const filteredTradeLogs = useMemo(() => {
    let list = Array.isArray(tradeLogs) ? [...tradeLogs] : [];
    if (tradeFilterType !== 'all') {
      list = list.filter((log) => {
        if (!log) return false;
        let t = log.assetType || 'th_stock';
        if (t === 'th_stock' && log.instrumentType === 'dr') {
          t = 'foreign_stock';
        }
        return t === tradeFilterType;
      });
    }
    if (tradeStartDate) {
      list = list.filter((log) => log && (log.date || '') >= tradeStartDate);
    }
    if (tradeEndDate) {
      list = list.filter((log) => log && (log.date || '') <= tradeEndDate);
    }
    const q = tradeSearchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((log) => {
        if (!log) return false;
        return (log.assetName || '').toLowerCase().includes(q) || (log.note || '').toLowerCase().includes(q);
      });
    }
    return list;
  }, [tradeLogs, tradeFilterType, tradeStartDate, tradeEndDate, tradeSearchQuery]);

  const totalFilteredFee = useMemo(() => {
    return (filteredTradeLogs || []).reduce((sum, log) => {
      if (!log) return sum;
      const logFx = (log.currency === 'USD' && log.assetType !== 'th_stock' && log.instrumentType !== 'dr') ? (parseFloat(log.tradeFx) || fxRate) : 1;
      const feeThb = log.feeThbRecord !== undefined && log.feeThbRecord !== null 
        ? log.feeThbRecord 
        : (log.isFeeThb ? (parseFloat(log.fee) || 0) : ((log.currency === 'USD' && log.assetType !== 'th_stock' && log.instrumentType !== 'dr') ? (parseFloat(log.fee) || 0) * logFx : (parseFloat(log.fee) || 0)));
      return sum + feeThb;
    }, 0);
  }, [filteredTradeLogs, fxRate]);

  const searchFilteredAssetPnL = useMemo(() => {
    const q = tradeSearchQuery.trim().toLowerCase();
    if (!q) return null;
    const matchingLogs = (tradeLogs || []).filter((log) => log && log.action === 'sell' && (log.assetName || '').toLowerCase().includes(q));
    if (matchingLogs.length === 0) return null;
    let totalPnlThb = 0;
    matchingLogs.forEach(l => {
      if (!l) return;
      let pnlVal = getSellPnlNetThb(l, fxRate);
      totalPnlThb += pnlVal;
    });
    const assetName = matchingLogs[0]?.assetName || '';
    return { name: assetName, pnl: totalPnlThb, count: matchingLogs.length };
  }, [tradeLogs, fxRate, tradeSearchQuery]);

  const isDirectFeeType = checkIsDirectFee(form.type, form.instrumentType);
  const showTradeFxField = form.type === 'foreign_stock' || form.type === 'gold' || form.instrumentType === 'etf';
  // วาง useEffect นี้ลงในไฟล์ PortfolioApp.jsx เดิมของคุณ (เพื่อสร้างและอัปเดต Snapshot อัตโนมัติทุกครั้งที่ข้อมูลเปลี่ยน)
  useEffect(() => {
    if (loading || loadError) return;
    const timer = setTimeout(() => {
      const fullTotalAssetValue = totalInvestedValue + computedCash;
      const snapshot = {
        snapshotAt: new Date().toISOString(),
        fxRate,
        initialCapital,
        totalCapital,
        totalAssetValue: fullTotalAssetValue,
        displayTotalValue: displayTotalValue,                
        excludedTypes: excludedTypes,                        
        netVsCapital: fullTotalAssetValue - totalCapital,
        totalInvestedValue,
        totalInvestedCost,
        unrealizedGain: totalGain,
        unrealizedGainPct: totalGainPct,
        cash: computedCash,
        cashRatioPct: cashRatio,
        cashPctOfTotal: cashPctOfTotal,
        realizedPerformance: performanceTotal,
        dividendTotal: totalDividendAmount,
        rebalanceTotal,
        heroProfitAmount,
        heroProfitPct,
        monthlySummaries,
        byType: (byType || []).map(t => ({
          key: t.key,
          label: t.label,
          value: t.value,
          pctOfTotal: fullTotalAssetValue > 0 ? (t.value / fullTotalAssetValue) * 100 : 0
        })),
        holdings: (enriched || []).map(h => ({
          name: h.name,
          ticker: h.ticker,
          type: h.type,
          instrumentType: h.instrumentType,
          industry: h.industry,
          currency: h.currency,
          qty: h.qty,
          avg: h.avg,
          price: h.price,
          marketValue: h.marketValue,
          costValue: h.costValue,
          gain: h.gain,
          gainPct: h.gainPct,
          pctOfTotal: fullTotalAssetValue > 0 ? (h.marketValue / fullTotalAssetValue) * 100 : 0
        })),
        realizedPnLByType,
        tradeLogs: (tradeLogs || []).filter(l => {
          if (!l || !l.date) return false;
          const logDate = new Date(l.date);
          const twelveMonthsAgo = new Date();
          twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);
          return logDate >= twelveMonthsAgo;
        }),
        cashLedger: ledger,
        history,
        yearlyHistory,
        lastPriceUpdate: lastUpdated
      };

      const jsonStr = JSON.stringify(snapshot);
      localStorage.setItem('portfolio-snapshot', jsonStr);
      if (window.storage && typeof window.storage.set === 'function') {
        window.storage.set('portfolio-snapshot', jsonStr, false).catch(() => {});
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [loading, holdings, ledger, tradeLogs, history, yearlyHistory, fxRate, initialCapital, computedCash, totalInvestedValue, 
      totalInvestedCost, totalGain, totalGainPct, cashRatio, performanceTotal, totalDividendAmount, rebalanceTotal, 
      heroProfitAmount, heroProfitPct, byType, enriched, realizedPnLByType, lastUpdated,displayTotalValue, excludedTypes, 
      cashPctOfTotal, monthlySummaries, totalCapital]);
  return (
    <div className="pf-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600;700&display=swap');

        .pf-root {
          --bg: #030712;
          --surface: rgba(17, 24, 39, 0.75);
          --surface-alt: rgba(31, 41, 55, 0.85);
          --divider: rgba(56, 189, 248, 0.15);
          --text: #EDF1F5; --muted: #94a3b8; --gold: #fbbf24;
          --pos: #34d399; --neg: #fca5a5; --neon-blue: #38bdf8;

          background-color: #02040a;
          background-image:
            radial-gradient(circle at 20% 30%, rgba(56, 189, 248, 0.08) 0%, transparent 40%),
            radial-gradient(circle at 80% 70%, rgba(147, 51, 234, 0.07) 0%, transparent 40%),
            radial-gradient(white 1.2px, transparent 0),
            radial-gradient(white 1.8px, transparent 0);
          background-size: 100% 100%, 100% 100%, 60px 60px, 140px 140px;
          background-position: 0 0, 0 0, 30px 30px, 70px 70px;
          background-attachment: fixed;

          color: var(--text); min-height: 100vh;
          font-family: 'Inter', sans-serif; padding: 16px 16px 110px;
          -webkit-font-smoothing: antialiased;
        }
        .pf-root * { box-sizing: border-box; }
        .pf-mono { font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; }
        .pf-display { font-family: 'Fraunces', serif; }
        .pf-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
        .pf-icon-btn { background: var(--surface); border: 1px solid var(--divider); color: var(--text); border-radius: 10px; width: 38px; height: 38px; display: flex; align-items: center; justify-content: center; cursor: pointer; position: relative; z-index: 10; }
        .pf-icon-btn:hover { background: var(--surface-alt); }
        .pf-hero { background: var(--surface); backdrop-filter: blur(12px); border: 1px solid var(--divider); border-radius: 16px; padding: 22px 20px; margin-bottom: 16px; box-shadow: 0 8px 32px rgba(0,0,0,0.5); position: relative; z-index: 1; }
        .pf-hero-label { color: var(--muted); font-size: 12px; letter-spacing: 0.4px; margin-bottom: 6px; }
        .pf-hero-value { font-size: 38px; font-weight: 800; line-height: 1.1; letter-spacing: -0.3px; }
        .pf-hero-sub { display: flex; align-items: center; gap: 6px; margin-top: 8px; font-size: 13px; flex-wrap: wrap; }
        .pf-chip-pos { color: var(--pos); } .pf-chip-neg { color: var(--neg); }
        .pf-spark { height: 160px; margin-top: 14px; }
        .pf-updated { color: var(--muted); font-size: 12px; }
        .pf-capital-row { display: flex; align-items: center; justify-content: space-between; font-size: 13px; padding: 5px 0; border-bottom: 1px solid rgba(255,255,255,0.04); }
        .pf-capital-row:last-child { border-bottom: none; }
        .pf-cash-manage-btn { display: inline-flex; align-items: center; gap: 8px; background: var(--surface-alt); border: 1px solid var(--divider); color: var(--text); border-radius: 20px; padding: 6px 14px 6px 6px; font-size: 12.5px; font-weight: 600; cursor: pointer; margin-top: 16px; position: relative; z-index: 50; }
        .pf-cash-manage-icon { display: flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 50%; background: var(--gold); color: #1A1400; flex-shrink: 0; }
        .pf-year-picker { display: flex; gap: 8px; margin-bottom: 12px; overflow-x: auto; }
        .pf-year-pill, .pf-year-pill-active { flex-shrink: 0; border-radius: 20px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer; border: 1px solid var(--divider); background: var(--surface-alt); color: var(--muted); }
        .pf-year-pill-active { background: var(--gold); color: #1A1400; border-color: var(--gold); }
        .pf-year-card { background: var(--surface); border: 1px solid var(--divider); border-radius: 16px; padding: 18px 16px; margin-bottom: 10px; }
        .pf-year-net { text-align: center; margin-bottom: 16px; }
        .pf-year-net-label { color: var(--muted); font-size: 12px; letter-spacing: 0.4px; margin-bottom: 4px; }
        .pf-year-net-value { font-size: 32px; font-weight: 800; letter-spacing: -0.3px; }
        .pf-year-flow-bar { display: flex; width: 100%; height: 10px; border-radius: 6px; overflow: hidden; background: var(--surface-alt); }
        .pf-year-flow-in { height: 100%; background: var(--gold); }
        .pf-year-flow-out { height: 100%; background: #5B6779; }
        .pf-year-flow-legend { display: flex; justify-content: space-between; gap: 10px; margin-top: 8px; font-size: 11.5px; color: var(--muted); }
        .pf-year-rows { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--divider); display: flex; flex-direction: column; gap: 10px; }
        .pf-year-row { display: flex; align-items: center; justify-content: space-between; font-size: 13px; }

        .pf-cash-actions-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 16px; position: relative; z-index: 50; }
        .pf-cash-action-btn-styled { background: var(--surface-alt); border: 1px solid var(--divider); color: var(--text); border-radius: 12px; padding: 12px 10px; font-size: 13px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; transition: all 0.2s ease; position: relative; z-index: 50; }
        .pf-cash-action-btn-styled:hover { background: rgba(56, 189, 248, 0.15); border-color: var(--neon-blue); }

        .pf-section-label { color: var(--muted); font-size: 12px; letter-spacing: 0.6px; text-transform: uppercase; margin: 20px 2px 10px; }
        .pf-donut-row { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; margin-bottom: 4px; }
        .pf-pie3d-svg { overflow: visible; filter: drop-shadow(0 10px 14px rgba(0,0,0,0.45)); flex-shrink: 0; background: transparent; }
        .pf-pie3d-label { font-family: 'Inter', sans-serif; font-weight: 800; font-size: 15px; fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,0.4); stroke-width: 3px; stroke-linejoin: round; }
        .pf-pie-empty { border-radius: 50%; border: 1px dashed var(--divider); flex-shrink: 0; }
        .pf-legend-col { flex-direction: column; gap: 8px; flex: 1; min-width: 170px; }
        .pf-type-section { background: var(--surface); backdrop-filter: blur(12px); border: 1px solid var(--divider); border-radius: 16px; padding: 18px 16px; margin-bottom: 20px; box-shadow: 0 8px 32px rgba(0,0,0,0.5); position: relative; z-index: 2; }
        .pf-type-section-head { display: flex; align-items: center; gap: 18px; }
        .pf-pie-tap { display: flex; flex-direction: column; align-items: center; gap: 4px; cursor: pointer; }
        .pf-pie-tap-hint { font-size: 10px; color: var(--muted); text-align: center; }
        .pf-type-section-info { flex: 1; min-width: 0; }
        .pf-type-section-title { display: flex; align-items: center; gap: 7px; font-family: 'Fraunces', serif; font-weight: 600; font-size: 15.5px; margin-bottom: 5px; }
        .pf-type-section-value { font-size: 25px; font-weight: 800; letter-spacing: -0.2px; }
        .pf-type-section-gain { font-size: 12.5px; margin-top: 3px; }
        .pf-type-section-cost { color: var(--muted); font-size: 12px; margin-top: 3px; }
        .pf-sort-row { display: flex; align-items: center; justify-content: flex-end; margin-top: 12px; }
        .pf-sort-btn { background: var(--surface-alt); border: 1px solid var(--divider); border-radius: 8px; padding: 4px 10px; font-size: 12px; color: var(--gold); cursor: pointer; display: flex; align-items: center; gap: 6px; font-family: 'Inter', sans-serif; font-weight: 500; }
        .pf-sort-btn:hover { background: rgba(56, 189, 248, 0.1); }
        .pf-type-section-holdings { border-top: 1px solid var(--divider); margin-top: 16px; padding-top: 6px; }
        .pf-subrow { padding: 14px 0; border-bottom: 1px solid var(--divider); cursor: pointer; position: relative; z-index: 10; }
        .pf-subrow:last-child { border-bottom: none; padding-bottom: 0; }
        .pf-legend { display: flex; flex-wrap: wrap; gap: 10px 16px; margin-top: 12px; }
        .pf-legend-item { display: flex; align-items: center; gap: 7px; font-size: 12.5px; }
        .pf-legend-toggle { background: transparent; border: none; padding: 2px 0; cursor: pointer; text-align: left; font-family: inherit; }
        .pf-legend-name-included { color: var(--gold); font-weight: 600; }
        .pf-legend-name-excluded { color: var(--muted); text-decoration: line-through; }
        .pf-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; display: inline-block; }
        .pf-legend-val { color: var(--muted); }
        .pf-empty { text-align: center; padding: 50px 20px; color: var(--muted); border: 1px dashed var(--divider); border-radius: 16px; }
        .pf-empty-cta { margin-top: 14px; }
        .pf-row-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
        .pf-row-name { display: flex; align-items: center; gap: 8px; min-width: 0; }
        .pf-row-name-text { font-family: 'Fraunces', serif; font-weight: 600; font-size: 15.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .pf-row-actions { display: flex; gap: 6px; flex-shrink: 0; }
        .pf-row-actions button { background: transparent; border: none; color: var(--muted); cursor: pointer; padding: 4px; border-radius: 6px; position: relative; z-index: 15; }
        .pf-row-actions button:hover { color: var(--text); }
        .pf-row-meta { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 8px; font-size: 12.5px; color: var(--muted); }
        .pf-row-meta b { color: var(--text); font-weight: 500; }
        .pf-ledger-amount { font-weight: 700; }
        .pf-fab { position: fixed; right: 20px; bottom: 100px; display: flex; gap: 10px; z-index: 900; }
        .pf-btn { border-radius: 12px; padding: 11px 16px; font-size: 14px; font-weight: 600; cursor: pointer; border: 1px solid var(--divider); display: flex; align-items: center; gap: 6px; position: relative; z-index: 50; }
        .pf-btn-primary { background: var(--gold); color: #1A1400; border: none; }
        .pf-btn-ghost { background: var(--surface); color: var(--text); }
        .pf-overlay { position: fixed; inset: 0; background: rgba(3,7,18,0.7); backdrop-filter: blur(5px); display: flex; justify-content: flex-end; z-index: 1200; }
        .pf-modal-overlay { position: fixed; inset: 0; background: rgba(3,7,18,0.75); backdrop-filter: blur(5px); display: flex; align-items: center; justify-content: center; z-index: 1300; padding: 20px; }
        .pf-confirm-modal { background: var(--surface); border: 1px solid var(--divider); border-radius: 16px; padding: 20px; width: 100%; max-width: 340px; box-shadow: 0 10px 40px rgba(0,0,0,0.6); }
        .pf-panel { background: #070d1a; border-left: 1px solid var(--divider); width: 100%; max-width: 400px; height: 100%; overflow-y: auto; padding: 20px; animation: pf-slide 0.18s ease-out; box-shadow: -10px 0 40px rgba(0,0,0,0.8); z-index: 1250; position: relative; }
        @keyframes pf-slide { from { transform: translateX(24px); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        .pf-panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
        .pf-panel-title { font-family: 'Fraunces', serif; font-size: 19px; font-weight: 600; }
        .pf-field { margin-bottom: 14px; }
        .pf-label { font-size: 12.5px; color: var(--muted); display: block; margin-bottom: 6px; }
        .pf-input, .pf-select { width: 100%; background: var(--surface); border: 1px solid var(--divider); color: var(--text); border-radius: 10px; padding: 10px 12px; font-size: 14.5px; font-family: 'Inter', sans-serif; position: relative; z-index: 50; }
        .pf-row2 { display: flex; gap: 10px; }
        .pf-row2 > div { flex: 1; }
        .pf-currency-toggle { display: flex; gap: 8px; }
        .pf-currency-toggle button { flex: 1; background: var(--surface); border: 1px solid var(--divider); color: var(--muted); border-radius: 10px; padding: 9px 8px; font-size: 13.5px; cursor: pointer; position: relative; z-index: 50; }
        .pf-currency-toggle button.pf-currency-active { background: var(--gold); color: #1A1400; border-color: var(--gold); font-weight: 600; }
        .pf-error { color: var(--neg); font-size: 12.5px; margin-bottom: 10px; }
        .pf-panel-actions { display: flex; gap: 10px; margin-top: 18px; }
        .pf-panel-actions .pf-btn { flex: 1; justify-content: center; }
        .pf-update-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--divider); }
        .pf-update-name { font-size: 14px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .pf-update-input { width: 110px; position: relative; z-index: 50; }
        .pf-toast { position: fixed; left: 50%; bottom: 100px; transform: translateX(-50%); background: var(--surface); border: 1px solid var(--divider); color: var(--text); padding: 10px 18px; border-radius: 30px; font-size: 13.5px; z-index: 1400; box-shadow: 0 5px 20px rgba(0,0,0,0.5); }
        .pf-confirm { background: var(--surface); border: 1px solid var(--divider); border-radius: 14px; padding: 16px; margin-bottom: 16px; }
        .pf-issue-banner { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; background: rgba(252,165,165,0.12); border: 1px solid var(--neg); color: var(--text); border-radius: 12px; padding: 12px 14px; margin-bottom: 16px; font-size: 12.5px; line-height: 1.5; }
        .pf-loading { display: flex; align-items: center; justify-content: center; height: 60vh; color: var(--muted); }

        /* Bottom Navigation Bar */
        .pf-nav-container { position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%); width: 92%; max-width: 420px; z-index: 1000; pointer-events: none; }
        .pf-bottom-nav {
          position: relative;
          background: linear-gradient(180deg, rgba(8, 20, 42, 0.92) 0%, rgba(3, 9, 22, 0.98) 100%);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(56, 189, 248, 0.35);
          border-radius: 40px;
          display: flex; justify-content: space-around; align-items: center;
          padding: 1px 16px 2px;
          box-shadow: 0 10px 40px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(56, 189, 248, 0.3);
          pointer-events: auto;
        }
        .pf-nav-item {
          background: none; border: none; cursor: pointer;
          display: flex; align-items: center; justify-content: center;
          color: #64748b; width: 40px; height: 40px; border-radius: 50%;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .pf-nav-item:hover { color: #38bdf8; }
        .pf-nav-item.active {
          background: radial-gradient(circle at 30% 30%, #38bdf8 0%, #0284c7 70%, #0369a1 100%);
          border: 2px solid rgba(255, 255, 255, 0.9);
          color: #ffffff; width: 58px; height: 58px;
          transform: translateY(-22px);
          box-shadow: 0 0 35px rgba(56, 189, 248, 0.95), inset 0 3px 6px rgba(255, 255, 255, 0.8), inset 0 -4px 6px rgba(0, 0, 0, 0.6);
        }

        .pf-foreign-glow { filter: drop-shadow(0 0 8px rgba(56, 189, 248, 0.6)); }

        .moon-float {
          position: fixed; top: 16px; right: 20px;
          width: 110px; height: 110px;
          display: flex; align-items: center; justify-content: center;
          cursor: grab; z-index: 40;
          animation: moonFloat 2.5s ease-in-out infinite;
          user-select: none; touch-action: none;
          pointer-events: auto;
        }
        .moon-float:active { cursor: grabbing; }
        @keyframes moonFloat {
          0% { transform: translateY(0px); }
          50% { transform: translateY(-6px); }
          100% { transform: translateY(0px); }
        }

        @media (min-width: 640px) {
          .pf-root { padding: 32px 28px 110px; max-width: 720px; margin: 0 auto; }
        }
      `}</style>

      <div className="pf-header">
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <img
            src={new URL('../Logo.jpg', import.meta.url).href}
            alt="Moon Shot Logo"
            style={{ height: '80px', width: 'auto', objectFit: 'contain', display: 'block' }}
          />
        </div>
      </div>

      <div className="moon-float" onPointerDown={(e) => {
        const el = e.currentTarget; el.setPointerCapture(e.pointerId);
        const startX = e.clientX, startY = e.clientY, rect = el.getBoundingClientRect();
        const onPointerMove = (m) => {
          el.style.right = 'auto'; el.style.bottom = 'auto';
          el.style.left = `${rect.left + (m.clientX - startX)}px`;
          el.style.top = `${rect.top + (m.clientY - startY)}px`;
        };
        const onPointerUp = (u) => { el.releasePointerCapture(u.pointerId); window.removeEventListener('pointermove', onPointerMove); window.removeEventListener('pointerup', onPointerUp); };
        window.addEventListener('pointermove', onPointerMove); window.addEventListener('pointerup', onPointerUp);
      }}>
        <img src={new URL('../moon.png', import.meta.url).href} alt="Moon Assistant" style={{ width: '100%', height: '100%', objectFit: 'contain', filter: 'drop-shadow(0 5px 15px rgba(56,189,248,0.4))' }} />
      </div>

      <input ref={fileInputRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={handleImportFile} />

      {loading ? (
        <div className="pf-loading">กำลังโหลดข้อมูล...</div>
      ) : loadError ? (
        <div className="pf-empty">โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชอีกครั้ง</div>
      ) : (
        <>
          {importError && (
            <div className="pf-confirm">
              <div style={{ marginBottom: 10, fontSize: 14, color: 'var(--neg)' }}>{importError}</div>
              <button className="pf-btn pf-btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setImportError('')}>ปิด</button>
            </div>
          )}

          {pendingImport && (
            <div className="pf-confirm">
              <div style={{ marginBottom: 6, fontSize: 14 }}>
                พบไฟล์สำรองข้อมูล{pendingImport.exportedAt ? ` (ส่งออกเมื่อ ${thaiDateAD(pendingImport.exportedAt.slice(0, 10))})` : ''} — มีสินทรัพย์ {Array.isArray(pendingImport.holdings) ? pendingImport.holdings.length : 0} รายการ
              </div>
              <div style={{ marginBottom: 10, fontSize: 12.5, color: 'var(--muted)' }}>การนำเข้าจะแทนที่ข้อมูลปัจจุบันทั้งหมดในเครื่องนี้</div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="pf-btn pf-btn-ghost" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setPendingImport(null)}>ยกเลิก</button>
                <button className="pf-btn pf-btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={confirmImport}>ยืนยันนำเข้า</button>
              </div>
            </div>
          )}

          {confirmClear && (
            <div className="pf-confirm">
              <div style={{ marginBottom: 10, fontSize: 14 }}>ล้างข้อมูลสินทรัพย์และประวัติทั้งหมด? ทำแล้วกู้คืนไม่ได้</div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="pf-btn pf-btn-ghost" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setConfirmClear(false)}>ยกเลิก</button>
                <button className="pf-btn" style={{ flex: 1, justifyContent: 'center', background: 'var(--neg)', color: '#fff', border: 'none' }} onClick={clearAll}>ยืนยันล้างข้อมูล</button>
              </div>
            </div>
          )}

          {fetchIssues.length > 0 && (
            <div className="pf-issue-banner">
              <div><b>ดึงราคาไม่สำเร็จ:</b> {fetchIssues.join(', ')}</div>
              <button aria-label="ปิด" onClick={() => setFetchIssues([])} style={{ background: 'transparent', border: 'none', color: 'var(--text)', cursor: 'pointer' }}><X size={15} /></button>
            </div>
          )}

          {/* ================= 1. หุ้นไทย ================= */}
          {activeTab === 1 && (
            <div>
              <div style={{ fontFamily: 'Fraunces, serif', fontWeight: 600, fontSize: '15.5px', color: 'var(--text)', margin: '0 0 14px 2px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <span className="pf-dot" style={{ background: '#C7A344' }} />หุ้นไทย (Thai Stocks)
              </div>
              {holdings.filter((h) => h && h.type === 'th_stock' && h.instrumentType !== 'dr').length === 0 ? (
                <div className="pf-empty">
                  <Inbox size={26} style={{ marginBottom: 8, opacity: 0.6 }} />
                  <div>ยังไม่มีรายการหุ้นไทยในพอร์ต</div>
                  <button className="pf-btn pf-btn-primary pf-empty-cta" onClick={openAdd}><Plus size={16} /> เพิ่มหุ้นไทย</button>
                </div>
              ) : (
                byType.filter((t) => t && t.key === 'th_stock').map((t) => {
                  const sortMode = sortModeByType[t.key] || 0;
                  const typeHoldings = enriched.filter((h) => h && h.type === t.key).sort((a, b) => {
                    const rankA = INSTRUMENT_RANK[a.instrumentType] ?? 0;
                    const rankB = INSTRUMENT_RANK[b.instrumentType] ?? 0;
                    if (rankA !== rankB) return rankA - rankB;
                    if (sortMode === 1) return (b.gainPct || 0) - (a.gainPct || 0);
                    if (sortMode === 2) return (a.name || '').localeCompare(b.name || '', 'th');
                    return (b.marketValue || 0) - (a.marketValue || 0);
                  });

                  const typeCost = typeHoldings.reduce((s, h) => s + (h?.costValue || 0), 0);
                  const typeGain = t.value - typeCost;
                  const typeGainPct = typeCost > 0 ? (typeGain / typeCost) * 100 : 0;
                  const shades = shadeSet(t.color, typeHoldings.length);
                  const colorById = {};
                  typeHoldings.forEach((h, i) => { if (h) colorById[h.id] = shades[i]; });
                  const viewMode = chartModeByType[t.key] === 'industry' ? 'industry' : 'holding';

                  let chartData;
                  let displayItemsList = [];
                  if (viewMode === 'industry') {
                    const groups = {};
                    typeHoldings.forEach((h) => {
                      if (!h) return;
                      const ind = (h.industry && h.industry.trim()) || 'อื่นๆ';
                      groups[ind] = (groups[ind] || 0) + (h.marketValue || 0);
                    });
                    const industryNames = Object.keys(groups).sort((a, b) => groups[b] - groups[a]);
                    const industryColors = shadeSet(t.color, industryNames.length);
                    const industryColorById = {};
                    industryNames.forEach((name, i) => { industryColorById[name] = industryColors[i]; });
                    chartData = industryNames.map((name) => ({ key: name, label: name, color: industryColorById[name], value: groups[name] }));
                    displayItemsList = industryNames.map((name) => ({ key: name, name, value: groups[name], color: industryColorById[name] }));
                  } else {
                    chartData = typeHoldings.map((h) => ({ key: h.id, label: h.name, color: colorById[h.id], value: h.marketValue }));
                    displayItemsList = typeHoldings.map((h) => ({ key: h.id, name: h.name, value: h.marketValue, color: colorById[h.id] }));
                  }

                  const sortLabels = ['เรียง: สัดส่วน', 'เรียง: % กำไร', 'เรียง: ตัวอักษร'];

                  return (
                    <div className="pf-type-section" key={t.key}>
                      <div style={{ marginBottom: '16px', paddingBottom: '14px', borderBottom: '1px solid var(--divider)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                          <span style={{ fontSize: '12px', color: 'var(--muted)' }}>กราฟกำไร/ขาดทุน</span>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <button className={graphModeTh === 'all' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeTh('all')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายเดือน</button>
                            <button className={graphModeTh === 'year' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeTh('year')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายปี</button>
                          </div>
                        </div>
                        <div className="pf-spark" style={{ width: '100%', height: '180px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={chartDataTh} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                            <XAxis dataKey="date" stroke="#94a3b8" fontSize={10} interval={0} />
                            <YAxis stroke="#94a3b8" fontSize={10} domain={getSeriesDomain(chartDataTh, ['gain', 'cost'], [t.value, typeCost])} tickFormatter={(val) => fmt(val, 2)} />
                            <Tooltip contentStyle={{ background: '#111827', border: '1px solid var(--divider)', borderRadius: '8px', color: '#fff', fontSize: '12px' }} formatter={(val, name) => [`฿${fmt(val, 2)}`, name === 'gain' ? 'มูลค่า (ต้นทุน+กำไร)' : 'ต้นทุน']} />
                            <Line type="monotone" dataKey="gain" stroke="#C7A344" strokeWidth={2} dot={chartDataTh.filter((d) => d.gain != null).length < 3 ? { r: 3 } : false} name="gain" isAnimationActive={false} />
                            <Line type="monotone" dataKey="cost" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="3 3" dot={false} name="cost" isAnimationActive={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                      <div className="pf-type-section-head">
                        <div onClick={() => toggleChartMode(t.key)} className="pf-pie-tap" role="button" tabIndex={0}>
                          <ExplodedPie3D data={chartData} rx={62} depth={14} explode={5} />
                          <div className="pf-pie-tap-hint">จำนวน {typeHoldings.length} รายการ</div>
                        </div>
                        <div className="pf-type-section-info">
                          <div className="pf-type-section-title"><span className="pf-dot" style={{ background: t.color }} />{t.label}</div>
                          <div className="pf-type-section-value pf-mono">฿{fmt(t.value, 2)}</div>
                          {typeCost > 0 && <div className="pf-type-section-cost pf-mono">ต้นทุนรวม ฿{fmt(typeCost, 2)}</div>}
                          {typeCost > 0 && (
                            <div className={`pf-type-section-gain pf-mono ${typeGain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                              {typeGain >= 0 ? '+' : ''}{fmt(typeGain, 2)} ({typeGain >= 0 ? '+' : ''}{fmt(typeGainPct, 2)}%)
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ maxHeight: '180px', overflowY: 'auto', marginTop: '14px', paddingRight: '4px' }}>
                        {displayItemsList.map((item) => {
                          const itemPct = t.value > 0 ? ((item?.value || 0) / t.value) * 100 : 0;
                          return (
                            <div key={item.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: '13px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="pf-dot" style={{ background: item.color }} />
                                <span>{item.name}</span>
                              </div>
                              <span className="pf-mono" style={{ color: 'var(--gold)', fontWeight: '600' }}>{fmt(itemPct, 2)}%</span>
                            </div>
                          );
                        })}
                      </div>

                      {typeHoldings.length > 1 && (
                        <div className="pf-sort-row">
                          <button className="pf-sort-btn" onClick={() => cycleSortMode(t.key, 2)}>
                            <ArrowUpDown size={14} /> {sortLabels[sortMode]}
                          </button>
                        </div>
                      )}

                      <div className="pf-type-section-holdings">
                        {typeHoldings.map((h) => {
                          if (!h) return null;
                          const isCrypto = h.type === 'crypto';
                          const isExpanded = expandedLotsId === h.id;
                          const lots = getAssetLots(h.id, h.qty, h.price, h.currency, h.type, h.instrumentType);

                          return (
                            <div key={h.id}>
                              <div className="pf-subrow" style={{ padding: '12px 0' }} onClick={() => setExpandedLotsId(isExpanded ? null : h.id)}>
                                <div className="pf-row-top">
                                  <div className="pf-row-name">
                                    <span className="pf-dot" style={{ background: colorById[h.id] }} />
                                    <span className="pf-row-name-text">
                                      {h.name}
                                      {h.instrumentType === 'dr' && <span style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', padding: '1px 6px', borderRadius: '4px', marginLeft: '6px', color: '#38bdf8' }}>DR</span>}
                                      {h.instrumentType === 'etf' && <span style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', padding: '1px 6px', borderRadius: '4px', marginLeft: '6px', color: '#6E8CB0' }}>ETF</span>}
                                    </span>
                                  </div>
                                  <div className="pf-row-actions" onClick={(e) => e.stopPropagation()}>
                                    <button aria-label="แก้ไข" onClick={() => openEdit(h)} title="แก้ไขสินทรัพย์"><Pencil size={15} /></button>
                                    <button aria-label="ลบ" onClick={() => requestDelete('holding', h.id, h.name)} title="ลบสินทรัพย์"><Trash2 size={15} /></button>
                                  </div>
                                </div>
                                <div className="pf-row-meta pf-mono">
                                  <span>จำนวน <b>{fmt(h.qty, 2, isCrypto)}</b></span>
                                  <span>ทุนเฉลี่ย <b>{h.currency === 'USD' ? '$' : '฿'}{fmt(h.avg, 2, isCrypto)}</b></span>
                                </div>
                                <div className="pf-row-meta pf-mono">
                                  <span>ราคาล่าสุด <b style={{ color: 'var(--gold)' }}>{h.currency === 'USD' ? '$' : '฿'}{fmt(h.price, 2, isCrypto)}</b></span>
                                  <span>ต้นทุนรวม <b>฿{fmt(h.costValue, 2)}</b></span>
                                </div>
                                <div className="pf-row-meta pf-mono">
                                  <span>มูลค่า <b className={h.gain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}>฿{fmt(h.marketValue, 2)}</b></span>
                                  <span className={h.gain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}>
                                    {h.gain >= 0 ? '+' : ''}{fmt(h.gain, 2)} ({h.gain >= 0 ? '+' : ''}{fmt(h.gainPct, 2)}%)
                                  </span>
                                </div>
                              </div>

                              {isExpanded && lots.length > 0 && (
                                <div style={{ background: 'rgba(0,0,0,0.25)', padding: '10px 12px', borderRadius: '10px', margin: '6px 0 12px', border: '1px solid var(--divider)' }}>
                                  <div style={{ fontSize: '11px', color: 'var(--muted)', marginBottom: '8px', fontWeight: '600' }}>ไม้ที่ถืออยู่ ({lots.length})</div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: 'var(--muted)', paddingBottom: '4px', borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: '6px' }} className="pf-mono">
                                    <span style={{ minWidth: '85px' }}>วันที่ซื้อ</span>
                                    <span style={{ textAlign: 'center', flex: 1 }}>จำนวน</span>
                                    <span style={{ textAlign: 'right', flex: 1 }}>ราคา/หน่วย</span>
                                    <span style={{ textAlign: 'right', minWidth: '70px' }}>กำไร/ขาดทุน</span>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {lots.map((lot, idx) => (
                                      <div key={idx} style={{ background: 'var(--surface-alt)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '8px', padding: '6px 8px', fontSize: '11.5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} className="pf-mono">
                                        <span style={{ color: 'var(--gold)', minWidth: '85px' }}>{thaiDateAD(lot?.date)} <span style={{ color: 'var(--muted)', fontSize: '10px' }}>({lot?.days || 0}ว)</span></span>
                                        <span style={{ textAlign: 'center', flex: 1 }}><b>{fmt(lot?.qty, 2, isCrypto)}</b></span>
                                        <span style={{ textAlign: 'right', flex: 1 }}><b>{fmt(lot?.price, 2)}</b></span>
                                        <span className={(lot?.gainPct || 0) >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'} style={{ fontWeight: '600', textAlign: 'right', minWidth: '70px' }}>
                                          {(lot?.gainPct || 0) >= 0 ? '+' : ''}{fmt(lot?.gainPct, 2)}%
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ================= 2. หุ้นนอก & DR & ETF ================= */}
          {activeTab === 2 && (
            <div>
              <div style={{ fontFamily: 'Fraunces, serif', fontWeight: 600, fontSize: '15.5px', color: 'var(--text)', margin: '0 0 14px 2px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <span className="pf-dot" style={{ background: '#38bdf8' }} />หุ้นนอก & DR (Global Stocks & DR & ETF)
              </div>
              {enriched.filter((h) => h && h.type === 'foreign_stock').length === 0 ? (
                <div className="pf-empty">
                  <Inbox size={26} style={{ marginBottom: 8, opacity: 0.6 }} />
                  <div>ยังไม่มีรายการหุ้นนอกในพอร์ต</div>
                  <button className="pf-btn pf-btn-primary pf-empty-cta" onClick={openAdd}><Plus size={16} /> เพิ่มหุ้นนอก</button>
                </div>
              ) : (
                byType.filter((t) => t && t.key === 'foreign_stock').map((t) => {
                  const sortMode = sortModeByType[t.key] || 0;
                  const typeHoldings = enriched.filter((h) => h && h.type === t.key).sort((a, b) => {
                    const rankA = INSTRUMENT_RANK[a.instrumentType] ?? 0;
                    const rankB = INSTRUMENT_RANK[b.instrumentType] ?? 0;
                    if (rankA !== rankB) return rankA - rankB;
                    if (sortMode === 1) return (b.gainPct || 0) - (a.gainPct || 0);
                    if (sortMode === 2) return (a.name || '').localeCompare(b.name || '', 'th');
                    return (b.marketValue || 0) - (a.marketValue || 0);
                  });

                  const typeCost = typeHoldings.reduce((s, h) => s + (h?.costValue || 0), 0);
                  const typeGain = t.value - typeCost;
                  const typeGainPct = typeCost > 0 ? (typeGain / typeCost) * 100 : 0;
                  const shades = shadeSet(t.color, typeHoldings.length);
                  const colorById = {};
                  typeHoldings.forEach((h, i) => { if (h) colorById[h.id] = shades[i]; });
                  const viewMode = chartModeByType[t.key] === 'industry' ? 'industry' : 'holding';

                  let chartData;
                  let displayItemsList = [];
                  if (viewMode === 'industry') {
                    const groups = {};
                    typeHoldings.forEach((h) => {
                      if (!h) return;
                      const ind = (h.industry && h.industry.trim()) || 'อื่นๆ';
                      groups[ind] = (groups[ind] || 0) + (h.marketValue || 0);
                    });
                    const industryNames = Object.keys(groups).sort((a, b) => groups[b] - groups[a]);
                    const industryColors = shadeSet(t.color, industryNames.length);
                    const industryColorById = {};
                    industryNames.forEach((name, i) => { industryColorById[name] = industryColors[i]; });
                    chartData = industryNames.map((name) => ({ key: name, label: name, color: industryColorById[name], value: groups[name] }));
                    displayItemsList = industryNames.map((name) => ({ key: name, name, value: groups[name], color: industryColorById[name] }));
                  } else {
                    chartData = typeHoldings.map((h) => ({ key: h.id, label: h.name, color: colorById[h.id], value: h.marketValue }));
                    displayItemsList = typeHoldings.map((h) => ({ key: h.id, name: h.name, value: h.marketValue, color: colorById[h.id] }));
                  }

                  const sortLabels = ['เรียง: สัดส่วน', 'เรียง: % กำไร', 'เรียง: ตัวอักษร'];

                  return (
                    <div className="pf-type-section" key={t.key}>
                      <div style={{ marginBottom: '16px', paddingBottom: '14px', borderBottom: '1px solid var(--divider)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                          <span style={{ fontSize: '12px', color: 'var(--muted)' }}>กราฟกำไร/ขาดทุน</span>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <button className={graphModeUs === 'all' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeUs('all')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายเดือน</button>
                            <button className={graphModeUs === 'year' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeUs('year')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายปี</button>
                          </div>
                        </div>
                        <div className="pf-spark" style={{ width: '100%', height: '180px' }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={chartDataUs} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                              <XAxis dataKey="date" stroke="#94a3b8" fontSize={10} interval={0} />
                              <YAxis stroke="#94a3b8" fontSize={10} domain={getSeriesDomain(chartDataUs, ['gain', 'cost'], [t.value, typeCost])} tickFormatter={(val) => fmt(val, 2)} />
                              <Tooltip contentStyle={{ background: '#111827', border: '1px solid var(--divider)', borderRadius: '8px', color: '#fff', fontSize: '12px' }} formatter={(val, name) => [`฿${fmt(val, 2)}`, name === 'gain' ? 'มูลค่า (ต้นทุน+กำไร)' : 'ต้นทุน']} />
                              <Line type="monotone" dataKey="gain" stroke="#38bdf8" strokeWidth={2} dot={chartDataUs.filter((d) => d.gain != null).length < 3 ? { r: 3 } : false} name="gain" isAnimationActive={false} /> 
                              <Line type="monotone" dataKey="cost" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="3 3" dot={false} name="cost" isAnimationActive={false} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="pf-type-section-head">
                        <div onClick={() => toggleChartMode(t.key)} className="pf-pie-tap" role="button" tabIndex={0}>
                          <ExplodedPie3D data={chartData} rx={62} depth={14} explode={5} />
                          <div className="pf-pie-tap-hint">จำนวน {typeHoldings.length} รายการ</div>
                        </div>
                        <div className="pf-type-section-info">
                          <div className="pf-type-section-title"><span className="pf-dot pf-foreign-glow" style={{ background: t.color }} />{t.label}</div>
                          <div className="pf-type-section-value pf-mono">฿{fmt(t.value, 2)}</div>
                          {typeCost > 0 && <div className="pf-type-section-cost pf-mono">ต้นทุนรวม ฿{fmt(typeCost, 2)}</div>}
                          {typeCost > 0 && (
                            <div className={`pf-type-section-gain pf-mono ${typeGain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                              {typeGain >= 0 ? '+' : ''}{fmt(typeGain, 2)} ({typeGain >= 0 ? '+' : ''}{fmt(typeGainPct, 2)}%)
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ maxHeight: '180px', overflowY: 'auto', marginTop: '14px', paddingRight: '4px' }}>
                        {displayItemsList.map((item) => {
                          const itemPct = t.value > 0 ? ((item?.value || 0) / t.value) * 100 : 0;
                          return (
                            <div key={item.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.04)', fontSize: '13px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="pf-dot" style={{ background: item.color }} />
                                <span>{item.name}</span>
                              </div>
                              <span className="pf-mono" style={{ color: 'var(--neon-blue)', fontWeight: '600' }}>{fmt(itemPct, 2)}%</span>
                            </div>
                          );
                        })}
                      </div>

                      {typeHoldings.length > 1 && (
                        <div className="pf-sort-row">
                          <button className="pf-sort-btn" onClick={() => cycleSortMode(t.key, 2)}>
                            <ArrowUpDown size={14} /> {sortLabels[sortMode]}
                          </button>
                        </div>
                      )}

                      <div className="pf-type-section-holdings">
                        {typeHoldings.map((h) => {
                          if (!h) return null;
                          const isCrypto = h.type === 'crypto';
                          const isExpanded = expandedLotsId === h.id;
                          const lots = getAssetLots(h.id, h.qty, h.price, h.currency, h.type, h.instrumentType);

                          return (
                            <div key={h.id}>
                              <div className="pf-subrow" style={{ padding: '12px 0' }} onClick={() => setExpandedLotsId(isExpanded ? null : h.id)}>
                                <div className="pf-row-top">
                                  <div className="pf-row-name">
                                    <span className="pf-dot" style={{ background: colorById[h.id] }} />
                                    <span className="pf-row-name-text">
                                      {h.name}
                                      {h.instrumentType === 'dr' && <span style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', padding: '1px 6px', borderRadius: '4px', marginLeft: '6px', color: '#38bdf8' }}>DR</span>}
                                      {h.instrumentType === 'etf' && <span style={{ fontSize: '11px', background: 'rgba(255,255,255,0.1)', padding: '1px 6px', borderRadius: '4px', marginLeft: '6px', color: '#6E8CB0' }}>ETF</span>}
                                    </span>
                                  </div>
                                  <div className="pf-row-actions" onClick={(e) => e.stopPropagation()}>
                                    <button aria-label="แก้ไข" onClick={() => openEdit(h)} title="แก้ไขสินทรัพย์"><Pencil size={15} /></button>
                                    <button aria-label="ลบ" onClick={() => requestDelete('holding', h.id, h.name)} title="ลบสินทรัพย์"><Trash2 size={15} /></button>
                                  </div>
                                </div>
                                <div className="pf-row-meta pf-mono">
                                  <span>จำนวน <b>{fmt(h.qty, 2, isCrypto)}</b></span>
                                  <span>ทุนเฉลี่ย <b>{h.currency === 'USD' && h.instrumentType !== 'dr' ? '$' : '฿'}{fmt(h.avg, 2, isCrypto)}</b></span>
                                </div>
                                <div className="pf-row-meta pf-mono">
                                  <span>ราคาล่าสุด <b style={{ color: 'var(--gold)' }}>{h.currency === 'USD' && h.instrumentType !== 'dr' ? '$' : '฿'}{fmt(h.price, 2, isCrypto)}</b></span>
                                  <span>ต้นทุนรวม <b>฿{fmt(h.costValue, 2)}</b></span>
                                </div>
                                <div className="pf-row-meta pf-mono">
                                  <span>มูลค่า <b className={h.gain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}>฿{fmt(h.marketValue, 2)}</b> {h.currency === 'USD' && h.instrumentType !== 'dr' && <span style={{ fontSize: '11px', opacity: 0.7 }}>(${fmt(h.qty * h.price, 2)})</span>}</span>
                                  <span className={h.gain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}>
                                    {h.gain >= 0 ? '+' : ''}{fmt(h.gain, 2)} ({h.gain >= 0 ? '+' : ''}{fmt(h.gainPct, 2)}%)
                                  </span>
                                </div>
                              </div>

                              {isExpanded && lots.length > 0 && (
                                <div style={{ background: 'rgba(0,0,0,0.25)', padding: '10px 12px', borderRadius: '10px', margin: '6px 0 12px', border: '1px solid var(--divider)' }}>
                                  <div style={{ fontSize: '11px', color: 'var(--muted)', marginBottom: '8px', fontWeight: '600' }}>ไม้ที่ถืออยู่ ({lots.length})</div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: 'var(--muted)', paddingBottom: '4px', borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: '6px' }} className="pf-mono">
                                    <span style={{ minWidth: '85px' }}>วันที่ซื้อ</span>
                                    <span style={{ textAlign: 'center', flex: 1 }}>จำนวน</span>
                                    <span style={{ textAlign: 'right', flex: 1 }}>ราคา/หน่วย</span>
                                    <span style={{ textAlign: 'right', minWidth: '70px' }}>กำไร/ขาดทุน</span>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {lots.map((lot, idx) => (
                                      <div key={idx} style={{ background: 'var(--surface-alt)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '8px', padding: '6px 8px', fontSize: '11.5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} className="pf-mono">
                                        <span style={{ color: 'var(--gold)', minWidth: '85px' }}>{thaiDateAD(lot?.date)} <span style={{ color: 'var(--muted)', fontSize: '10px' }}>({lot?.days || 0}ว)</span></span>
                                        <span style={{ textAlign: 'center', flex: 1 }}><b>{fmt(lot?.qty, 2, isCrypto)}</b></span>
                                        <span style={{ textAlign: 'right', flex: 1 }}><b>{lot?.isUsd ? '$' : '฿'}{fmt(lot?.price, 2)}</b></span>
                                        <span className={(lot?.gainPct || 0) >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'} style={{ fontWeight: '600', textAlign: 'right', minWidth: '70px' }}>
                                          {(lot?.gainPct || 0) >= 0 ? '+' : ''}{fmt(lot?.gainPct, 2)}%
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ================= 3. พอร์ตรวม ================= */}
          {activeTab === 3 && (
            <div>
              <div style={{ fontFamily: 'Fraunces, serif', fontWeight: 600, fontSize: '15.5px', color: 'var(--text)', margin: '0 0 14px 2px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <span className="pf-dot" style={{ background: 'var(--gold)' }} />พอร์ตรวม (Portfolio Overview)
              </div>

              {/* 1. การ์ดสัดส่วนสินทรัพย์รวม */}
              <div className="pf-hero" style={{ background: '#111827', padding: '20px', borderRadius: '16px', border: '1px solid var(--divider)', position: 'relative' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <div className="pf-hero-label" style={{ margin: 0 }}>สัดส่วนสินทรัพย์รวม</div>
                  <div className="pf-updated" style={{ whiteSpace: 'nowrap' }}>
                    อัปเดตล่าสุด: {lastUpdated ? thaiDateAD(lastUpdated) : 'ยังไม่มีการอัปเดต'}
                  </div>
                </div>
                {holdings.length > 0 && (
                  <div style={{ marginBottom: '16px', paddingBottom: '14px', borderBottom: '1px solid var(--divider)' }}>
                    <div className="pf-hero-value pf-mono" style={{ fontSize: '44px' }}>
                      ฿{fmt(displayTotalValue, 2)}
                    </div>
                  </div>
                )}
                {holdings.length === 0 ? (
                  <div className="pf-empty" style={{ border: 'none', padding: '20px 0' }}>
                    <div>ยังไม่มีสินทรัพย์ในพอร์ต</div>
                    <button className="pf-btn pf-btn-primary pf-empty-cta" onClick={openAdd}><Plus size={16} /> เพิ่มสินทรัพย์แรก</button>
                  </div>
                ) : (
                  <div className="pf-donut-row" style={{ justifyContent: 'center' }}>
                    <ExplodedPie3D data={displayByType.map((t) => ({ key: t.key, label: t.label, color: t.color, value: t.value }))} rx={95} />
                    <div className="pf-legend pf-legend-col">
                      {byType.map((t) => {
                        if (!t) return null;
                        const isExcluded = !!excludedTypes[t.key];
                        return (
                          <button className="pf-legend-item pf-legend-toggle" key={t.key} onClick={() => toggleTypeInclusion(t.key)}>
                            <span className="pf-dot" style={{ background: isExcluded ? '#5B6779' : t.color }} />
                            <span className={isExcluded ? 'pf-legend-name-excluded' : 'pf-legend-name-included'}>{t.label}</span>
                            <span className="pf-legend-val pf-mono">
                              {isExcluded ? `฿${fmt(t.value, 2)}` : `${fmt((t.value / (displayTotalValue || 1)) * 100, 2)}% · ฿${fmt(t.value, 2)}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. การ์ดเงินสด / สภาพคล่องในพอร์ต */}
              {byType.find((t) => t && t.key === 'cash') && (
                <div className="pf-hero" style={{ border: '2px solid rgba(124, 139, 158, 0.3)', background: 'linear-gradient(135deg, #111827 0%, #1a2230 100%)', position: 'relative' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                    <div className="pf-hero-label" style={{ margin: 0 }}>เงินสด / สภาพคล่องในพอร์ต</div>
                    <span style={{
                      display: 'inline-block',
                      padding: '3px 8px',
                      borderRadius: '20px',
                      fontSize: '11px',
                      fontWeight: '600',
                      background: cashRatio >= 30 ? 'rgba(52, 211, 153, 0.15)' : cashRatio >= 10 ? 'rgba(56, 189, 248, 0.15)' : 'rgba(251, 191, 36, 0.15)',
                      color: cashRatio >= 30 ? '#34d399' : cashRatio >= 10 ? '#38bdf8' : '#fbbf24',
                      border: `1px solid ${cashRatio >= 30 ? 'rgba(52, 211, 153, 0.4)' : cashRatio >= 10 ? 'rgba(56, 189, 248, 0.4)' : 'rgba(251, 191, 36, 0.4)'}`
                    }} className="pf-mono">
                      {cashRatio >= 30 ? 'สภาพคล่องสูง' : cashRatio >= 10 ? 'สภาพคล่องสมดุล' : 'สภาพคล่องต่ำ'} ({fmt(cashRatio, 2)}%)
                    </span>
                  </div>
                  <div className="pf-hero-value pf-mono" style={{ fontSize: '38px', color: '#EDF1F5' }}>฿{fmt(computedCash, 2)}</div>

                  <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--divider)' }}>
                    {initialCapital > 0 && (
                      <div className="pf-capital-row">
                        <span style={{ color: 'var(--muted)' }}>ทุนเริ่มต้นสะสม</span>
                        <span className="pf-mono">฿{fmt(totalCapital, 2)}</span>
                      </div>
                    )}
                    {totalInvestedCost > 0 && (
                      <div className="pf-capital-row">
                        <span style={{ color: 'var(--muted)' }}>เงินที่นำไปลงทุน</span>
                        <span className="pf-mono">฿{fmt(totalInvestedCost, 2)}</span>
                      </div>
                    )}
                    {performanceTotal !== 0 && (
                      <div className="pf-capital-row">
                        <span style={{ color: 'var(--muted)' }}>ผลประกอบการรวม</span>
                        <span className={`pf-mono ${performanceTotal >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                          {performanceTotal >= 0 ? '+' : ''}฿{fmt(performanceTotal, 2)}
                        </span>
                      </div>
                    )}
                    {totalDividendAmount > 0 && (
                      <div className="pf-capital-row">
                        <span style={{ color: 'var(--muted)' }}>เงินปันผลรับ</span>
                        <span className="pf-mono pf-chip-pos">฿{fmt(totalDividendAmount, 2)}</span>
                      </div>
                    )}
                    {rebalanceTotal !== 0 && (
                      <div className="pf-capital-row">
                        <span style={{ color: 'var(--muted)' }}>รีบาลานซ์</span>
                        <span className={`pf-mono ${rebalanceTotal >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                          {rebalanceTotal >= 0 ? '+' : ''}฿{fmt(rebalanceTotal, 2)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 3. การ์ดมูลค่าสินทรัพย์ทั้งหมด */}
              <div className="pf-hero" style={{ border: '2px solid rgba(251, 191, 36, 0.3)', background: 'linear-gradient(135deg, #111827 0%, #1f2937 100%)' }}>
                <div className="pf-hero-label">มูลค่าสินทรัพย์ทั้งหมด</div>
                <div className="pf-hero-value pf-mono" style={{ fontSize: '44px' }}>฿{fmt(displayTotalValue, 2)}</div>
                
                {heroProfitPct !== null && (
                  <div className={`pf-hero-sub ${heroProfitAmount >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`} style={{ fontSize: '15px' }}>
                    {heroProfitAmount >= 0 ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
                    <span className="pf-mono">{heroProfitAmount >= 0 ? '+' : ''}{fmt(heroProfitAmount, 2)} บาท ({heroProfitAmount >= 0 ? '+' : ''}{fmt(heroProfitPct, 2)}%)</span>
                  </div>
                )}

                <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--divider)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}>มูลค่าสินทรัพย์ / ทุนสะสม</span>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button className={graphModeTotal === 'all' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeTotal('all')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายเดือน</button>
                      <button className={graphModeTotal === 'year' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeTotal('year')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายปี</button>
                    </div>
                  </div>
                  <div className="pf-spark" style={{ width: '100%', height: '180px' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartDataTotal} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                        <XAxis dataKey="date" stroke="#94a3b8" fontSize={10} interval={0} />
                        <YAxis stroke="#94a3b8" fontSize={10} domain={getSeriesDomain(chartDataTotal, ['value', 'principal'], [totalInvestedValue + computedCash, totalCapital])} tickFormatter={(val) => fmt(val, 2)} />
                        <Tooltip contentStyle={{ background: '#111827', border: '1px solid var(--divider)', borderRadius: '8px', color: '#fff', fontSize: '12px' }} formatter={(val, name) => [`฿${fmt(val, 2)}`, name === 'value' ? 'มูลค่าพอร์ต' : 'เงินต้น']} />
                        <Line type="monotone" dataKey="value" stroke="var(--gold)" strokeWidth={2} dot={chartDataTotal.filter((d) => d.value != null).length < 3 ? { r: 3 } : false} name="value" isAnimationActive={false} />
                        <Line type="monotone" dataKey="principal" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="3 3" dot={false} name="principal" isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* 4. การ์ดมูลค่าพอร์ตลงทุน */}
              <div className="pf-hero" style={{ border: '2px solid rgba(52, 211, 153, 0.3)', background: 'linear-gradient(135deg, #111827 0%, #172a3a 100%)' }}>
                <div className="pf-hero-label">มูลค่าพอร์ตลงทุน</div>
                <div className="pf-hero-value pf-mono" style={{ fontSize: '32px', color: '#ffffff' }}>
                  ฿{fmt(totalInvestedCost + totalGain, 2)}
                </div>
                <div className={`pf-hero-sub ${totalGain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`} style={{ fontSize: '14px' }}>
                  {totalGain >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                  <span className="pf-mono">{totalGain >= 0 ? '+' : ''}{fmt(totalGain, 2)} ({totalGain >= 0 ? '+' : ''}{fmt(totalGainPct, 2)}%)</span>
                </div>

                <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid var(--divider)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}>ผลประกอบการ / ต้นทุน</span>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button className={graphModeGain === 'all' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeGain('all')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายเดือน</button>
                      <button className={graphModeGain === 'year' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setGraphModeGain('year')} style={{ padding: '2px 8px', fontSize: '11px' }}>รายปี</button>
                    </div>
                  </div>
                  <div className="pf-spark" style={{ width: '100%', height: '180px' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartDataGainCard} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                        <XAxis dataKey="date" stroke="#94a3b8" fontSize={10} interval={0} />
                        <YAxis stroke="#94a3b8" fontSize={10} domain={getSeriesDomain(chartDataGainCard, ['gain', 'cost'], [totalInvestedValue, totalInvestedCost])} tickFormatter={(val) => fmt(val, 2)} />
                        <Tooltip contentStyle={{ background: '#111827', border: '1px solid var(--divider)', borderRadius: '8px', color: '#fff', fontSize: '12px' }} formatter={(val, name) => [`฿${fmt(val, 2)}`, name === 'gain' ? 'มูลค่ารวม' : 'ต้นทุน']} />
                        <Line type="monotone" dataKey="gain" stroke="#34d399" strokeWidth={2} dot={chartDataGainCard.filter((d) => d.gain != null).length < 3 ? { r: 3 } : false} name="gain" isAnimationActive={false} />
                        <Line type="monotone" dataKey="cost" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="3 3" dot={false} name="cost" isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* 5. การ์ดปันผลรวม */}
              <div className="pf-hero" style={{ border: '2px solid rgba(56, 189, 248, 0.3)', background: 'linear-gradient(135deg, #111827 0%, #0f172a 100%)' }}>
                <div className="pf-hero-label">ปันผลรวม</div>
                <div className="pf-hero-value pf-mono" style={{ fontSize: '32px', color: '#34d399' }}>
                  ฿{fmt(totalDividendAmount, 2)}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '14px 0 8px', paddingTop: '12px', borderTop: '1px solid var(--divider)' }}>
                  <div className="pf-hero-label" style={{ margin: 0 }}>ปันผลรายปี / ต้นทุนรายปี</div>
                </div>

                <div className="pf-spark" style={{ marginTop: '10px', height: '190px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dividendChartData} barSize={18} barGap={4} margin={{ top: 18, right: 4, left: 0, bottom: 0 }}>
                      <XAxis dataKey="year" stroke="#94a3b8" fontSize={10} />
                      <YAxis stroke="#94a3b8" fontSize={10} domain={[0, dividendMaxVal]} ticks={[0, dividendMaxVal * 0.25, dividendMaxVal * 0.5, dividendMaxVal * 0.75, dividendMaxVal]} tickFormatter={(val) => fmt(val, 2)} />
                      <Tooltip cursor={{ fill: 'rgba(56,189,248,0.06)' }} contentStyle={{ background: '#111827', border: '1px solid var(--divider)', borderRadius: '8px', color: '#fff', fontSize: '12px' }} formatter={(val, name, item) => {
                        const label = name === 'dividend' ? 'เงินปันผลรับ' : 'เงินที่ลงทุนไป';
                        const extra = name === 'dividend' && item?.payload?.yieldPct > 0 ? ` (${fmt(item.payload.yieldPct, 2)}%)` : '';
                        return [`฿${fmt(val, 2)}${extra}`, label];
                      }} />
                      <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} formatter={(value) => (value === 'dividend' ? <span style={{ color: '#34d399' }}>เงินปันผล</span> : <span style={{ color: '#38bdf8' }}>เงินที่ลงทุนไป</span>)} />
                      <Bar dataKey="dividend" fill="#34d399" radius={[4, 4, 0, 0]} name="dividend">
                        <LabelList dataKey="yieldPct" position="top" fill="#34d399" fontSize={11} formatter={(v) => (v > 0 ? `${fmt(v, 2)}%` : '')} />
                      </Bar>
                      <Bar dataKey="invested" fill="#38bdf8" radius={[4, 4, 0, 0]} name="invested" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 6. การ์ดผลประกอบการรวม */}
              <div className="pf-hero" style={{ border: '2px solid rgba(56, 189, 248, 0.3)', background: 'linear-gradient(135deg, #111827 0%, #0f172a 100%)' }}>
                <div className="pf-hero-label">ผลประกอบการรวม</div>
                <div className="pf-hero-value pf-mono" style={{ fontSize: '36px', color: totalRealizedPnL >= 0 ? '#34d399' : '#fca5a5' }}>
                  {totalRealizedPnL >= 0 ? '+' : ''}฿{fmt(totalRealizedPnL, 2)}
                </div>

                <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--divider)', display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginBottom: '14px' }}>
                  {ASSET_TYPES.filter(t => t && t.key !== 'cash').map((t) => {
                    if (!t) return null;
                    const val = realizedPnLByType[t.key] || 0;
                    return (
                      <div key={t.key} style={{ background: 'rgba(255,255,255,0.03)', padding: '8px 10px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '12px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <span className="pf-dot" style={{ background: t.color }} /> {t.label}
                        </span>
                        <span className={`pf-mono ${val >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`} style={{ fontSize: '12.5px', fontWeight: '600' }}>
                          {val >= 0 ? `+฿${fmt(val, 2)}` : `-฿${fmt(Math.abs(val), 2)}`}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                  <button 
                    className="pf-btn pf-btn-primary" 
                    style={{ fontSize: '12.5px', padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '6px' }}
                    onClick={() => setTradeModalOpen(true)}
                  >
                    <History size={14} /> ประวัติซื้อขาย
                  </button>
                </div>
              </div>

            </div>
          )}

          {/* ================= 4. สินทรัพย์อื่นๆ ================= */}
          {activeTab === 4 && (
            <div>
              <div style={{ fontFamily: 'Fraunces, serif', fontWeight: 600, fontSize: '15.5px', color: 'var(--text)', margin: '0 0 14px 2px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <span className="pf-dot" style={{ background: '#7C8B9E' }} />เงินสดและสินทรัพย์อื่นๆ (Cash & Others)
              </div>

              <div className="pf-type-section" style={{ marginTop: 0, marginBottom: '20px', background: 'linear-gradient(135deg, rgba(17,24,39,0.9) 0%, rgba(31,41,55,0.7) 100%)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div>
                    <div className="pf-hero-label" style={{ marginBottom: '4px' }}>เงินสด / สภาพคล่องในมือ</div>
                    <div className="pf-type-section-value pf-mono" style={{ fontSize: '36px' }}>฿{fmt(computedCash, 2)}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{
                      display: 'inline-block',
                      padding: '4px 10px',
                      borderRadius: '20px',
                      fontSize: '11.5px',
                      fontWeight: '600',
                      background: cashRatio >= 30 ? 'rgba(52, 211, 153, 0.15)' : cashRatio >= 10 ? 'rgba(56, 189, 248, 0.15)' : 'rgba(251, 191, 36, 0.15)',
                      color: cashRatio >= 30 ? '#34d399' : cashRatio >= 10 ? '#38bdf8' : '#fbbf24',
                      border: `1px solid ${cashRatio >= 30 ? 'rgba(52, 211, 153, 0.4)' : cashRatio >= 10 ? 'rgba(56, 189, 248, 0.4)' : 'rgba(251, 191, 36, 0.4)'}`
                    }} className="pf-mono">
                      {cashRatio >= 30 ? 'สภาพคล่องสูง' : cashRatio >= 10 ? 'สภาพคล่องสมดุล' : 'สภาพคล่องต่ำ'} ({fmt(cashRatio, 2)}%)
                    </span>
                  </div>
                </div>

                <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden', margin: '16px 0 6px' }}>
                  <div style={{ width: `${Math.min(100, Math.max(0, cashRatio))}%`, height: '100%', background: cashRatio >= 30 ? '#34d399' : cashRatio >= 10 ? '#38bdf8' : '#fbbf24', borderRadius: '3px', transition: 'width 0.4s ease' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--muted)', marginBottom: '4px' }}>
                  <span>เทียบกับมูลค่าพอร์ตลงทุน</span>
                  <span className="pf-mono">{fmt(cashRatio, 2)}%</span>
                </div>

                <button className="pf-cash-manage-btn" onClick={() => setPanel('cashManage')} style={{ marginTop: '12px' }}>
                  <span className="pf-cash-manage-icon"><Wallet size={16} /></span>
                  <span>จัดการเงินสด & สรุปรายปี</span>
                  <ChevronRight size={14} style={{ opacity: 0.5 }} />
                </button>
              </div>

              {holdings.filter((h) => h && ['crypto', 'gold', 'fund', 'other'].includes(h.type)).length === 0 ? (
                <div className="pf-empty">
                  <Inbox size={26} style={{ marginBottom: 8, opacity: 0.6 }} />
                  <div>ยังไม่มีรายการสินทรัพย์อื่นๆ ในพอร์ต</div>
                  <button className="pf-btn pf-btn-primary pf-empty-cta" onClick={openAdd}><Plus size={16} /> เพิ่มสินทรัพย์อื่นๆ</button>
                </div>
              ) : (
                byType.filter((t) => t && t.key !== 'th_stock' && t.key !== 'foreign_stock' && t.key !== 'cash')
                  .sort((a, b) => {
                    const order = { fund: 0, gold: 1, crypto: 2, other: 3 };
                    return (order[a?.key] ?? 9) - (order[b?.key] ?? 9);
                  })
                  .map((t) => {
                    if (!t) return null;
                    const typeHoldings = enriched.filter((h) => h && h.type === t.key);
                    const typeCost = typeHoldings.reduce((s, h) => s + (h?.costValue || 0), 0);
                    const typeGain = t.value - typeCost;
                    const typeGainPct = typeCost > 0 ? (typeGain / typeCost) * 100 : 0;
                    const shades = shadeSet(t.color, typeHoldings.length);
                    const colorById = {};
                    typeHoldings.forEach((h, i) => { if (h) colorById[h.id] = shades[i]; });

                    return (
                      <div className="pf-type-section" key={t.key}>
                        <div className="pf-type-section-head">
                          <ExplodedPie3D data={typeHoldings.map((h) => ({ key: h.id, label: h.name, color: colorById[h.id], value: h.marketValue }))} rx={55} depth={12} explode={4} />
                          <div className="pf-type-section-info">
                            <div className="pf-type-section-title"><span className="pf-dot" style={{ background: t.color }} />{t.label}</div>
                            <div className="pf-type-section-value pf-mono">฿{fmt(t.value, 2)}</div>
                            {typeCost > 0 && <div className="pf-type-section-cost pf-mono">ต้นทุนรวม ฿{fmt(typeCost, 2)}</div>}
                            {typeCost > 0 && (
                              <div className={`pf-type-section-gain pf-mono ${typeGain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                                {typeGain >= 0 ? '+' : ''}{fmt(typeGain, 2)} ({typeGain >= 0 ? '+' : ''}{fmt(typeGainPct, 2)}%)
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="pf-type-section-holdings">
                          {typeHoldings.map((h) => {
                            if (!h) return null;
                            const isCrypto = h.type === 'crypto';
                            const isExpanded = expandedLotsId === h.id;
                            const lots = getAssetLots(h.id, h.qty, h.price, h.currency, h.type, h.instrumentType);

                            return (
                              <div key={h.id}>
                                <div className="pf-subrow" style={{ padding: '12px 0' }} onClick={() => setExpandedLotsId(isExpanded ? null : h.id)}>
                                  <div className="pf-row-top">
                                    <div className="pf-row-name">
                                      <span className="pf-dot" style={{ background: colorById[h.id] }} />
                                      <span className="pf-row-name-text">{h.name}</span>
                                    </div>
                                    <div className="pf-row-actions" onClick={(e) => e.stopPropagation()}>
                                      <button aria-label="แก้ไข" onClick={() => openEdit(h)} title="แก้ไขสินทรัพย์"><Pencil size={15} /></button>
                                      <button aria-label="ลบ" onClick={() => requestDelete('holding', h.id, h.name)} title="ลบสินทรัพย์"><Trash2 size={15} /></button>
                                    </div>
                                  </div>
                                  <div className="pf-row-meta pf-mono">
                                    <span>จำนวน <b>{fmt(h.qty, 2, isCrypto)}</b></span>
                                    <span>ทุนเฉลี่ย <b>{h.currency === 'USD' ? '$' : '฿'}{fmt(h.avg, 2, isCrypto)}</b></span>
                                  </div>
                                  <div className="pf-row-meta pf-mono">
                                    <span>ราคาล่าสุด <b style={{ color: 'var(--gold)' }}>{h.currency === 'USD' ? '$' : '฿'}{fmt(h.price, 2, isCrypto)}</b></span>
                                    <span>ต้นทุนรวม <b>฿{fmt(h.costValue, 2)}</b></span>
                                  </div>
                                  <div className="pf-row-meta pf-mono">
                                    <span>มูลค่า <b className={h.gain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}>฿{fmt(h.marketValue, 2)}</b></span>
                                    <span className={h.gain >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}>
                                      {h.gain >= 0 ? '+' : ''}{fmt(h.gain, 2)} ({h.gain >= 0 ? '+' : ''}{fmt(h.gainPct, 2)}%)
                                    </span>
                                  </div>
                                </div>

                                {isExpanded && lots.length > 0 && (
                                  <div style={{ background: 'rgba(0,0,0,0.25)', padding: '10px 12px', borderRadius: '10px', margin: '6px 0 12px', border: '1px solid var(--divider)' }}>
                                    <div style={{ fontSize: '11px', color: 'var(--muted)', marginBottom: '8px', fontWeight: '600' }}>ไม้ที่ถืออยู่ ({lots.length})</div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: 'var(--muted)', paddingBottom: '4px', borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: '6px' }} className="pf-mono">
                                      <span style={{ minWidth: '85px' }}>วันที่ซื้อ</span>
                                      <span style={{ textAlign: 'center', flex: 1 }}>จำนวน</span>
                                      <span style={{ textAlign: 'right', flex: 1 }}>ราคา/หน่วย</span>
                                      <span style={{ textAlign: 'right', minWidth: '70px' }}>กำไร/ขาดทุน</span>
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                      {lots.map((lot, idx) => (
                                        <div key={idx} style={{ background: 'var(--surface-alt)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '8px', padding: '6px 8px', fontSize: '11.5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} className="pf-mono">
                                          <span style={{ color: 'var(--gold)', minWidth: '85px' }}>{thaiDateAD(lot?.date)} <span style={{ color: 'var(--muted)', fontSize: '10px' }}>({lot?.days || 0}ว)</span></span>
                                          <span style={{ textAlign: 'center', flex: 1 }}><b>{fmt(lot?.qty, 2, isCrypto)}</b></span>
                                          <span style={{ textAlign: 'right', flex: 1 }}><b>{fmt(lot?.price, 2)}</b></span>
                                          <span className={(lot?.gainPct || 0) >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'} style={{ fontWeight: '600', textAlign: 'right', minWidth: '70px' }}>
                                            {(lot?.gainPct || 0) >= 0 ? '+' : ''}{fmt(lot?.gainPct, 2)}%
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          )}

          {/* ================= 5. ตั้งค่า ================= */}
          {activeTab === 5 && (
            <div>
              <div style={{ fontFamily: 'Fraunces, serif', fontWeight: 600, fontSize: '15.5px', color: 'var(--text)', margin: '0 0 14px 2px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                <span className="pf-dot" style={{ background: '#7C8B9E' }} />ตั้งค่าระบบ (Settings)
              </div>
              <div className="pf-type-section">
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontWeight: '600', fontSize: '16px', marginBottom: '4px' }}>จัดการข้อมูล & อัปเดตราคา</div>
                  <div style={{ color: 'var(--muted)', fontSize: '13px' }}>อัปเดตราคาสินทรัพย์รายวัน, ตั้งค่า API และสำรองข้อมูล</div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {holdings.filter(h => h).length > 0 && (
                    <button className="pf-btn pf-btn-primary" style={{ justifyContent: 'flex-start', padding: '14px', position: 'relative', zIndex: 50 }} onClick={openUpdatePrices}>
                      <RefreshCw size={16} /> อัปเดตราคาวันนี้ (ราคาตลาด)
                    </button>
                  )}
                  <button className="pf-btn pf-btn-ghost" style={{ justifyContent: 'flex-start', padding: '14px', position: 'relative', zIndex: 50 }} onClick={() => { setBackendDraft(backendUrl); setFxDraft(String(fxRate)); setPanel('settings'); }}>
                    ⚙️ ตั้งค่า API Endpoint และอัตราแลกเปลี่ยน
                  </button>
                  <button className="pf-btn pf-btn-ghost" style={{ justifyContent: 'flex-start', padding: '14px', position: 'relative', zIndex: 50 }} onClick={exportData}>
                    📥 ส่งออกข้อมูล (สำรอง Backup JSON)
                  </button>
                  <button className="pf-btn pf-btn-ghost" style={{ justifyContent: 'flex-start', padding: '14px', position: 'relative', zIndex: 50 }} onClick={triggerImport}>
                    📤 นำเข้าข้อมูล (กู้คืน Restore JSON)
                  </button>
                  <button className="pf-btn" style={{ justifyContent: 'flex-start', padding: '14px', background: 'rgba(252,165,165,0.1)', color: 'var(--neg)', border: '1px solid var(--neg)', position: 'relative', zIndex: 50 }} onClick={() => setConfirmClear(true)}>
                    🗑️ ล้างข้อมูลทั้งหมดในพอร์ต
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Floating Action Button */}
          <div className="pf-fab">
            <button className="pf-btn pf-btn-primary" onClick={openAdd}><Plus size={16} /> เพิ่ม</button>
          </div>
        </>
      )}

      {/* Bottom Navigation Bar */}
      <div className="pf-nav-container">
        <div className="pf-bottom-nav">
          <button onClick={() => setActiveTab(1)} className={`pf-nav-item ${activeTab === 1 ? 'active' : ''}`} title="หุ้นไทย">
            <LayoutGrid size={22} />
          </button>
          <button onClick={() => setActiveTab(2)} className={`pf-nav-item ${activeTab === 2 ? 'active' : ''}`} title="หุ้นนอก">
            <BarChart3 size={22} />
          </button>
          <button onClick={() => setActiveTab(3)} className={`pf-nav-item ${activeTab === 3 ? 'active' : ''}`} title="พอร์ตรวม">
            <Home size={22} />
          </button>
          <button onClick={() => setActiveTab(4)} className={`pf-nav-item ${activeTab === 4 ? 'active' : ''}`} title="สินทรัพย์อื่น">
            <TrendingUp size={22} />
          </button>
          <button onClick={() => setActiveTab(5)} className={`pf-nav-item ${activeTab === 5 ? 'active' : ''}`} title="ตั้งค่า">
            <Settings size={22} />
          </button>
        </div>
      </div>

      {/* Modals & Panels: เพิ่มสินทรัพย์ / แก้ไข / ซื้อขาย */}
      {panel === 'form' && (
        <div className="pf-overlay" onClick={closePanel}>
          <div className="pf-panel" onClick={(e) => e.stopPropagation()}>
            <div className="pf-panel-head">
              <div className="pf-panel-title">{editingId ? 'แก้ไขสินทรัพย์ & ซื้อ/ขาย' : 'เพิ่มสินทรัพย์'}</div>
              <button className="pf-icon-btn" onClick={closePanel} aria-label="ปิด"><X size={16} /></button>
            </div>
            {formError && <div className="pf-error">{formError}</div>}

            {editingId && (
              <div className="pf-field" style={{ background: 'rgba(56, 189, 248, 0.08)', padding: '12px', borderRadius: '10px', border: '1px solid var(--divider)' }}>
                <label className="pf-label" style={{ fontWeight: '600', color: 'var(--gold)', marginBottom: '8px' }}>ทำรายการซื้อเพิ่ม / ขายออก</label>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
                  <button type="button" className={`pf-btn ${form.tradeAction === 'none' ? 'pf-btn-primary' : 'pf-btn-ghost'}`} style={{ flex: 1, padding: '8px', justifyContent: 'center', fontSize: '13px' }} onClick={() => setForm({ ...form, tradeAction: 'none' })}>แก้ไขข้อมูล</button>
                  <button type="button" className={`pf-btn ${form.tradeAction === 'buy' ? 'pf-btn-primary' : 'pf-btn-ghost'}`} style={{ flex: 1, padding: '8px', justifyContent: 'center', fontSize: '13px' }} onClick={() => setForm({ ...form, tradeAction: 'buy' })}>ซื้อเพิ่ม</button>
                  <button type="button" className={`pf-btn ${form.tradeAction === 'sell' ? 'pf-btn-primary' : 'pf-btn-ghost'}`} style={{ flex: 1, padding: '8px', justifyContent: 'center', fontSize: '13px' }} onClick={() => {
                    const targetHolding = (holdings || []).find(h => h && h.id === editingId);
                    setForm({ 
                      ...form, 
                      tradeAction: 'sell', 
                      tradeQty: targetHolding ? String(targetHolding.quantity) : '' 
                    });
                  }}>ขายออก</button>
                </div>

                {form.tradeAction !== 'none' && (
                  <>
                    <div className="pf-row2" style={{ marginBottom: '10px' }}>
                      <div>
                        <label className="pf-label">จำนวนที่{form.tradeAction === 'buy' ? 'ซื้อเพิ่ม' : 'ขายออก'}</label>
                        <input className="pf-input pf-mono" inputMode="decimal" value={form.tradeQty} onChange={(e) => setForm({ ...form, tradeQty: e.target.value })} placeholder="0" />
                      </div>
                      <div>
                        <label className="pf-label">ราคาต่อหน่วย</label>
                        <input className="pf-input pf-mono" inputMode="decimal" value={form.tradePrice} onChange={(e) => setForm({ ...form, tradePrice: e.target.value })} placeholder="0.00" />
                      </div>
                    </div>

                    {showTradeFxField && (
                      <div className="pf-field" style={{ marginBottom: '10px' }}>
                        <label className="pf-label">อัตราแลกเปลี่ยน (1 USD = ? บาท; ไม่กรอกใช้เรทกลาง)</label>
                        <input className="pf-input pf-mono" inputMode="decimal" value={form.tradeFx} onChange={(e) => setForm({ ...form, tradeFx: e.target.value })} placeholder={String(fxRate)} />
                      </div>
                    )}

                    <div className="pf-row2" style={{ marginBottom: '10px' }}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <label className="pf-label" style={{ margin: 0 }}>ค่าธรรมเนียม {isDirectFeeType ? '' : '(%)'}</label>
                          {isDirectFeeType && (
                            <div style={{ display: 'flex', gap: '4px' }}>
                              <button type="button" className={form.feeCurrency !== 'USD' ? 'pf-year-pill-active' : 'pf-year-pill'} style={{ padding: '1px 6px', fontSize: '10px' }} onClick={() => setForm({ ...form, feeCurrency: 'THB' })}>บาท</button>
                              <button type="button" className={form.feeCurrency === 'USD' ? 'pf-year-pill-active' : 'pf-year-pill'} style={{ padding: '1px 6px', fontSize: '10px' }} onClick={() => setForm({ ...form, feeCurrency: 'USD' })}>USD</button>
                            </div>
                          )}
                        </div>
                        <input className="pf-input pf-mono" inputMode="decimal" value={form.feePct} onChange={(e) => setForm({ ...form, feePct: e.target.value })} placeholder="0" />
                      </div>
                      <div>
                        <label className="pf-label">วันที่ทำรายการ</label>
                        <input className="pf-input pf-mono" type="date" value={form.tradeDate} onChange={(e) => setForm({ ...form, tradeDate: e.target.value })} />
                      </div>
                    </div>
                    <div className="pf-field" style={{ marginBottom: 0 }}>
                      <label className="pf-label">หมายเหตุการซื้อขาย</label>
                      <input className="pf-input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="เช่น เติมพอร์ต / ขายทำกำไร" />
                    </div>
                  </>
                )}
              </div>
            )}

            {form.tradeAction === 'none' && (
              <>
                <div className="pf-field">
                  <label className="pf-label">ชื่อสินทรัพย์</label>
                  <input className="pf-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="เช่น PTT, AAPL, Bitcoin" />
                </div>
                {form.type !== 'cash' && (
                  <div className="pf-field">
                    <label className="pf-label">สัญลักษณ์ {typeInfo(form.type).market ? '(ใส่เพื่อดึงราคาอัตโนมัติได้)' : '(ถ้ามี)'}</label>
                    <input className="pf-input" value={form.ticker} onChange={(e) => setForm({ ...form, ticker: e.target.value.toUpperCase() })} placeholder={TICKER_HINT[form.type] || 'ไม่บังคับ'} />
                  </div>
                )}
                {(form.type === 'th_stock' || form.type === 'foreign_stock') && (
                  <div className="pf-field">
                    <label className="pf-label">ประเภทตราสาร</label>
                    <select className="pf-select" value={form.instrumentType} onChange={(e) => setForm({ ...form, instrumentType: e.target.value })}>
                      {INSTRUMENT_TYPES.map((it) => <option value={it.key} key={it.key}>{it.label}</option>)}
                    </select>
                  </div>
                )}
                {(form.type === 'th_stock' || form.type === 'foreign_stock') && (
                  <div className="pf-field">
                    <label className="pf-label">กลุ่มอุตสาหกรรม (ถ้ามี)</label>
                    <input className="pf-input" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} placeholder="เช่น พลังงาน, เทคโนโลยี" />
                  </div>
                )}
                <div className="pf-field">
                  <label className="pf-label">ประเภทสินทรัพย์</label>
                  <select className="pf-select" value={form.type} onChange={(e) => onFormTypeChange(e.target.value)}>
                    {ASSET_TYPES.filter((t) => t && t.key !== 'cash').map((t) => <option value={t.key} key={t.key}>{t.label}</option>)}
                  </select>
                </div>
                <div className="pf-field">
                  <label className="pf-label">สกุลเงิน {editingId && <span style={{ color: 'var(--gold)', fontSize: '11px' }}>(ไม่สามารถเปลี่ยนสกุลเงินของสินทรัพย์เดิมได้)</span>}</label>
                  <div className="pf-currency-toggle">
                    <button type="button" disabled={!!editingId} style={editingId ? { opacity: 0.5, cursor: 'not-allowed' } : {}} className={form.currency !== 'USD' ? 'pf-currency-active' : ''} onClick={() => !editingId && setForm({ ...form, currency: 'THB' })}>บาท (THB)</button>
                    <button type="button" disabled={!!editingId} style={editingId ? { opacity: 0.5, cursor: 'not-allowed' } : {}} className={form.currency === 'USD' ? 'pf-currency-active' : ''} onClick={() => !editingId && setForm({ ...form, currency: 'USD' })}>ดอลลาร์ (USD)</button>
                  </div>
                </div>

                {form.currency === 'USD' && !editingId && (
                  <div className="pf-field" style={{ marginBottom: '14px' }}>
                    <label className="pf-label">อัตราแลกเปลี่ยน (1 USD = ? บาท) <span style={{ opacity: 0.6 }}>(ไม่กรอก = ใช้เรทกลางแอพ)</span></label>
                    <input className="pf-input pf-mono" inputMode="decimal" value={form.tradeFx} onChange={(e) => setForm({ ...form, tradeFx: e.target.value })} placeholder={String(fxRate)} />
                  </div>
                )}

                {form.type === 'cash' ? (
                  <div className="pf-field">
                    <label className="pf-label">จำนวนเงิน</label>
                    <input className="pf-input pf-mono" inputMode="decimal" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="0.00" />
                  </div>
                ) : (
                  <>
                    <div className="pf-row2">
                      <div className="pf-field">
                        <label className="pf-label">จำนวน</label>
                        <input className="pf-input pf-mono" inputMode="decimal" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="0" />
                      </div>
                      <div className="pf-field">
                        <label className="pf-label">ราคาต่อหน่วย</label>
                        <input className="pf-input pf-mono" inputMode="decimal" value={form.avgCost} onChange={(e) => setForm({ ...form, avgCost: e.target.value })} placeholder="0.00" />
                      </div>
                    </div>
                    <div className="pf-field">
                      <label className="pf-label">ราคาปัจจุบัน</label>
                      <input className="pf-input pf-mono" inputMode="decimal" value={form.currentPrice} onChange={(e) => setForm({ ...form, currentPrice: e.target.value })} placeholder="0.00" />
                    </div>

                    {!editingId && (
                      <>
                        <div className="pf-row2">
                          <div className="pf-field">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                              <label className="pf-label" style={{ margin: 0 }}>ค่าธรรมเนียม {isDirectFeeType ? '' : '(%)'}</label>
                              {isDirectFeeType && (
                                <div style={{ display: 'flex', gap: '4px' }}>
                                  <button type="button" className={form.feeCurrency !== 'USD' ? 'pf-year-pill-active' : 'pf-year-pill'} style={{ padding: '1px 6px', fontSize: '10px' }} onClick={() => setForm({ ...form, feeCurrency: 'THB' })}>บาท</button>
                                  <button type="button" className={form.feeCurrency === 'USD' ? 'pf-year-pill-active' : 'pf-year-pill'} style={{ padding: '1px 6px', fontSize: '10px' }} onClick={() => setForm({ ...form, feeCurrency: 'USD' })}>USD</button>
                                </div>
                              )}
                            </div>
                            <input className="pf-input pf-mono" inputMode="decimal" value={form.feePct} onChange={(e) => setForm({ ...form, feePct: e.target.value })} placeholder="0" />
                          </div>
                          <div className="pf-field">
                            <label className="pf-label">วันที่ทำรายการ</label>
                            <input className="pf-input pf-mono" type="date" value={form.tradeDate} onChange={(e) => setForm({ ...form, tradeDate: e.target.value })} />
                          </div>
                        </div>
                        <div className="pf-field">
                          <label className="pf-label">หมายเหตุการซื้อ</label>
                          <input className="pf-input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="เช่น ซื้อครั้งแรก" />
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            )}

            <div className="pf-panel-actions">
              <button className="pf-btn pf-btn-ghost" onClick={closePanel}>ยกเลิก</button>
              <button className="pf-btn pf-btn-primary" onClick={submitForm}>
                {editingId && form.tradeAction !== 'none' ? 'บันทึก' : (editingId ? 'บันทึกการแก้ไข' : 'เพิ่มสินทรัพย์')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Panel: ตั้งค่า API & อัตราแลกเปลี่ยน */}
      {panel === 'settings' && (
        <div className="pf-overlay" onClick={closePanel}>
          <div className="pf-panel" onClick={(e) => e.stopPropagation()}>
            <div className="pf-panel-head">
              <div className="pf-panel-title">ตั้งค่า API และอัตราแลกเปลี่ยน</div>
              <button className="pf-icon-btn" onClick={closePanel} aria-label="ปิด"><X size={16} /></button>
            </div>
            <div className="pf-field">
              <label className="pf-label">Backend API Endpoint</label>
              <input className="pf-input pf-mono" value={backendDraft} onChange={(e) => setBackendDraft(e.target.value)} placeholder="https://your-api-url.com" />
            </div>
            <div className="pf-field">
              <label className="pf-label">อัตราแลกเปลี่ยนกลาง (1 USD = ? บาท)</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input className="pf-input pf-mono" inputMode="decimal" value={fxDraft} onChange={(e) => setFxDraft(e.target.value)} placeholder="36.50" />
                <button className="pf-btn pf-btn-ghost" onClick={fetchFxRate} disabled={fetchingFx} style={{ whiteSpace: 'nowrap' }}>
                  {fetchingFx ? 'กำลังดึง...' : 'ดึงเรทสด'}
                </button>
              </div>
            </div>
            <div className="pf-panel-actions">
              <button className="pf-btn pf-btn-ghost" onClick={closePanel}>ยกเลิก</button>
              <button className="pf-btn pf-btn-primary" onClick={saveBackendUrl}>บันทึกการตั้งค่า</button>
            </div>
          </div>
        </div>
      )}

      {/* Panel: อัปเดตราคาวันนี้ */}
      {panel === 'update' && (
        <div className="pf-overlay" onClick={closePanel}>
          <div className="pf-panel" onClick={(e) => e.stopPropagation()}>
            <div className="pf-panel-head">
              <div className="pf-panel-title">อัปเดตราคาวันนี้</div>
              <button className="pf-icon-btn" onClick={closePanel} aria-label="ปิด"><X size={16} /></button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <span style={{ fontSize: '13px', color: 'var(--muted)' }}>กรอกราคาตลาดปัจจุบันของสินทรัพย์</span>
              {backendUrl && (
                <button className="pf-btn pf-btn-ghost" style={{ fontSize: '12px', padding: '6px 10px' }} onClick={fetchAutoPrices} disabled={fetchingPrices}>
                  {fetchingPrices ? 'กำลังดึงราคา...' : '⚡ ดึงราคาอัตโนมัติ'}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '55vh', overflowY: 'auto', marginBottom: '16px', paddingRight: '4px' }}>
              {(holdings || []).filter(h => h && h.type !== 'cash').map(h => (
                <div className="pf-update-item" key={h.id}>
                  <div className="pf-update-name"><b>{h.name}</b> <span style={{ fontSize: '11px', color: 'var(--muted)' }}>({h.ticker || '-'})</span></div>
                  <input 
                    className="pf-input pf-mono pf-update-input" 
                    inputMode="decimal" 
                    value={updateDraft[h.id] !== undefined ? updateDraft[h.id] : h.currentPrice} 
                    onChange={(e) => setUpdateDraft({ ...updateDraft, [h.id]: e.target.value })} 
                    placeholder="0.00" 
                  />
                </div>
              ))}
            </div>
            <div className="pf-panel-actions">
              <button className="pf-btn pf-btn-ghost" onClick={closePanel}>ยกเลิก</button>
              <button className="pf-btn pf-btn-primary" onClick={submitUpdatePrices}>บันทึกราคาอัปเดต</button>
            </div>
          </div>
        </div>
      )}

      {/* Panel: จัดการเงินสด & สรุปรายปี */}
      {panel === 'cashManage' && (
        <div className="pf-overlay" onClick={closePanel}>
          <div className="pf-panel" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '440px' }}>
            <div className="pf-panel-head" style={{ marginBottom: '14px' }}>
              <div className="pf-panel-title">จัดการเงินสด & สรุปรายปี</div>
              <button className="pf-icon-btn" style={{ width: '32px', height: '32px' }} onClick={closePanel} aria-label="ปิด"><X size={16} /></button>
            </div>

            <div className="pf-field" style={{ background: 'rgba(255,255,255,0.03)', padding: '14px', borderRadius: '12px', border: '1px solid var(--divider)', marginBottom: '16px' }}>
              <label className="pf-label" style={{ fontWeight: '600', color: 'var(--gold)', marginBottom: '6px' }}>ทุนเริ่มต้นสะสมทั้งหมด</label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input className="pf-input pf-mono" inputMode="decimal" value={initialCapitalDraft} onChange={(e) => setInitialCapitalDraft(e.target.value)} placeholder="0.00" />
                <button className="pf-btn pf-btn-primary" style={{ whiteSpace: 'nowrap' }} onClick={saveInitialCapital}>บันทึกทุน</button>
              </div>
            </div>

            <div className="pf-cash-actions-grid">
              <button className="pf-cash-action-btn-styled" onClick={() => openLedgerForm('capital_add')}><PlusCircle size={15} /> เพิ่มทุน</button>
              <button className="pf-cash-action-btn-styled" onClick={() => openLedgerForm('capital_reduce')}><MinusCircle size={15} /> ลดทุน</button>
              <button className="pf-cash-action-btn-styled" onClick={() => openLedgerForm('dividend')}><Gift size={15} /> รับปันผล</button>
              <button className="pf-cash-action-btn-styled" onClick={() => openLedgerForm('rebalance')}><Sliders size={15} /> รีบาลานซ์</button>
            </div>

            <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', marginBottom: '14px', paddingBottom: '4px' }}>
              {yearOptions.map(y => (
                <button key={y} className={y === selectedYear ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => setSelectedYear(y)}>{y}</button>
              ))}
            </div>

            <div className="pf-year-card">
              <div className="pf-year-net">
                <div className="pf-year-net-label">กระแสเงินสดสุทธิปี {selectedYear}</div>
                <div className={`pf-year-net-value pf-mono ${yearSummary.net >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                  {yearSummary.net >= 0 ? '+' : ''}฿{fmt(yearSummary.net, 2)}
                </div>
              </div>
              <div className="pf-year-flow-bar">
                <div className="pf-year-flow-in" style={{ width: `${yearSummary.inPct}%` }} />
                <div className="pf-year-flow-out" style={{ width: `${100 - yearSummary.inPct}%` }} />
              </div>
              <div className="pf-year-flow-legend">
                <span>เข้า: ฿{fmt(yearSummary.totalIn, 2)}</span>
                <span>ออก: ฿{fmt(yearSummary.totalOut, 2)}</span>
              </div>
              <div className="pf-year-rows">
                {yearSummary.capital_add !== 0 && (
                  <div className="pf-year-row">
                    <span>เพิ่มทุน:</span>
                    <b className="pf-mono pf-chip-pos">฿{fmt(yearSummary.capital_add, 2)}</b>
                  </div>
                )}
                {yearSummary.capital_reduce !== 0 && (
                  <div className="pf-year-row">
                    <span>ลดทุน:</span>
                    <b className="pf-mono pf-chip-neg">฿{fmt(yearSummary.capital_reduce, 2)}</b>
                  </div>
                )}
                {yearSummary.fee !== 0 && (
                  <div className="pf-year-row">
                    <span>ค่าธรรมเนียม:</span>
                    <b className="pf-mono pf-chip-neg">฿{fmt(yearSummary.fee, 2)}</b>
                  </div>
                )}
                {yearSummary.profit !== 0 && (
                  <div className="pf-year-row">
                    <span>กำไรขาย:</span>
                    <b className="pf-mono pf-chip-pos">฿{fmt(yearSummary.profit, 2)}</b>
                  </div>
                )}
                {yearSummary.loss !== 0 && (
                  <div className="pf-year-row">
                    <span>ขาดทุนขาย:</span>
                    <b className="pf-mono pf-chip-neg">฿{fmt(yearSummary.loss, 2)}</b>
                  </div>
                )}
                {yearSummary.dividend !== 0 && (
                  <div className="pf-year-row">
                    <span>ปันผล:</span>
                    <b className="pf-mono pf-chip-pos">฿{fmt(yearSummary.dividend, 2)}</b>
                  </div>
                )}
                {yearSummary.rebalance !== 0 && (
                  <div className="pf-year-row">
                    <span>รีบาลานซ์:</span>
                    <b className={`pf-mono ${yearSummary.rebalance >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                      {yearSummary.rebalance >= 0 ? '+' : ''}฿{fmt(yearSummary.rebalance, 2)}
                    </b>
                  </div>
                )}
              </div>
            </div>

            <div style={{ marginTop: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '13px', fontWeight: '600' }}>ประวัติรายการเงินสดทั้งหมด</span>
              </div>
              <div style={{ position: 'relative', marginBottom: '10px' }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', pointerEvents: 'none' }} />
                <input
                  type="text"
                  className="pf-input"
                  style={{ padding: '8px 10px 8px 30px', fontSize: '13px', borderRadius: '10px' }}
                  placeholder="ค้นหาประวัติเงินสด..."
                  value={ledgerSearchQuery}
                  onChange={(e) => setLedgerSearchQuery(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
                {recentLedger.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '16px 0', fontSize: '12px', color: 'var(--muted)' }}>ยังไม่มีประวัติรายการ</div>
                ) : (
                  recentLedger.map(e => (
                    <div key={e.id} style={{ background: 'var(--surface-alt)', border: '1px solid var(--divider)', borderRadius: '8px', padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px' }}>
                      <div>
                        <div style={{ fontWeight: '600' }}>
                          {e.type === 'fee' ? e.note : (LEDGER_LABELS[e.type] || e.type)} 
                          <span style={{ fontSize: '11px', color: 'var(--muted)' }}> ({thaiDateAD(e.date)})</span>
                        </div>
                        {e.type !== 'fee' && e.note && <div style={{ fontSize: '11px', color: 'var(--muted)' }}>{e.note}</div>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className={`pf-mono pf-ledger-amount ${['capital_add', 'profit', 'dividend'].includes(e.type) || (e.type === 'rebalance' && e.amount >= 0) ? 'pf-chip-pos' : 'pf-chip-neg'}`}>
                          {['capital_add', 'profit', 'dividend'].includes(e.type) || (e.type === 'rebalance' && e.amount >= 0) ? '+' : '-'}฿{fmt(Math.abs(e.amount), 2)}
                        </span>
                        {e.type !== 'fee' && !e.id.toString().startsWith('log_pnl_') && (
                        <button style={{ background: 'transparent', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: '4px', borderRadius: '6px' }} onClick={() => requestDelete('ledger', e.id, LEDGER_LABELS[e.type] || e.type)} title="ลบรายการ">
                          <Trash2 size={14} />
                        </button>

                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Panel: ฟอร์มกรอกรายการเงินสดแยกประเภท */}
      {panel === 'ledger' && (
        <div className="pf-overlay" onClick={() => setPanel('cashManage')}>
          <div className="pf-panel" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '380px' }}>
            <div className="pf-panel-head">
              <div className="pf-panel-title">บันทึก{LEDGER_LABELS[ledgerType]}</div>
              <button className="pf-icon-btn" onClick={() => setPanel('cashManage')} aria-label="ปิด"><X size={16} /></button>
            </div>
            {ledgerError && <div className="pf-error">{ledgerError}</div>}
            
            {ledgerType === 'rebalance' && (
              <div className="pf-field">
                <label className="pf-label">เลือกประเภท (บวก / ลบ)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className={`pf-btn ${ledgerSign === '+' ? 'pf-btn-primary' : 'pf-btn-ghost'}`} style={{ flex: 1, padding: '8px', justifyContent: 'center' }} onClick={() => setLedgerSign('+')}>+ (เพิ่มเงินสด)</button>
                  <button type="button" className={`pf-btn ${ledgerSign === '-' ? 'pf-btn-primary' : 'pf-btn-ghost'}`} style={{ flex: 1, padding: '8px', justifyContent: 'center' }} onClick={() => setLedgerSign('-')}>- (ลดเงินสด)</button>
                </div>
              </div>
            )}

            <div className="pf-field">
              <label className="pf-label">จำนวนเงิน (บาท)</label>
              <input className="pf-input pf-mono" inputMode="decimal" value={ledgerAmount} onChange={(e) => setLedgerAmount(e.target.value)} placeholder="0.00" />
            </div>
            <div className="pf-field">
              <label className="pf-label">วันที่</label>
              <input className="pf-input pf-mono" type="date" value={ledgerDate} onChange={(e) => setLedgerDate(e.target.value)} />
            </div>
            <div className="pf-field">
              <label className="pf-label">หมายเหตุ (ถ้ามี)</label>
              <input className="pf-input" value={ledgerNote} onChange={(e) => setLedgerNote(e.target.value)} placeholder="ระบุรายละเอียด..." />
            </div>
            <div className="pf-panel-actions">
              <button className="pf-btn pf-btn-ghost" onClick={() => setPanel('cashManage')}>ยกเลิก</button>
              <button className="pf-btn pf-btn-primary" onClick={submitLedger}>บันทึก</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal / Panel: ประวัติการซื้อขายทั้งหมด */}
      {tradeModalOpen && (
        <div className="pf-overlay" onClick={() => setTradeModalOpen(false)}>
          <div className="pf-panel" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px' }}>
            <div className="pf-panel-head" style={{ marginBottom: '14px' }}>
              <div className="pf-panel-title">ประวัติการซื้อขายทั้งหมด</div>
              <button className="pf-icon-btn" style={{ width: '32px', height: '32px' }} onClick={() => setTradeModalOpen(false)} aria-label="ปิด"><X size={16} /></button>
            </div>

            <div style={{ position: 'relative', marginBottom: '10px' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)', pointerEvents: 'none' }} />
              <input
                type="text"
                className="pf-input"
                style={{ padding: '8px 10px 8px 30px', fontSize: '13px', borderRadius: '10px' }}
                placeholder="ค้นหาชื่อสินทรัพย์หรือหมายเหตุ..."
                value={tradeSearchQuery}
                onChange={(e) => setTradeSearchQuery(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '10.5px', color: 'var(--muted)', display: 'block', marginBottom: '2px' }}>ตั้งแต่</label>
                <input type="date" className="pf-input pf-mono" style={{ padding: '6px 8px', fontSize: '12px' }} value={tradeStartDate} onChange={(e) => setTradeStartDate(e.target.value)} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '10.5px', color: 'var(--muted)', display: 'block', marginBottom: '2px' }}>ถึง</label>
                <input type="date" className="pf-input pf-mono" style={{ padding: '6px 8px', fontSize: '12px' }} value={tradeEndDate} onChange={(e) => setTradeEndDate(e.target.value)} />
              </div>
              {(tradeStartDate || tradeEndDate) && (
                <button style={{ alignSelf: 'flex-end', background: 'transparent', border: 'none', color: 'var(--gold)', fontSize: '11px', cursor: 'pointer', paddingBottom: '8px' }} onClick={() => { setTradeStartDate(''); setTradeEndDate(''); }}>ล้าง</button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
              <button 
                className="pf-btn pf-btn-ghost" 
                style={{ fontSize: '12px', padding: '6px 14px', height: '34px', borderColor: 'var(--divider)' }}
                onClick={() => setShowCatMenu(!showCatMenu)}
              >
                {tradeFilterType === 'all' ? 'หมวดหมู่: ทั้งหมด' : ASSET_TYPES.find(t => t && t.key === tradeFilterType)?.label} ▾
              </button>
              {showCatMenu && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button className={tradeFilterType === 'all' ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => { setTradeFilterType('all'); setShowCatMenu(false); }} style={{ padding: '4px 10px', fontSize: '11px' }}>ทั้งหมด</button>
                  {ASSET_TYPES.filter(t => t && t.key !== 'cash').map((t) => (
                    <button key={t.key} className={tradeFilterType === t.key ? 'pf-year-pill-active' : 'pf-year-pill'} onClick={() => { setTradeFilterType(t.key); setShowCatMenu(false); }} style={{ padding: '4px 10px', fontSize: '11px' }}>
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--divider)', borderRadius: '10px', padding: '10px 14px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', color: 'var(--muted)' }}>ค่าธรรมเนียมรวม</span>
              <span className="pf-mono" style={{ fontSize: '14px', fontWeight: '600', color: 'var(--gold)' }}>฿{fmt(totalFilteredFee, 2)}</span>
            </div>

            {searchFilteredAssetPnL && (
              <div style={{ background: 'rgba(56,189,248,0.1)', border: '1px solid var(--neon-blue)', borderRadius: '10px', padding: '10px 14px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '12px', color: 'var(--muted)' }}>ผลรวมกำไร/ขาดทุน ({searchFilteredAssetPnL.name})</div>
                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>จากทั้งหมด {searchFilteredAssetPnL.count} รายการขาย</div>
                </div>
                <div className={`pf-mono ${searchFilteredAssetPnL.pnl >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'}`} style={{ fontSize: '16px', fontWeight: '700' }}>
                  {searchFilteredAssetPnL.pnl >= 0 ? '+' : ''}฿{fmt(searchFilteredAssetPnL.pnl, 2)}
                </div>
              </div>
            )}

            {filteredTradeLogs.length === 0 ? (
              <div className="pf-empty" style={{ padding: '30px 0', fontSize: '13px' }}>ยังไม่มีประวัติการซื้อขาย</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '50vh', overflowY: 'auto', paddingRight: '4px' }}>
                {filteredTradeLogs.map((log) => {
                  if (!log) return null;
                  const isBuy = log.action === 'buy';
                  const showNote = tradeSearchQuery.trim().length > 0 && log.note;
                  const isUsdAsset = log.currency === 'USD' && log.instrumentType !== 'dr';
                  const logFx = (log.currency === 'USD' && log.assetType !== 'th_stock' && log.instrumentType !== 'dr') ? (log.tradeFx ? parseFloat(log.tradeFx) : fxRate) : 1;

                  const displayPrice = isUsdAsset ? (log.price * logFx) : log.price;
                  const displayFeeThb = log.feeThbRecord !== undefined && log.feeThbRecord !== null 
                    ? log.feeThbRecord 
                    : (log.isFeeThb ? (parseFloat(log.fee) || 0) : (isUsdAsset ? (parseFloat(log.fee) || 0) * logFx : (parseFloat(log.fee) || 0)));
                  
                let displayPnl = getSellPnlNetThb(log, fxRate);

                return (
                    <div key={log.id} style={{ background: 'var(--surface-alt)', border: '1px solid var(--divider)', borderRadius: '10px', padding: '10px 12px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontWeight: '600', fontFamily: 'Fraunces, serif' }}>{log.assetName}</span>
                          <span style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '4px', background: isBuy ? 'rgba(52,211,153,0.15)' : 'rgba(252,165,165,0.15)', color: isBuy ? '#34d399' : '#fca5a5' }}>{isBuy ? 'ซื้อ' : 'ขาย'}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className="pf-mono" style={{ fontSize: '12px', color: 'var(--muted)' }}>{thaiDateAD(log.date)}</span>
                          <button style={{ background: 'transparent', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: '2px' }} onClick={() => {
                            setEditingLog(log);
                              setTradeLogForm({
                                quantity: String(log.quantity ?? ''),
                                price: String(log.price ?? ''),
                                fee: String(log.feeThbRecord ?? (isUsdAsset ? (log.fee || 0) * fxRate : (log.fee || ''))),
                                pnl: String(log.action === 'sell' ? getSellPnlNetThb(log, fxRate) : (log.pnlThb ?? (isUsdAsset ? (log.pnl || 0) * fxRate : (log.pnl || '')))),
                                date: log.date || todayStr(),
                                note: log.note || ''
                              });

                         }} title="แก้ไขประวัติ"><Pencil size={14} /></button>
                          <button style={{ background: 'transparent', border: 'none', color: 'var(--neg)', cursor: 'pointer', padding: '2px' }} onClick={() => requestDelete('tradelog', log.id, log.assetName)} title="ลบประวัติ"><Trash2 size={14} /></button>
                        </div>
                      </div>
                      <div className="pf-row-meta pf-mono" style={{ margin: 0, fontSize: '12px' }}>
                        <span>จำนวน <b>{fmt(log.quantity, 2, log.assetType === 'crypto')}</b></span>
                        <span>ราคา <b>{isUsdAsset ? '$' : '฿'}{fmt(log.price, 2, log.assetType === 'crypto')}</b> {isUsdAsset && <span style={{ fontSize: '10px', opacity: 0.6 }}>(฿{fmt(displayPrice, 2)})</span>}</span>
                        {log.note && <span style={{ color: 'var(--muted)' }}>({log.note})</span>}
                        {displayFeeThb > 0 && <span>ค่าธรรมเนียม <b style={{ color: 'var(--gold)' }}>฿{fmt(displayFeeThb, 2)}</b></span>}
                      </div>
                      {!isBuy && displayPnl !== undefined && (
                        <div style={{ marginTop: '4px', paddingTop: '4px', borderTop: '1px solid rgba(255,255,255,0.05)', display: 'flex', justifyContent: 'space-between', fontSize: '12px' }} className="pf-mono">
                          <span style={{ color: 'var(--muted)' }}>กำไร/ขาดทุนสุทธิ:</span>
                          <span className={displayPnl >= 0 ? 'pf-chip-pos' : 'pf-chip-neg'} style={{ fontWeight: '700' }}>
                            {displayPnl >= 0 ? '+' : ''}฿{fmt(displayPnl, 2)} {isUsdAsset && <span style={{ fontSize: '10px', opacity: 0.6, fontWeight: 'normal' }}>({log.pnl >= 0 ? '+' : ''}${fmt(log.pnl, 2)})</span>}
                          </span>
                        </div>
                      )}
                      {showNote && <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '4px' }}>หมายเหตุ: {log.note}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: แก้ไขประวัติซื้อขาย (Edit Log Modal) */}
      {editingLog && (
        <div className="pf-modal-overlay" onClick={() => setEditingLog(null)}>
          <div className="pf-confirm-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '380px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ fontSize: '16px', fontWeight: '600', fontFamily: 'Fraunces, serif' }}>แก้ไขประวัติ: {editingLog.assetName}</div>
              <button className="pf-icon-btn" style={{ width: '30px', height: '30px' }} onClick={() => setEditingLog(null)} aria-label="ปิด"><X size={14} /></button>
            </div>
            <div className="pf-field">
              <label className="pf-label">จำนวน</label>
              <input className="pf-input pf-mono" inputMode="decimal" value={tradeLogForm.quantity} onChange={(e) => setTradeLogForm({ ...tradeLogForm, quantity: e.target.value })} placeholder="0" />
            </div>
            <div className="pf-field">
              <label className="pf-label">ราคาต่อหน่วย</label>
              <input className="pf-input pf-mono" inputMode="decimal" value={tradeLogForm.price} onChange={(e) => setTradeLogForm({ ...tradeLogForm, price: e.target.value })} placeholder="0.00" />
            </div>
            <div className="pf-field">
              <label className="pf-label">ค่าธรรมเนียม</label>
              <input className="pf-input pf-mono" inputMode="decimal" value={tradeLogForm.fee} onChange={(e) => setTradeLogForm({ ...tradeLogForm, fee: e.target.value })} placeholder="0" />
            </div>
            {editingLog.action === 'sell' && (
              <div className="pf-field">
                <label className="pf-label">กำไร/ขาดทุนสุทธิ (บาท)</label>
                <input className="pf-input pf-mono" inputMode="decimal" value={tradeLogForm.pnl} onChange={(e) => setTradeLogForm({ ...tradeLogForm, pnl: e.target.value })} placeholder="0.00" />
              </div>
            )}
            <div className="pf-field">
              <label className="pf-label">วันที่</label>
              <input className="pf-input pf-mono" type="date" value={tradeLogForm.date} onChange={(e) => setTradeLogForm({ ...tradeLogForm, date: e.target.value })} />
            </div>
            <div className="pf-field" style={{ marginBottom: '16px' }}>
              <label className="pf-label">หมายเหตุ</label>
              <input className="pf-input" value={tradeLogForm.note} onChange={(e) => setTradeLogForm({ ...tradeLogForm, note: e.target.value })} placeholder="หมายเหตุ..." />
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button className="pf-btn pf-btn-ghost" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setEditingLog(null)}>ยกเลิก</button>
              <button className="pf-btn pf-btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={submitEditLog}>บันทึก</button>
            </div>
          </div>
        </div>
      )}

           {confirmDeleteTarget && (
        <div className="pf-modal-overlay" onClick={() => setConfirmDeleteTarget(null)}>
          <div className="pf-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ marginBottom: 12, fontSize: 14.5, fontWeight: '600' }}>ยืนยันลบ "{confirmDeleteTarget.label}"?</div>
            
            {confirmDeleteTarget.type === 'tradelog' && confirmDeleteTarget.isSell && (
              <div style={{ marginBottom: 16, fontSize: 12, color: 'var(--neg)', lineHeight: '1.4', background: 'rgba(252,165,165,0.08)', padding: '8px 10px', borderRadius: '8px', border: '1px solid rgba(252,165,165,0.2)' }}>
                ⚠️ <b>คำเตือน:</b> การลบประวัติการขายนี้จะไม่คืนจำนวนหุ้นกลับเข้าพอร์ต แต่อาจส่งผลให้สถิติกำไรและเงินสดคลาดเคลื่อน
              </div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button className="pf-btn pf-btn-ghost" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setConfirmDeleteTarget(null)}>ยกเลิก</button>
              <button className="pf-btn" style={{ flex: 1, justifyContent: 'center', background: 'var(--neg)', color: '#fff', border: 'none' }} onClick={performDelete}>ยืนยันลบ</button>
            </div>
          </div>
        </div>
      )}
        {toast && <div className="pf-toast">{toast}</div>}
      <MoonAssistantChat />
    </div>
  );
}
