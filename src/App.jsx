import React, { useState, useEffect, useRef, useCallback } from "react";
import L from "leaflet";
import {
  MapPin, Clock, Bed, Utensils, Camera, Ticket, Bus, Wallet,
  CheckSquare, Square, Plus, X, ChevronRight, ChevronLeft, Mountain,
  Navigation, Calendar, Trash2, Edit2, Info, AlertCircle, Compass,
  ArrowRight, Sparkles, Home, ListChecks, PiggyBank, Rocket, Sun,
  Link2, ExternalLink, Download, AlertTriangle, BookMarked, ClipboardList, FolderOpen, Bot,
  Map as MapIcon, List as ListIcon
} from "lucide-react";

/* ---------------------------------------------------------
   地圖：地理編碼快取 + 直線距離計算
   用 OpenStreetMap／Nominatim（免費、免金鑰），把地點文字轉座標，
   在地圖上把當天的站點依時間順序連起來，並算出每段的「直線距離」
   （不是實際開車/搭車距離，只是拿來快速判斷路線方向合不合理）。
--------------------------------------------------------- */
const GEOCODE_CACHE_KEY = "waypoint-geocode-cache";

function loadGeocodeCache() {
  try { return JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY) || "{}"); } catch (e) { return {}; }
}
function saveGeocodeCache(cache) {
  try { localStorage.setItem(GEOCODE_CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* ignore */ }
}
async function geocodeOne(query) {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`);
  const data = await res.json();
  if (data && data[0]) return { lat: parseFloat(data[0].lat), lon: parseFloat(data[0].lon) };
  return null;
}
function haversineKm(a, b) {
  if (!a || !b) return null;
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180;
  const la1 = a.lat * Math.PI / 180, la2 = b.lat * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ---------------------------------------------------------
   DESIGN TOKENS — "行者手記 Waypoint" 主題
   一份把「規劃」與「現場使用」合一的旅行手記，
   視覺語言取自地形圖、登山路條與車票存根。
--------------------------------------------------------- */
const C = {
  paper: "#F1EEE3",      // 地圖紙底
  paperDeep: "#E7E2D2",
  ink: "#20302A",        // 深墨綠 — 主要文字
  inkSoft: "#5B6B60",
  line: "#C9C2AC",       // 等高線 — 分隔線
  trail: "#2F6F62",      // 步道綠 — 主色
  trailDeep: "#1F4B41",
  amber: "#DB9A34",      // 路標橘 — 強調色 / 站點
  coral: "#C1503D",      // 警示 / 超支
  card: "#FBFAF5",
};

const FONT_DISPLAY = "'Fraunces', serif";
const FONT_BODY = "'Inter', sans-serif";
const FONT_MONO = "'JetBrains Mono', monospace";

const TYPE_META = {
  交通: { icon: Bus, color: C.inkSoft, label: "交通" },
  住宿: { icon: Bed, color: "#7A5C3E", label: "住宿" },
  餐飲: { icon: Utensils, color: "#B0562C", label: "餐飲" },
  景點: { icon: Camera, color: C.trail, label: "景點" },
  票務: { icon: Ticket, color: C.amber, label: "票務" },
  其他: { icon: MapPin, color: C.inkSoft, label: "其他" },
};
const TYPES = Object.keys(TYPE_META);

const TIPS = {
  交通: ["提前確認末班車／末班船時間，避免深夜受困", "跨境或機場交通建議多留 30–60 分鐘緩衝"],
  住宿: ["記下住宿地址與電話的當地文字版本，方便司機辨識", "確認入住／退房時間，避免跟行程卡在一起"],
  餐飲: ["熱門餐廳、尤其晚餐時段，建議提前訂位", "查一下公休日，避免撲空"],
  景點: ["查詢開放時間與「最後入場」時間，通常比閉館早", "戶外／登山行程建議抓天氣緩衝，並讓同伴知道路線"],
  票務: ["電子票先截圖存在手機相簿，避免現場網路不穩", "部分票券需提前換成實體票，注意兌換地點與時間"],
  其他: ["把容易忘記的小事現在寫下來，比出發前才想輕鬆多了"],
};

const BOOKING_STATUS = ["免訂", "未訂", "已訂"];

const DAY_COLORS = ["#2F6F62", "#DB9A34", "#C1503D", "#3B5BA5", "#8E44AD", "#178A7A", "#B0562C", "#5B6B60", "#1F4B41", "#7A5C3E"];

const CURRENCIES = ["JPY", "EUR", "USD", "CNY", "CAD", "CHF", "GBP", "TWD", "HKD"];

const RESOURCE_GROUPS = [
  {
    cat: "機票比價",
    items: [
      { name: "Google Flights", url: "https://www.google.com/travel/flights" },
      { name: "Skyscanner", url: "https://www.skyscanner.com" },
      { name: "飛豬 Fliggy", url: "https://www.fliggy.com" },
      { name: "攜程 Ctrip", url: "https://www.ctrip.com" },
      { name: "同程旅行", url: "https://www.ly.com" },
      { name: "Trip.com", url: "https://www.trip.com" },
    ],
  },
  {
    cat: "火車票（依國家／地區官網通常最便宜）",
    items: [
      { name: "法國 SNCF Connect", url: "https://www.sncf-connect.com" },
      { name: "義大利 Trenitalia", url: "https://www.trenitalia.com" },
      { name: "義大利 Italo", url: "https://www.italotreno.com" },
      { name: "跨國比價／訂票 Trainline", url: "https://www.thetrainline.com" },
      { name: "跨國比價 Omio", url: "https://www.omio.com" },
    ],
  },
  {
    cat: "景點門票／預約（建議先查官網，通常免手續費）",
    items: [
      { name: "GetYourGuide", url: "https://www.getyourguide.com" },
      { name: "Tiqets", url: "https://www.tiqets.com" },
      { name: "Klook", url: "https://www.klook.com" },
    ],
  },
  {
    cat: "住宿比價",
    items: [
      { name: "Booking.com", url: "https://www.booking.com" },
      { name: "Agoda", url: "https://www.agoda.com" },
      { name: "Hostelworld（背包客青旅首選）", url: "https://www.hostelworld.com" },
      { name: "Hostelling International", url: "https://www.hihostels.com" },
      { name: "じゃらん Jalan（日本）", url: "https://www.jalan.net" },
      { name: "楽天トラベル 樂天旅遊（日本）", url: "https://travel.rakuten.co.jp" },
    ],
  },
  {
    cat: "地圖／交通規劃",
    items: [
      { name: "Google 地圖", url: "https://maps.google.com" },
      { name: "Rome2Rio（跨國多種交通比較）", url: "https://www.rome2rio.com" },
    ],
  },
];

const uid = () => Math.random().toString(36).slice(2, 10);
const STORAGE_KEY = "waypoint-trip-v1"; // legacy single-trip key (migrated on first load)
const INDEX_KEY = "waypoint-trips-index";
const ACTIVE_KEY = "waypoint-active-trip";
const tripKey = (id) => `waypoint-trip-${id}`;

function loadIndex() {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) { return []; }
}
function saveIndex(list) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(list)); } catch (e) {}
}
function loadTripData(id) {
  try {
    const raw = localStorage.getItem(tripKey(id));
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function saveTripData(id, data) {
  try { localStorage.setItem(tripKey(id), JSON.stringify(data)); } catch (e) {}
}
function deleteTripData(id) {
  try { localStorage.removeItem(tripKey(id)); } catch (e) {}
}
function indexEntryFrom(id, data) {
  return {
    id,
    name: (data.trip && data.trip.name) || "未命名旅程",
    destination: (data.trip && data.trip.destination) || "",
    startDate: (data.trip && data.trip.startDate) || "",
    endDate: (data.trip && data.trip.endDate) || "",
    updatedAt: Date.now(),
  };
}

const emptyTrip = () => ({
  name: "",
  destination: "",
  intro: "",
  startDate: "",
  endDate: "",
});

const emptyDay = (date) => ({ id: uid(), date, weather: "", items: [] });

/* ---------------------------------------------------------
   小元件
--------------------------------------------------------- */
function Field({ label, children }) {
  return (
    <label style={{ display: "block", marginBottom: 14 }}>
      <span style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: 1, color: C.inkSoft, textTransform: "uppercase" }}>
        {label}
      </span>
      <div style={{ marginTop: 6 }}>{children}</div>
    </label>
  );
}

const inputStyle = {
  width: "100%",
  background: C.card,
  border: `1px solid ${C.line}`,
  borderRadius: 8,
  padding: "10px 12px",
  fontFamily: FONT_BODY,
  fontSize: 14,
  color: C.ink,
  outline: "none",
  boxSizing: "border-box",
};

function TextInput(props) {
  return <input {...props} style={{ ...inputStyle, ...(props.style || {}) }} />;
}
function TextArea(props) {
  return <textarea {...props} style={{ ...inputStyle, resize: "vertical", minHeight: 64, ...(props.style || {}) }} />;
}

function Btn({ children, onClick, kind = "primary", style, disabled }) {
  const base = {
    fontFamily: FONT_BODY,
    fontWeight: 600,
    fontSize: 13,
    padding: "9px 16px",
    borderRadius: 8,
    border: "none",
    cursor: disabled ? "default" : "pointer",
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    opacity: disabled ? 0.5 : 1,
  };
  const kinds = {
    primary: { background: C.trail, color: "#fff" },
    ghost: { background: "transparent", color: C.trailDeep, border: `1px solid ${C.line}` },
    danger: { background: "transparent", color: C.coral },
  };
  return (
    <button onClick={disabled ? undefined : onClick} style={{ ...base, ...kinds[kind], ...style }} disabled={disabled}>
      {children}
    </button>
  );
}

function fmtDate(d) {
  if (!d) return "";
  const dt = new Date(d + "T00:00:00");
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString("zh-TW", { month: "long", day: "numeric", weekday: "short" });
}

function mapsSearchUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function mapsDirectionsUrl(stops) {
  const valid = stops.map((s) => (s || "").trim()).filter(Boolean);
  if (!valid.length) return null;
  if (valid.length === 1) return mapsSearchUrl(valid[0]);
  const origin = encodeURIComponent(valid[0]);
  const destination = encodeURIComponent(valid[valid.length - 1]);
  const mid = valid.slice(1, -1);
  let url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=transit`;
  if (mid.length) url += `&waypoints=${mid.map(encodeURIComponent).join("|")}`;
  return url;
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d)) return null;
  return Math.round((d - today) / 86400000);
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildExportText(trip, days, budgetItems, totalCost) {
  const lines = [];
  lines.push(`${trip.name || "我的旅程"}`);
  lines.push(`${trip.destination || ""}`);
  if (trip.startDate && trip.endDate) lines.push(`${trip.startDate} — ${trip.endDate}`);
  if (trip.intro) lines.push(`\n${trip.intro}`);
  lines.push("\n========================================");
  days.forEach((d, i) => {
    lines.push(`\nDAY ${i + 1} · ${fmtDate(d.date)}${d.weather ? " · " + d.weather : ""}`);
    if (!d.items.length) { lines.push("（尚未安排）"); return; }
    d.items.forEach((it) => {
      const meta = TYPE_META[it.type] || TYPE_META.其他;
      lines.push(`  ${it.time || "--:--"}${it.endTime ? "–" + it.endTime : ""} [${meta.label}] ${it.title}${it.location ? "（" + it.location + "）" : ""}`);
      if (it.isTrail && (it.trailDistance || it.trailElevation)) lines.push(`      步道：${it.trailDistance || "?"}km ↑${it.trailElevation || "?"}m ${it.trailDuration || ""}`);
      if (it.note) lines.push(`      備註：${it.note}`);
      if (it.cost) lines.push(`      花費：$${it.cost}`);
      if (it.bookingStatus === "未訂") lines.push(`      ⚠ 尚未訂票${it.bookingDeadline ? "，期限 " + it.bookingDeadline : ""}${it.bookingLink ? " " + it.bookingLink : ""}`);
      if (it.transitMinutes) lines.push(`      → 下一站：${it.transitMode || "移動"} ${it.transitMinutes} 分鐘`);
    });
  });
  lines.push("\n========================================");
  lines.push(`\n預估總花費：$${totalCost.toLocaleString()}`);
  budgetItems.forEach((b) => lines.push(`  ${b.category}：預算 $${b.planned || 0} / 實付 $${b.actual || 0}`));
  return lines.join("\n");
}

const CLAUDE_KEY_STORAGE = "waypoint-anthropic-key";

async function callClaudeAPI(apiKey, system, userText) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 4000,
      system,
      messages: [{ role: "user", content: userText }],
    }),
  });
  if (!res.ok) {
    let msg = `API 錯誤（${res.status}）`;
    try { const j = await res.json(); if (j && j.error && j.error.message) msg += `：${j.error.message}`; } catch (e) {}
    throw new Error(msg);
  }
  const data = await res.json();
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
}

function extractJSON(text) {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("AI 回覆裡找不到 JSON 內容，請再試一次");
  return JSON.parse(match[0]);
}

const PARSE_SYSTEM = `你是旅行行程整理助手。使用者會貼上一段可能雜亂的行程文字（可能是別人分享的攻略、部落格、聊天紀錄）。
請把內容轉換成以下 JSON 結構，只回傳 JSON 本身，不要任何說明文字、不要 markdown code fence：
{
  "trip": {"name":"","destination":"","intro":"","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD"},
  "days": [{"date":"YYYY-MM-DD","weather":"","items":[{"time":"HH:MM","endTime":"","type":"交通|住宿|餐飲|景點|票務|其他","title":"","location":"","note":"","cost":""}]}]
}
如果沒有明確年份，假設是西元2026年。如果只知道第幾天沒有明確日期，用連續日期推算。地點盡量填寫完整地名方便地圖搜尋，type 只能用給定的六種之一。`;

const SUGGEST_SYSTEM = `你是專業旅遊規劃顧問。使用者會給你目前規劃好的行程摘要，請用繁體中文條列式給出實用建議，包含：
1. 節奏是否太趕或太鬆
2. 有沒有明顯缺漏（餐飲空窗、交通銜接不順、需要提前預約卻還沒訂的項目）
3. 值得加入的行程或替代方案
回答簡潔具體，不要重複列出使用者已經寫的內容。`;

function toLocalDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayList(start, end) {
  if (!start || !end) return [];
  const out = [];
  let cur = new Date(start + "T00:00:00");
  const last = new Date(end + "T00:00:00");
  if (isNaN(cur) || isNaN(last) || cur > last) return [];
  while (cur <= last) {
    out.push(toLocalDateStr(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

/* ---------------------------------------------------------
   已整理好的行程範本（依使用者提供的截圖內容整理）
--------------------------------------------------------- */
function mkItem(o) {
  return {
    id: uid(), time: "", endTime: "", type: "其他", title: "", location: "", note: "", cost: "",
    transitMode: "", transitMinutes: "", isTrail: false, trailDistance: "", trailElevation: "", trailDuration: "",
    bookingStatus: "免訂", bookingDeadline: "", bookingLink: "",
    ...o,
  };
}

function buildTripTemplate() {
  const DAY_ITEMS = {
    "2026-08-27": [
      mkItem({ time: "18:00", type: "交通", title: "AC24　KIX → YVR", location: "大阪關西機場 → 溫哥華國際機場", note: "波音789，飛行約9小時，當地時間11:35抵達", bookingStatus: "已訂" }),
    ],
    "2026-08-30": [
      mkItem({ time: "19:30", type: "交通", title: "AC226　YVR → YYC", location: "溫哥華國際機場 → 卡爾加里國際機場", note: "A321，訂單9560103239301(飛豬)，行李23kg+隨身，22:00抵達", bookingStatus: "已訂" }),
    ],
    "2026-08-31": [], "2026-09-01": [], "2026-09-02": [], "2026-09-03": [],
    "2026-09-04": [
      mkItem({ time: "07:00", type: "交通", title: "WS620　YYC → YYZ 多倫多T3", location: "卡爾加里國際機場 → 多倫多皮爾遜國際機場T3", note: "西捷航空737-800，含1件托運23kg，總價1499(微信同城)，12:55抵達", bookingStatus: "已訂" }),
    ],
    "2026-09-05": [],
    "2026-09-06": [
      mkItem({ time: "18:10", type: "交通", title: "DL5380　Buffalo → New York", location: "Buffalo Niagara Intl → LaGuardia Airport C", note: "Delta Air Lines／Endeavor Air 代碼共享，trip 935，含23kg行李，19:39抵達", bookingStatus: "已訂" }),
    ],
    "2026-09-07": [], "2026-09-08": [],
    "2026-09-09": [
      mkItem({ time: "16:15", type: "交通", title: "LX017　JFK → ZRH", location: "紐約甘迺迪機場T1 → 蘇黎世機場", note: "瑞士航空，中轉2h40m，機上過夜，隔日6:10抵達", bookingStatus: "已訂" }),
    ],
    "2026-09-10": [
      mkItem({ time: "08:50", type: "交通", title: "LX564　ZRH → NCE", location: "蘇黎世機場T1 → 尼斯蔚藍海岸機場T1", note: "瑞士航空(飛豬訂)，JFK→ZRH→NCE轉機航班，含行李23kg直達，支付寶訂購，10:00抵達", bookingStatus: "已訂" }),
      mkItem({ time: "15:00", endTime: "16:30", type: "景點", title: "薩萊亞市集探店", location: "Cours Saleya, Nice", note: "推薦 Socca 鷹嘴豆煎餅、Pan Bagnat 三明治，外帶拿去海邊吃" }),
      mkItem({ time: "16:30", endTime: "18:00", type: "景點", title: "英國人步行道 Promenade des Anglais", location: "Nice", note: "找標誌性藍色躺椅(Chaises Bleues)坐下，適合畫畫發呆看海" }),
      mkItem({ time: "18:00", endTime: "19:30", type: "景點", title: "城堡山日落 Colline du Château", location: "Nice", note: "搭免費電梯(Ascenseur du Château)上山，360度俯瞰老城與天使灣" }),
      mkItem({ time: "19:30", endTime: "21:00", type: "餐飲", title: "老城浪漫晚餐", location: "Nice 老城", note: "推薦老店 Chez Rene Socca" }),
      mkItem({ time: "21:00", type: "住宿", title: "Check-in Antares Hostel", location: "5 Avenue Thiers, 06000 Nice", note: "電話+33 4 93 88 22 87，Booking Ref 618-577028302，8人間女生宿舍，Free Cancellation，3點進10點出，城市稅€1/晚", cost: "135", bookingStatus: "已訂" }),
    ],
    "2026-09-11": [
      mkItem({ time: "08:00", endTime: "08:30", type: "交通", title: "前往 Vauban 公車站", location: "Nice", note: "步行或搭 Tram L1 至 Vauban 站，約8分鐘" }),
      mkItem({ time: "08:30", endTime: "09:00", type: "交通", title: "尼斯 → Eze", note: "82路公車，約30分，€1.70(卡)/€2.50(現金)", transitMode: "82路公車", transitMinutes: "30", cost: "2.5" }),
      mkItem({ time: "09:00", endTime: "11:30", type: "景點", title: "Eze 懸崖小鎮＋山頂植物園", location: "Eze", note: "Jardin Exotique 門票€8，建議自動售票機先買避排隊；途經 Fragonard 香水工坊免費參觀；山頂植物園居高臨下，適合坐下畫畫", cost: "8", isTrail: true, trailDuration: "山城漫遊約2.5小時" }),
      mkItem({ time: "11:30", endTime: "12:00", type: "交通", title: "Eze → Monaco", note: "602路公車，同站直接延伸不用換站，20–30分，現金€2.50（Zou跨境線，不通尼斯市內卡）", transitMode: "602路公車", transitMinutes: "25", cost: "2.5" }),
      mkItem({ time: "12:00", endTime: "14:30", type: "餐飲", title: "摩納哥老城與貴婦下午茶", location: "Monaco", note: "午餐老城露台餐廳人均€20–25；13:30步行至賭場外觀，附近露天咖啡廳下午茶", cost: "22" }),
      mkItem({ time: "14:30", endTime: "15:00", type: "交通", title: "Monaco → Menton", note: "TER火車，約15分，車資約€3(App或現場買)", transitMode: "TER火車", transitMinutes: "15", cost: "3" }),
      mkItem({ time: "15:00", endTime: "18:00", type: "景點", title: "芒通老城與海灘漫步", location: "Menton", note: "Musée Jean Cocteau–Le Bastion 考克多美術館門票€8(現場買)；Plage des Sablettes沙灘踩水，逛老城檸檬製品店", cost: "8" }),
      mkItem({ time: "18:30", endTime: "19:15", type: "交通", title: "Menton → 尼斯海港", note: "TER火車，35–45分，車資約€5", transitMode: "TER火車", transitMinutes: "40", cost: "5" }),
      mkItem({ time: "19:15", endTime: "20:30", type: "景點", title: "尼斯岩石港【岩石畫】", location: "Nice", note: "Le Plongeoir 懸崖餐廳旁觀景台，坐岩石長椅聽海畫地中海跳水台剪影" }),
      mkItem({ time: "20:30", endTime: "21:30", type: "餐飲", title: "老城廣場甜點收尾", location: "Nice 老城", note: "傳奇冰淇淋店 Fenocchio Ice Cream，挑戰薰衣草味(Lavande)或仙人掌味(Cactus)" }),
    ],
    "2026-09-12": [
      mkItem({ time: "08:30", endTime: "09:00", type: "交通", title: "尼斯 → Cagnes-sur-Mer", note: "TER火車，15分，€3，每15分一班", transitMode: "TER火車", transitMinutes: "15", cost: "3" }),
      mkItem({ time: "09:00", endTime: "09:30", type: "交通", title: "Cagnes-sur-Mer → St Paul de Vence", note: "655路公車上山，15–20分，上車告訴司機到 St Paul-Village 站，現場買票€2.50", transitMode: "655路公車", transitMinutes: "18", cost: "2.5" }),
      mkItem({ time: "09:30", endTime: "12:30", type: "景點", title: "梅格基金會與聖保羅老城漫步", location: "St Paul de Vence", note: "Fondation Maeght梅格基金會美術館門票€18（建議提前官網訂）；漫步石板巷弄，免費參觀夏卡爾墓地；山城咖啡館露台適合畫畫", cost: "18", bookingStatus: "未訂", bookingDeadline: "" }),
      mkItem({ time: "12:30", endTime: "13:30", type: "交通", title: "聖保羅山城 → Antibes", note: "655路公車下山回 Cagnes-sur-Mer(€2.50)，無縫轉乘火車前往 Antibes(約10分，€3)", cost: "5.5" }),
      mkItem({ time: "13:30", endTime: "16:30", type: "餐飲", title: "安提布海鮮午餐＋畢卡索美術館", location: "Antibes", note: "老城海鮮小酒館，馬賽魚湯(Bouillabaisse)或烤海鱸魚，人均約€25–30；14:30參觀臨海的 Musée Picasso畢卡索博物館，門票€8", cost: "33", bookingStatus: "未訂" }),
      mkItem({ time: "16:30", endTime: "17:30", type: "景點", title: "老城牆下的沙灘放空", location: "Antibes", note: "安靜精緻的 Plage de la Gravette 沙灘，下水踩水發呆" }),
      mkItem({ time: "17:30", endTime: "18:00", type: "交通", title: "Antibes → 返回尼斯山丘", note: "TER火車回尼斯，約30分，€5，抵達後轉15路市區公車往西米埃茲山丘(Cimiez)", cost: "5" }),
      mkItem({ time: "18:00", endTime: "19:30", type: "景點", title: "尼斯山丘【橄欖園畫】", location: "Cimiez, Nice", note: "外觀山丘上的馬諦斯美術館(Musée Matisse)，走到隔壁的西米埃茲修道院花園(Monastère de Cimiez)，百年橄欖樹下最適合畫畫收尾" }),
      mkItem({ time: "19:30", type: "餐飲", title: "老城隨意覓食", location: "Nice 老城", note: "收拾行李，準備明日跨國前往義大利" }),
    ],
    "2026-09-13": [
      mkItem({ time: "09:00", endTime: "12:30", type: "其他", title: "尼斯最後的慵懶早晨", location: "Nice", note: "旅館睡到自然醒，退房並寄放行李；可去老城喝咖啡或最後去英國人步行道；11:30左右尼斯火車站附近午餐" }),
      mkItem({ time: "13:24", endTime: "14:18", type: "交通", title: "Nice Ville → Ventimiglia", note: "TER地區火車，已出票，訂位代碼 TE1RQK；14:18抵達義大利邊境站，有42分鐘轉乘時間，注意大螢幕找月台", bookingStatus: "已訂" }),
      mkItem({ time: "15:00", endTime: "21:39", type: "交通", title: "Ventimiglia → Genova → Pisa → Firenze SMN", note: "義大利國鐵，已出票，PIN CODE HUUR25，2次轉乘：①Ventimiglia→Genova Piazza Principe 車廂4/8A靠窗 ②Genova Piazza Principe→Pisa Centrale 車廂5/9A靠窗 ③Pisa Centrale→Firenze SMN 換乘區間車", bookingStatus: "已訂" }),
      mkItem({ time: "21:39", type: "住宿", title: "Check-in YellowSquare Florence", location: "19 Viale Francesco Redi, Santa Maria Novella, 50144 Florence", note: "電話+39 055 317718，4人女生宿舍，3進10出", bookingStatus: "已訂" }),
    ],
    "2026-09-14": [],
    "2026-09-15": [
      mkItem({ time: "12:00", endTime: "16:30", type: "交通", title: "Florence → Bolzano → Santa Cristina", note: "從 Florence 搭火車至 Bolzano，轉乘350號巴士前往多洛米蒂" }),
      mkItem({ time: "16:30", type: "住宿", title: "Check-in Santa Cristina・Garni Walter", note: "⚠️ 與 Dobbiaco 訂房記錄有衝突，請確認以此為準；辦理入住並在飯店領取 Val Gardena Guest Pass", bookingStatus: "未訂", bookingDeadline: "2026-06-15" }),
      mkItem({ time: "17:00", endTime: "18:30", type: "景點", title: "Santa Cristina 鎮上散步", note: "人潮比 Ortisei 少，氛圍寧靜，適合逛木雕小店與教堂" }),
      mkItem({ time: "18:30", type: "餐飲", title: "晚餐推薦 Restaurant La Posta", location: "Dursan 街, Santa Cristina", note: "傳統木屋餐廳，南蒂羅爾道地野味與義大利麵，鮮魚料理也很出色" }),
    ],
    "2026-09-16": [
      mkItem({ time: "08:00", endTime: "09:00", type: "交通", title: "接駁車／步行至 Col Raiser 纜車站", note: "搭纜車直達2,100m山頂站，來回€34", cost: "34" }),
      mkItem({ time: "09:00", endTime: "10:30", type: "景點", title: "健行：Col Raiser → Rifugio Firenze → Seceda 山脊", note: "先走 Trail 4（平緩下坡約20分）抵達 Rifugio Firenze 山屋，接著轉 Trail 1 直接上攻 Seceda 山脊(2,519m)", isTrail: true, trailElevation: "400", trailDuration: "約1.5小時" }),
      mkItem({ time: "10:30", endTime: "14:00", type: "景點", title: "Seceda 山脊漫步與拍攝", note: "在山脊草地休息野餐，下午13:00後光線開始順打在 Fermeda 山峰的峭壁上" }),
      mkItem({ time: "14:00", endTime: "16:30", type: "交通", title: "下山回 Col Raiser", note: "沿原路或走 Trail 4A 經 Troier Hütte 下山，搭纜車回鎮上" }),
      mkItem({ time: "17:00", type: "交通", title: "搭巴士去 Ortisei", note: "逛步行街，享受自由藝術氛圍" }),
    ],
    "2026-09-17": [
      mkItem({ time: "08:30", endTime: "09:30", type: "交通", title: "Ortisei → Alpe di Siusi 高原", note: "免費巴士到 Ortisei(10分)，走到 Mont Sëuc 纜車站，直接搭纜車上高原，來回約€41", cost: "41" }),
      mkItem({ time: "09:30", endTime: "14:00", type: "景點", title: "健行：Malga Sanon 經典環線", note: "出纜車站眼前 Sassolungo(長石山)視覺震撼，走 Trail 9 往下(野花遍佈適合拍照)，轉 Trail 6B 前往 Malga Sanon 山屋(拍照與午餐點)，沿 Trail 6 繞O型路線慢慢走回纜車站(平緩寬廣，極度放鬆)", isTrail: true, trailDuration: "約4.5小時" }),
      mkItem({ time: "14:30", endTime: "17:00", type: "交通", title: "纜車下山回 Ortisei", note: "喝杯咖啡，傍晚搭巴士回 Santa Cristina" }),
    ],
    "2026-09-18": [
      mkItem({ time: "09:00", type: "交通", title: "退房，搭350號巴士前往 Bolzano", note: "使用 Val Gardena Guest Pass，約1.5小時，免費" }),
      mkItem({ time: "11:00", type: "交通", title: "Bolzano → Milan", note: "轉乘義大利國鐵或 Italo，約2.5小時，中午左右抵達米蘭市區" }),
      mkItem({ time: "13:00", type: "住宿", title: "Check-in Combo Milano", location: "Ripa di Porta Ticinese 83, Navigli, 20143 Milan", note: "電話+39 02 3668 0930，6人女生宿舍，3進11出", bookingStatus: "已訂" }),
    ],
    "2026-09-19": [],
    "2026-09-20": [
      mkItem({ time: "13:10", type: "交通", title: "MU244　MXP → PVG", location: "米蘭馬爾彭薩機場T1 → 上海浦東機場T1", note: "中國東方航空(trip訂)，飛行11h50m，行李直達，隔日7:00抵達", bookingStatus: "已訂" }),
    ],
    "2026-09-21": [
      mkItem({ time: "17:25", type: "交通", title: "MU729　PVG → KIX", location: "上海浦東機場T1 → 大阪關西機場T1", note: "中國東方航空，2h35m，21:00抵達", bookingStatus: "已訂" }),
    ],
  };

  const DAY_WEATHER = {
    "2026-08-31": "⚠️ 待規劃：卡爾加里行程（8/31–9/3）",
    "2026-09-07": "⚠️ 待規劃：紐約行程",
    "2026-09-08": "⚠️ 待規劃：紐約行程",
    "2026-09-14": "⚠️ 待規劃：佛羅倫斯（大教堂／烏菲茲美術館／老橋？美術館建議提前訂票）",
    "2026-09-19": "⚠️ 待規劃：米蘭行程",
    "2026-09-21": "⚠️ 待規劃：抵達大阪後的後續行程",
  };

  const start = "2026-08-27", end = "2026-09-21";
  const days = dayList(start, end).map((date) => ({
    id: uid(), date, weather: DAY_WEATHER[date] || "", items: DAY_ITEMS[date] || [],
  }));

  const trip = {
    name: "南法・多洛米蒂・跨國長途旅行",
    destination: "加拿大 → 美國 → 瑞士 → 法國 → 義大利 → 中國 → 日本",
    intro: "從大阪出發，經溫哥華、卡爾加里、多倫多、紐約，飛往歐洲的南法蔚藍海岸與多洛米蒂山區，再經米蘭、上海回到大阪。",
    startDate: start, endDate: end,
  };

  const todos = [
    "確認多洛米蒂住宿：Dobbiaco（已取消）vs Santa Cristina Garni Walter，擇一並完成訂房",
    "安排卡爾加里行程（8/31–9/3）",
    "安排紐約行程（9/6–9/9）",
    "安排佛羅倫斯 9/14 行程，並提前訂美術館門票",
    "安排米蘭 9/19 行程",
    "確認 9/21 抵達大阪後的後續行程",
    "梅格基金會、畢卡索美術館門票建議提前上官網預訂",
    "瑞士航空 LX017／LX564 搭乘後2個月內到 ANA 官網登錄里程（會員號 4139886812）",
  ].map((text) => ({ id: uid(), text, done: false }));

  const budgetItems = [
    { id: uid(), category: "機票 AC24 KIX→YVR（日圓）", planned: "165030", actual: "165030" },
    { id: uid(), category: "機票 AC226 YVR→YYC（飛豬）", planned: "1142", actual: "1142" },
    { id: uid(), category: "機票 WS620 YYC→YYZ（微信同城）", planned: "1499", actual: "1499" },
    { id: uid(), category: "住宿 YellowSquare Florence（日圓）", planned: "25159", actual: "25159" },
    { id: uid(), category: "住宿 Combo Milano（日圓）", planned: "22083", actual: "22083" },
    { id: uid(), category: "火車 Ventimiglia→Firenze（日圓）", planned: "9465", actual: "9465" },
  ];

  return { trip, days, todos, budgetItems };
}

/* ---------------------------------------------------------
   主程式
--------------------------------------------------------- */
export default function TravelPlanner() {
  const [trip, setTrip] = useState(emptyTrip());
  const [days, setDays] = useState([]);
  const [todos, setTodos] = useState([]);
  const [budgetItems, setBudgetItems] = useState([]);
  const [tab, setTab] = useState("overview");
  const [selectedDayId, setSelectedDayId] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [activeTripId, setActiveTripId] = useState(null);
  const [tripsIndex, setTripsIndex] = useState([]);
  const [showSwitcher, setShowSwitcher] = useState(false);
  const saveTimer = useRef(null);

  // inject fonts
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap";
    document.head.appendChild(link);
    return () => document.head.removeChild(link);
  }, []);

  // load — supports multiple trips, migrates old single-trip data automatically
  useEffect(() => {
    try {
      let index = loadIndex();

      if (index.length === 0) {
        // 沒有任何多旅程索引 — 先看看有沒有舊版單一旅程資料可以搬過來
        const legacyRaw = localStorage.getItem(STORAGE_KEY);
        if (legacyRaw) {
          const legacyData = JSON.parse(legacyRaw);
          const id = uid();
          saveTripData(id, legacyData);
          index = [indexEntryFrom(id, legacyData)];
          saveIndex(index);
          localStorage.setItem(ACTIVE_KEY, id);
        } else {
          // 全新使用者 — 用已整理好的行程範本當作第一個旅程
          const t = buildTripTemplate();
          const id = uid();
          saveTripData(id, t);
          index = [indexEntryFrom(id, t)];
          saveIndex(index);
          localStorage.setItem(ACTIVE_KEY, id);
        }
      }

      const activeId = localStorage.getItem(ACTIVE_KEY) || (index[0] && index[0].id);
      const data = loadTripData(activeId) || buildTripTemplate();

      setTripsIndex(index);
      setActiveTripId(activeId);
      setTrip(data.trip || emptyTrip());
      setDays(data.days || []);
      setTodos(data.todos || []);
      setBudgetItems(data.budgetItems || []);
      if (data.days && data.days.length) setSelectedDayId(data.days[0].id);
    } catch (e) {
      console.error("load failed", e);
    }
    setLoaded(true);
  }, []);

  // save current trip (localStorage, debounced) + keep the trip switcher list up to date
  useEffect(() => {
    if (!loaded || !activeTripId) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      try {
        const data = { trip, days, todos, budgetItems };
        saveTripData(activeTripId, data);
        setTripsIndex((prev) => {
          const next = prev.map((e) => (e.id === activeTripId ? indexEntryFrom(activeTripId, data) : e));
          saveIndex(next);
          return next;
        });
      } catch (e) {
        console.error("save failed", e);
      }
    }, 300);
    return () => clearTimeout(saveTimer.current);
  }, [trip, days, todos, budgetItems, loaded, activeTripId]);

  // keep days in sync with date range
  const syncDays = useCallback((start, end) => {
    const wanted = dayList(start, end);
    setDays((prev) => {
      const byDate = Object.fromEntries(prev.map((d) => [d.date, d]));
      const next = wanted.map((date) => byDate[date] || emptyDay(date));
      return next;
    });
  }, []);

  useEffect(() => {
    if (trip.startDate && trip.endDate) syncDays(trip.startDate, trip.endDate);
  }, [trip.startDate, trip.endDate, syncDays]);

  useEffect(() => {
    if (days.length && !days.find((d) => d.id === selectedDayId)) {
      setSelectedDayId(days[0].id);
    }
  }, [days, selectedDayId]);

  const totalCost = days.reduce((s, d) => s + d.items.reduce((s2, it) => s2 + (Number(it.cost) || 0), 0), 0)
    + budgetItems.reduce((s, b) => s + (Number(b.actual || b.planned) || 0), 0);

  const doneTodos = todos.filter((t) => t.done).length;

  const hasTrail = days.some((d) => d.items.some((it) => it.isTrail));

  const loadTemplate = () => {
    const t = buildTripTemplate();
    setTrip(t.trip); setDays(t.days); setTodos(t.todos); setBudgetItems(t.budgetItems);
    if (t.days.length) setSelectedDayId(t.days[0].id);
  };

  const importJSON = (data) => {
    const id = uid();
    const imported = {
      trip: data.trip || emptyTrip(),
      days: data.days || [],
      todos: data.todos || [],
      budgetItems: data.budgetItems || [],
    };
    saveTripData(id, imported);
    const entry = indexEntryFrom(id, imported);
    setTripsIndex((prev) => {
      const next = [...prev, entry];
      saveIndex(next);
      return next;
    });
    switchToTrip(id);
  };

  const exportJSON = () => downloadText(`${trip.name || "trip"}-backup.json`, JSON.stringify({ trip, days, todos, budgetItems }, null, 2));

  const switchToTrip = (id) => {
    const data = loadTripData(id);
    if (!data) return;
    setActiveTripId(id);
    localStorage.setItem(ACTIVE_KEY, id);
    setTrip(data.trip || emptyTrip());
    setDays(data.days || []);
    setTodos(data.todos || []);
    setBudgetItems(data.budgetItems || []);
    setSelectedDayId(data.days && data.days.length ? data.days[0].id : null);
    setTab("overview");
    setShowSwitcher(false);
  };

  const createNewTrip = () => {
    const id = uid();
    const blank = { trip: emptyTrip(), days: [], todos: [], budgetItems: [] };
    saveTripData(id, blank);
    const entry = indexEntryFrom(id, blank);
    setTripsIndex((prev) => {
      const next = [...prev, entry];
      saveIndex(next);
      return next;
    });
    switchToTrip(id);
  };

  const deleteTrip = (id) => {
    deleteTripData(id);
    setTripsIndex((prev) => {
      const next = prev.filter((e) => e.id !== id);
      saveIndex(next);
      if (id === activeTripId) {
        if (next.length) {
          switchToTrip(next[0].id);
        } else {
          createNewTrip();
        }
      }
      return next;
    });
  };

  if (!loaded) {
    return (
      <div style={{ minHeight: 480, display: "flex", alignItems: "center", justifyContent: "center", background: C.paper, fontFamily: FONT_BODY, color: C.inkSoft }}>
        載入中…
      </div>
    );
  }

  return (
    <div style={{ background: C.paper, minHeight: 640, fontFamily: FONT_BODY, color: C.ink, paddingBottom: 76, position: "relative" }}>
      <TopoTexture />
      <Header trip={trip} days={days} onOpenSwitcher={() => setShowSwitcher(true)} tripCount={tripsIndex.length} />
      {showSwitcher && (
        <TripSwitcher
          trips={tripsIndex}
          activeTripId={activeTripId}
          onSwitch={switchToTrip}
          onNew={createNewTrip}
          onDelete={deleteTrip}
          onClose={() => setShowSwitcher(false)}
        />
      )}
      <div style={{ padding: "0 16px", maxWidth: 640, margin: "0 auto", position: "relative" }}>
        {tab === "overview" && (
          <OverviewTab
            trip={trip} setTrip={setTrip} days={days} totalCost={totalCost} doneTodos={doneTodos} todos={todos}
            hasTrail={hasTrail} budgetItems={budgetItems}
            onJumpToItem={(dayId) => { setSelectedDayId(dayId); setTab("itinerary"); }}
            onExport={() => downloadText(`${trip.name || "trip"}-行程總表.txt`, buildExportText(trip, days, budgetItems, totalCost))}
            onLoadTemplate={loadTemplate}
            onImportJSON={importJSON}
            onExportJSON={exportJSON}
          />
        )}
        {tab === "itinerary" && (
          <ItineraryTab days={days} setDays={setDays} selectedDayId={selectedDayId} setSelectedDayId={setSelectedDayId} />
        )}
        {tab === "todo" && <TodoTab todos={todos} setTodos={setTodos} />}
        {tab === "budget" && <BudgetTab days={days} budgetItems={budgetItems} setBudgetItems={setBudgetItems} />}
        {tab === "go" && (
          <GoTab days={days} selectedDayId={selectedDayId} setSelectedDayId={setSelectedDayId} setDays={setDays} />
        )}
        {tab === "resources" && <ResourcesTab />}
      </div>
      <BottomNav tab={tab} setTab={setTab} />
    </div>
  );
}

function TopoTexture() {
  return (
    <svg width="100%" height="180" style={{ position: "absolute", top: 0, left: 0, opacity: 0.35, pointerEvents: "none" }} preserveAspectRatio="none" viewBox="0 0 400 180">
      {[20, 45, 70, 95, 120, 145].map((y, i) => (
        <path key={i} d={`M0 ${y} Q 100 ${y - 18 - i * 3} 200 ${y} T 400 ${y}`} fill="none" stroke={C.line} strokeWidth="1" />
      ))}
    </svg>
  );
}

function Header({ trip, days, onOpenSwitcher, tripCount }) {
  return (
    <div style={{ padding: "28px 16px 18px", maxWidth: 640, margin: "0 auto", position: "relative" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: 2, color: C.trailDeep, textTransform: "uppercase", display: "flex", alignItems: "center", gap: 6 }}>
          <Compass size={13} /> Waypoint · 行者手記
        </div>
        <button onClick={onOpenSwitcher} style={{
          display: "flex", alignItems: "center", gap: 5, background: C.card, border: `1px solid ${C.line}`,
          borderRadius: 99, padding: "5px 10px", cursor: "pointer", color: C.trailDeep, fontSize: 11.5, fontWeight: 600, fontFamily: FONT_BODY,
        }}>
          <FolderOpen size={13} /> 我的旅程{tripCount ? `（${tripCount}）` : ""}
        </button>
      </div>
      <h1 style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 30, margin: "6px 0 2px", color: C.ink, lineHeight: 1.15 }}>
        {trip.name || "為你的旅程取個名字"}
      </h1>
      <div style={{ fontFamily: FONT_BODY, fontSize: 13, color: C.inkSoft }}>
        {trip.destination || "尚未設定目的地"}
        {trip.startDate && trip.endDate && (
          <span> · {fmtDate(trip.startDate)} — {fmtDate(trip.endDate)} · 共 {days.length} 天</span>
        )}
      </div>
    </div>
  );
}

function TripSwitcher({ trips, activeTripId, onSwitch, onNew, onDelete, onClose }) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const sorted = [...trips].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(32,48,42,0.4)", zIndex: 50,
      display: "flex", alignItems: "flex-end", justifyContent: "center",
    }} onClick={onClose}>
      <div
        style={{ background: C.paper, width: "100%", maxWidth: 640, maxHeight: "80vh", overflowY: "auto", borderRadius: "16px 16px 0 0", padding: 18 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <h2 style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 18, margin: 0 }}>我的旅程</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft }}><X size={18} /></button>
        </div>

        {sorted.map((t) => (
          <div key={t.id} style={{
            background: t.id === activeTripId ? "#EAF1EC" : C.card, border: `1px solid ${t.id === activeTripId ? C.trail : C.line}`,
            borderRadius: 10, padding: "12px 14px", marginBottom: 10,
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <button onClick={() => onSwitch(t.id)} style={{ flex: 1, textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.ink }}>{t.name || "未命名旅程"}{t.id === activeTripId ? "　·　目前使用中" : ""}</div>
                <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 3 }}>
                  {t.destination || "尚未設定目的地"}
                  {t.startDate && t.endDate && <span> · {t.startDate} — {t.endDate}</span>}
                </div>
              </button>
              <button onClick={() => setConfirmDeleteId(t.id === confirmDeleteId ? null : t.id)} style={{ background: "none", border: "none", cursor: "pointer", color: C.coral, flexShrink: 0 }}>
                <Trash2 size={16} />
              </button>
            </div>
            {confirmDeleteId === t.id && (
              <div style={{ marginTop: 10, background: "#FBEAE6", borderRadius: 8, padding: 10 }}>
                <div style={{ fontSize: 12, color: C.coral, marginBottom: 8 }}>刪除後無法復原，確定要刪除「{t.name || "未命名旅程"}」嗎？</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <Btn onClick={() => { onDelete(t.id); setConfirmDeleteId(null); }} style={{ flex: 1, justifyContent: "center", background: C.coral }}>確定刪除</Btn>
                  <Btn kind="ghost" onClick={() => setConfirmDeleteId(null)} style={{ flex: 1, justifyContent: "center" }}>取消</Btn>
                </div>
              </div>
            )}
          </div>
        ))}

        <Btn onClick={onNew} style={{ width: "100%", justifyContent: "center", marginTop: 6 }}>
          <Plus size={15} /> 新增一趟旅程
        </Btn>
      </div>
    </div>
  );
}

function BottomNav({ tab, setTab }) {
  const items = [
    { id: "overview", label: "總覽", icon: Home },
    { id: "itinerary", label: "行程", icon: Calendar },
    { id: "todo", label: "待辦", icon: ListChecks },
    { id: "budget", label: "預算", icon: PiggyBank },
    { id: "resources", label: "資源", icon: Link2 },
    { id: "go", label: "出發", icon: Rocket },
  ];
  return (
    <div style={{
      position: "fixed", bottom: 0, left: 0, right: 0, background: C.card,
      borderTop: `1px solid ${C.line}`, display: "flex", justifyContent: "space-around",
      padding: "8px 4px calc(8px + env(safe-area-inset-bottom))", maxWidth: 640, margin: "0 auto",
    }}>
      {items.map((it) => {
        const active = tab === it.id;
        const Icon = it.icon;
        return (
          <button key={it.id} onClick={() => setTab(it.id)} style={{
            background: "none", border: "none", cursor: "pointer", display: "flex", flexDirection: "column",
            alignItems: "center", gap: 2, color: active ? C.trail : C.inkSoft, padding: "4px 6px",
          }}>
            <Icon size={18} strokeWidth={active ? 2.4 : 1.8} />
            <span style={{ fontFamily: FONT_BODY, fontSize: 9.5, fontWeight: active ? 700 : 500 }}>{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function SectionTitle({ children, icon: Icon }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7, margin: "22px 0 12px" }}>
      {Icon && <Icon size={16} color={C.trailDeep} />}
      <h2 style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 17, color: C.ink, margin: 0 }}>{children}</h2>
    </div>
  );
}

function Card({ children, style }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 16, ...style }}>
      {children}
    </div>
  );
}

/* ---------------------------------------------------------
   總覽
--------------------------------------------------------- */
/* ---------------------------------------------------------
   快速匯入／匯出
--------------------------------------------------------- */
function ImportExportPanel({ onLoadTemplate, onImportJSON, onExportJSON }) {
  const [confirmLoad, setConfirmLoad] = useState(false);
  const [showPaste, setShowPaste] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  const doImport = () => {
    try {
      const data = JSON.parse(text);
      onImportJSON(data);
      setText(""); setError(""); setShowPaste(false);
    } catch (e) {
      setError("JSON 格式有誤，請確認貼上的內容是完整的匯出檔");
    }
  };

  return (
    <Card style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
        <ClipboardList size={15} color={C.trailDeep} />
        <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 15 }}>快速匯入</span>
      </div>
      <div style={{ fontSize: 11.5, color: C.inkSoft, marginBottom: 10, lineHeight: 1.5 }}>
        「載入範本」會覆蓋目前這趟旅程；「貼上 JSON 匯入」則會另外新增一趟旅程，不會動到目前的資料。
      </div>

      {!confirmLoad ? (
        <Btn kind="ghost" onClick={() => setConfirmLoad(true)} style={{ width: "100%", justifyContent: "center", marginBottom: 8 }}>
          <Sparkles size={13} /> 一鍵載入已整理好的行程範本（覆蓋目前旅程）
        </Btn>
      ) : (
        <div style={{ background: C.paperDeep, borderRadius: 8, padding: 10, marginBottom: 8 }}>
          <div style={{ fontSize: 12.5, marginBottom: 8, lineHeight: 1.5 }}>這會覆蓋目前這趟旅程的行程、待辦與預算資料，確定要載入嗎？</div>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn onClick={() => { onLoadTemplate(); setConfirmLoad(false); }} style={{ flex: 1, justifyContent: "center" }}>確定載入</Btn>
            <Btn kind="ghost" onClick={() => setConfirmLoad(false)} style={{ flex: 1, justifyContent: "center" }}>取消</Btn>
          </div>
        </div>
      )}

      <Btn kind="ghost" onClick={() => setShowPaste((s) => !s)} style={{ width: "100%", justifyContent: "center" }}>
        {showPaste ? "收起" : "貼上 JSON 匯入為新旅程"}
      </Btn>
      {showPaste && (
        <div style={{ marginTop: 8 }}>
          <TextArea value={text} onChange={(e) => setText(e.target.value)} placeholder="貼上先前「匯出 JSON 備份」的內容，會新增成一趟獨立的旅程" style={{ minHeight: 90, marginBottom: 8 }} />
          {error && <div style={{ color: C.coral, fontSize: 12, marginBottom: 8 }}>{error}</div>}
          <Btn onClick={doImport} style={{ width: "100%", justifyContent: "center" }}>解析並新增旅程</Btn>
        </div>
      )}

      <Btn kind="ghost" onClick={onExportJSON} style={{ width: "100%", justifyContent: "center", marginTop: 8 }}>
        <Download size={13} /> 匯出目前旅程的 JSON 備份
      </Btn>
    </Card>
  );
}

function AIImportPanel({ onImportJSON, trip, days, budgetItems, totalCost }) {
  const [apiKey, setApiKey] = useState(() => { try { return localStorage.getItem(CLAUDE_KEY_STORAGE) || ""; } catch (e) { return ""; } });
  const [showKey, setShowKey] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestError, setSuggestError] = useState("");

  const saveKey = (v) => { setApiKey(v); try { localStorage.setItem(CLAUDE_KEY_STORAGE, v); } catch (e) {} };

  const doParse = async () => {
    if (!apiKey.trim()) { setError("請先貼上你的 Anthropic API Key"); return; }
    if (!pasteText.trim()) { setError("請先貼上要整理的行程文字"); return; }
    setLoading(true); setError("");
    try {
      const text = await callClaudeAPI(apiKey.trim(), PARSE_SYSTEM, pasteText);
      const data = extractJSON(text);
      const withIds = {
        trip: { ...emptyTrip(), ...(data.trip || {}) },
        days: (data.days || []).map((d) => ({
          id: uid(), date: d.date, weather: d.weather || "",
          items: (d.items || []).map((it) => mkItem(it)),
        })),
        todos: [], budgetItems: [],
      };
      onImportJSON(withIds);
      setPasteText("");
    } catch (e) {
      setError(e.message || "解析失敗，請稍後再試");
    } finally {
      setLoading(false);
    }
  };

  const doSuggest = async () => {
    if (!apiKey.trim()) { setSuggestError("請先貼上你的 Anthropic API Key"); return; }
    setSuggestLoading(true); setSuggestError(""); setSuggestion("");
    try {
      const context = buildExportText(trip, days, budgetItems, totalCost);
      const text = await callClaudeAPI(apiKey.trim(), SUGGEST_SYSTEM, context);
      setSuggestion(text);
    } catch (e) {
      setSuggestError(e.message || "取得建議失敗");
    } finally {
      setSuggestLoading(false);
    }
  };

  return (
    <Card style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
        <Bot size={15} color={C.trailDeep} />
        <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 15 }}>AI 助手</span>
      </div>
      <div style={{ fontSize: 11.5, color: C.inkSoft, marginBottom: 10, lineHeight: 1.5 }}>
        需要你自己的 Anthropic API Key（到 <a href="https://console.anthropic.com" target="_blank" rel="noreferrer" style={{ color: C.trailDeep }}>console.anthropic.com</a> 申請）。Key 只存在這個瀏覽器裡，不會被寫進程式碼或上傳到 GitHub，但仍建議不要在公用電腦上使用這個功能。
      </div>

      <Field label="Anthropic API Key">
        <div style={{ display: "flex", gap: 6 }}>
          <TextInput type={showKey ? "text" : "password"} value={apiKey} onChange={(e) => saveKey(e.target.value)} placeholder="sk-ant-..." style={{ flex: 1 }} />
          <Btn kind="ghost" onClick={() => setShowKey((s) => !s)} style={{ flexShrink: 0 }}>{showKey ? "隱藏" : "顯示"}</Btn>
        </div>
      </Field>

      <Field label="貼上別人的行程／攻略文字，AI 幫你整理成新旅程">
        <TextArea value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="貼上部落格文章、聊天紀錄、任何行程相關文字…" style={{ minHeight: 100 }} />
      </Field>
      {error && <div style={{ color: C.coral, fontSize: 12, marginBottom: 8 }}>{error}</div>}
      <Btn onClick={doParse} disabled={loading} style={{ width: "100%", justifyContent: "center", marginBottom: 14 }}>
        {loading ? "AI 整理中…" : <><Sparkles size={13} /> AI 解析並建立新旅程</>}
      </Btn>

      <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
        <Btn kind="ghost" onClick={doSuggest} disabled={suggestLoading} style={{ width: "100%", justifyContent: "center" }}>
          {suggestLoading ? "AI 分析中…" : "請 AI 幫我看看目前這趟旅程，給建議"}
        </Btn>
        {suggestError && <div style={{ color: C.coral, fontSize: 12, marginTop: 8 }}>{suggestError}</div>}
        {suggestion && (
          <div style={{ marginTop: 10, background: C.paperDeep, borderRadius: 8, padding: 12, fontSize: 12.5, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
            {suggestion}
          </div>
        )}
      </div>
    </Card>
  );
}

function OverviewTab({ trip, setTrip, days, totalCost, doneTodos, todos, hasTrail, budgetItems, onJumpToItem, onExport, onLoadTemplate, onImportJSON, onExportJSON }) {
  const set = (k) => (e) => setTrip({ ...trip, [k]: e.target.value });

  const reminders = [];
  const allItems = days.flatMap((d) => d.items);
  if (allItems.some((i) => i.type === "交通")) reminders.push("有跨點交通安排 — 出發前再核對一次班次與月台／航廈");
  if (allItems.some((i) => i.type === "票務")) reminders.push("有預訂票券 — 記得把電子票截圖存進手機相簿");
  if (hasTrail) reminders.push("行程中有戶外／健行路段 — 留意天氣與日落時間，備妥水與保暖衣物");
  if (allItems.some((i) => i.type === "住宿")) reminders.push("確認每晚住宿的入住方式（自助 check-in／需櫃檯）");
  if (!reminders.length) reminders.push("開始在「行程」分頁加入你的第一站，這裡會依內容給你提醒");

  const unbooked = days.flatMap((d) => d.items
    .filter((it) => it.bookingStatus === "未訂")
    .map((it) => ({ ...it, dayId: d.id, dayLabel: fmtDate(d.date) })))
    .sort((a, b) => {
      const da = daysUntil(a.bookingDeadline); const db = daysUntil(b.bookingDeadline);
      if (da == null) return 1; if (db == null) return -1; return da - db;
    });

  return (
    <div>
      <ImportExportPanel onLoadTemplate={onLoadTemplate} onImportJSON={onImportJSON} onExportJSON={onExportJSON} />
      <AIImportPanel onImportJSON={onImportJSON} trip={trip} days={days} budgetItems={budgetItems} totalCost={totalCost} />

      {unbooked.length > 0 && (
        <>
          <SectionTitle icon={BookMarked}>待訂票提醒</SectionTitle>
          <div style={{ marginBottom: 4 }}>
            {unbooked.map((it) => {
              const dleft = daysUntil(it.bookingDeadline);
              const urgent = dleft !== null && dleft <= 7;
              return (
                <button key={it.id} onClick={() => onJumpToItem(it.dayId)} style={{
                  display: "block", width: "100%", textAlign: "left", background: urgent ? "#FBEAE6" : C.card,
                  border: `1px solid ${urgent ? C.coral : C.line}`, borderRadius: 10, padding: "10px 12px", marginBottom: 8, cursor: "pointer",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {urgent ? <AlertTriangle size={13} color={C.coral} /> : <BookMarked size={13} color={C.amber} />}
                    <span style={{ fontSize: 13.5, fontWeight: 600, color: C.ink }}>{it.title}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: urgent ? C.coral : C.inkSoft, marginTop: 3, fontFamily: FONT_MONO }}>
                    {it.dayLabel}{it.bookingDeadline ? ` · 期限 ${it.bookingDeadline}${dleft !== null ? `（${dleft >= 0 ? dleft + " 天內" : "已逾期"}）` : ""}` : " · 尚未設定期限"}
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      <SectionTitle icon={Info}>基本資訊</SectionTitle>
      <Card>
        <Field label="旅程名稱">
          <TextInput value={trip.name} onChange={set("name")} placeholder="例如：京都賞楓五日" />
        </Field>
        <Field label="目的地">
          <TextInput value={trip.destination} onChange={set("destination")} placeholder="例如：日本・京都" />
        </Field>
        <div style={{ display: "flex", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <Field label="出發日"><TextInput type="date" value={trip.startDate} onChange={set("startDate")} /></Field>
          </div>
          <div style={{ flex: 1 }}>
            <Field label="結束日"><TextInput type="date" value={trip.endDate} onChange={set("endDate")} /></Field>
          </div>
        </div>
        <Field label="簡單介紹">
          <TextArea value={trip.intro} onChange={set("intro")} placeholder="這趟旅程的主題、想達成的事、同行的人…" />
        </Field>
      </Card>

      <SectionTitle icon={Sparkles}>目前進度</SectionTitle>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
        <StatCard label="天數" value={days.length} />
        <StatCard label="待辦完成" value={`${doneTodos}/${todos.length}`} />
        <StatCard label="預估花費" value={`$${totalCost.toLocaleString()}`} />
      </div>

      <SectionTitle icon={AlertCircle}>行前提醒</SectionTitle>
      <Card style={{ background: C.paperDeep, border: `1px dashed ${C.line}` }}>
        {reminders.map((r, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: i === reminders.length - 1 ? 0 : 10 }}>
            <div style={{ width: 5, height: 5, borderRadius: 99, background: C.amber, marginTop: 7, flexShrink: 0 }} />
            <span style={{ fontSize: 13.5, lineHeight: 1.5, color: C.ink }}>{r}</span>
          </div>
        ))}
      </Card>

      <Btn onClick={onExport} kind="ghost" style={{ marginTop: 16, width: "100%", justifyContent: "center" }}>
        <Download size={14} /> 匯出行程總表（旅途中可離線查看）
      </Btn>
    </div>
  );
}

function StatCard({ label, value }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 10, padding: "12px 8px", textAlign: "center" }}>
      <div style={{ fontFamily: FONT_MONO, fontSize: 19, fontWeight: 600, color: C.trailDeep }}>{value}</div>
      <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 2 }}>{label}</div>
    </div>
  );
}

/* ---------------------------------------------------------
   行程（規劃）
--------------------------------------------------------- */
function DayPills({ days, selectedDayId, setSelectedDayId }) {
  if (!days.length) return null;
  return (
    <div style={{ display: "flex", gap: 8, overflowX: "auto", padding: "4px 0 14px", WebkitOverflowScrolling: "touch" }}>
      {days.map((d, i) => {
        const active = d.id === selectedDayId;
        return (
          <button key={d.id} onClick={() => setSelectedDayId(d.id)} style={{
            flexShrink: 0, border: `1px solid ${active ? C.trail : C.line}`,
            background: active ? C.trail : C.card, color: active ? "#fff" : C.ink,
            borderRadius: 10, padding: "8px 12px", cursor: "pointer", textAlign: "left", minWidth: 74,
          }}>
            <div style={{ fontFamily: FONT_MONO, fontSize: 10, opacity: 0.8 }}>DAY {i + 1}</div>
            <div style={{ fontSize: 12.5, fontWeight: 600, marginTop: 1 }}>{fmtDate(d.date)}</div>
          </button>
        );
      })}
    </div>
  );
}

function ItineraryTab({ days, setDays, selectedDayId, setSelectedDayId }) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [view, setView] = useState("list");
  const day = days.find((d) => d.id === selectedDayId);
  const formRef = useRef(null);

  useEffect(() => {
    if ((adding || editingId) && formRef.current) {
      formRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [adding, editingId]);

  const updateDay = (patch) => setDays(days.map((d) => (d.id === selectedDayId ? { ...d, ...patch } : d)));

  const upsertItem = (item) => {
    const items = day.items.some((i) => i.id === item.id)
      ? day.items.map((i) => (i.id === item.id ? item : i))
      : [...day.items, item];
    items.sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    updateDay({ items });
    setAdding(false);
    setEditingId(null);
  };

  const removeItem = (id) => updateDay({ items: day.items.filter((i) => i.id !== id) });

  if (!days.length) {
    return (
      <div>
        <SectionTitle icon={Calendar}>行程</SectionTitle>
        <Card><span style={{ color: C.inkSoft, fontSize: 13.5 }}>先到「總覽」設定出發日與結束日，這裡會自動幫你建立每一天。</span></Card>
      </div>
    );
  }

  return (
    <div>
      <SectionTitle icon={Calendar}>行程</SectionTitle>
      <DayPills days={days} selectedDayId={selectedDayId} setSelectedDayId={setSelectedDayId} />
      {day && (
        <>
          <Card style={{ marginBottom: 14, display: "flex", gap: 10, alignItems: "center" }}>
            <Sun size={16} color={C.amber} />
            <TextInput
              placeholder="這天的天氣／備註（選填）"
              value={day.weather}
              onChange={(e) => updateDay({ weather: e.target.value })}
              style={{ border: "none", padding: "2px 0", background: "transparent" }}
            />
          </Card>

          {day.items.length > 0 && (
            <>
              <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                <button onClick={() => setView("list")} style={{
                  flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, padding: "7px 0",
                  borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
                  border: `1px solid ${view === "list" ? C.trail : C.line}`,
                  background: view === "list" ? C.trail : "transparent", color: view === "list" ? "#fff" : C.inkSoft,
                }}><ListIcon size={13} /> 列表</button>
                <button onClick={() => setView("map")} style={{
                  flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, padding: "7px 0",
                  borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
                  border: `1px solid ${view === "map" ? C.trail : C.line}`,
                  background: view === "map" ? C.trail : "transparent", color: view === "map" ? "#fff" : C.inkSoft,
                }}><MapIcon size={13} /> 地圖</button>
              </div>
              {day.items.some((i) => i.location) && (
                <a
                  href={mapsDirectionsUrl(day.items.map((i) => i.location))}
                  target="_blank" rel="noreferrer"
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                    textDecoration: "none", fontSize: 12.5, fontWeight: 600, color: C.trailDeep,
                    border: `1px solid ${C.trail}55`, borderRadius: 8, padding: "8px 0", marginBottom: 14, background: "#EAF1EC",
                  }}
                >
                  <Navigation size={13} /> 在 Google 地圖開啟今日路線（實際路況導航）
                </a>
              )}
              {view === "map" ? (
                <DayMap items={day.items} />
              ) : (
                <RouteLine
                  items={day.items}
                  onEdit={(id) => setEditingId(id)}
                  onDelete={removeItem}
                  editable
                />
              )}
            </>
          )}

          {(adding || editingId) ? (
            <div ref={formRef}>
              <ItemForm
                initial={editingId ? day.items.find((i) => i.id === editingId) : null}
                onCancel={() => { setAdding(false); setEditingId(null); }}
                onSave={upsertItem}
              />
            </div>
          ) : (
            <Btn onClick={() => setAdding(true)} style={{ marginTop: 4, width: "100%", justifyContent: "center" }}>
              <Plus size={15} /> 新增一站
            </Btn>
          )}
        </>
      )}
    </div>
  );
}

function RouteLine({ items, onEdit, onDelete, editable, checked, onToggleCheck }) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  return (
    <div style={{ position: "relative", paddingLeft: 6 }}>
      <div style={{ position: "absolute", left: 21, top: 10, bottom: 10, width: 2, background: `repeating-linear-gradient(${C.line}, ${C.line} 4px, transparent 4px, transparent 8px)` }} />
      {items.map((item, idx) => {
        const meta = TYPE_META[item.type] || TYPE_META.其他;
        const Icon = meta.icon;
        return (
          <div key={item.id}>
            <div style={{ display: "flex", gap: 12, marginBottom: 4, position: "relative" }}>
              <div style={{
                width: 32, height: 32, borderRadius: 99, background: C.card, border: `2px solid ${meta.color}`,
                display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, zIndex: 1,
                cursor: onToggleCheck ? "pointer" : "default",
              }} onClick={onToggleCheck ? () => onToggleCheck(item.id) : undefined}>
                {onToggleCheck ? (
                  checked && checked[item.id] ? <CheckSquare size={15} color={meta.color} /> : <Icon size={15} color={meta.color} />
                ) : <Icon size={15} color={meta.color} />}
              </div>
              <div style={{ flex: 1, paddingBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontFamily: FONT_MONO, fontSize: 13, fontWeight: 600, color: C.trailDeep }}>
                    {item.time || "--:--"}{item.endTime ? `–${item.endTime}` : ""}
                  </span>
                  <span style={{ fontSize: 10.5, fontFamily: FONT_MONO, color: meta.color, border: `1px solid ${meta.color}`, borderRadius: 5, padding: "1px 5px" }}>
                    {meta.label}
                  </span>
                  {editable && (
                    <span style={{ marginLeft: "auto", display: "flex", gap: 10 }}>
                      <button onClick={() => onEdit(item.id)} title="編輯" style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft, display: "flex", padding: 2 }}>
                        <Edit2 size={13} />
                      </button>
                      <button onClick={() => setConfirmDeleteId(item.id)} title="刪除" style={{ background: "none", border: "none", cursor: "pointer", color: C.coral, display: "flex", padding: 2 }}>
                        <Trash2 size={13} />
                      </button>
                    </span>
                  )}
                </div>
                <div style={{
                  fontSize: 15, fontWeight: 600, marginTop: 3, color: C.ink,
                  textDecoration: checked && checked[item.id] ? "line-through" : "none",
                  opacity: checked && checked[item.id] ? 0.5 : 1,
                }}>{item.title}</div>
                {item.location && (
                  <div style={{ fontSize: 12.5, color: C.inkSoft, display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                    <MapPin size={11} /> {item.location}
                    <a href={mapsSearchUrl(item.location)} target="_blank" rel="noreferrer" style={{ color: C.trailDeep, display: "flex", alignItems: "center", marginLeft: 4 }} title="在 Google 地圖開啟">
                      <Navigation size={11} />
                    </a>
                  </div>
                )}
                {item.isTrail && (item.trailDistance || item.trailElevation || item.trailDuration) && (
                  <div style={{ display: "flex", gap: 10, marginTop: 6, background: "#EAF1EC", border: `1px solid ${C.trail}33`, borderRadius: 8, padding: "6px 10px" }}>
                    <Mountain size={13} color={C.trail} />
                    <span style={{ fontFamily: FONT_MONO, fontSize: 11.5, color: C.trailDeep }}>
                      {item.trailDistance && `${item.trailDistance} km`}{item.trailElevation && ` · ↑${item.trailElevation}m`}{item.trailDuration && ` · ${item.trailDuration}`}
                    </span>
                  </div>
                )}
                {item.note && <div style={{ fontSize: 12.5, color: C.inkSoft, marginTop: 5, lineHeight: 1.5 }}>{item.note}</div>}
                {item.photo && (
                  <img src={item.photo} alt="" style={{ maxWidth: 160, maxHeight: 160, borderRadius: 8, marginTop: 6, border: `1px solid ${C.line}`, display: "block" }} />
                )}
                {item.bookingStatus === "未訂" && (() => {
                  const dleft = daysUntil(item.bookingDeadline);
                  const urgent = dleft !== null && dleft <= 7;
                  return (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, background: urgent ? "#FBEAE6" : "#FBF3E3", border: `1px solid ${urgent ? C.coral : C.amber}55`, borderRadius: 8, padding: "5px 9px" }}>
                      {urgent ? <AlertTriangle size={12} color={C.coral} /> : <BookMarked size={12} color={C.amber} />}
                      <span style={{ fontFamily: FONT_MONO, fontSize: 11, color: urgent ? C.coral : "#7A5A1E" }}>
                        尚未訂票{item.bookingDeadline ? ` · 期限 ${item.bookingDeadline}` : ""}
                      </span>
                      {item.bookingLink && (
                        <a href={item.bookingLink} target="_blank" rel="noreferrer" style={{ marginLeft: "auto", color: C.trailDeep, display: "flex", alignItems: "center" }}>
                          <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  );
                })()}
                {item.cost ? (
                  <div style={{ fontFamily: FONT_MONO, fontSize: 12, color: C.amber, marginTop: 4 }}>{item.currency || "JPY"} {Number(item.cost).toLocaleString()}</div>
                ) : null}
                {editable && confirmDeleteId === item.id && (
                  <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, background: "#FBEAE6", border: `1px solid ${C.coral}`, borderRadius: 8, padding: "6px 9px" }}>
                    <span style={{ fontSize: 11.5, color: C.coral, fontWeight: 600 }}>確定要刪除這一站？此動作無法復原</span>
                    <button onClick={() => { onDelete(item.id); setConfirmDeleteId(null); }} style={{ background: C.coral, border: "none", borderRadius: 6, color: "#fff", fontSize: 11, fontWeight: 600, padding: "3px 8px", cursor: "pointer" }}>確定刪除</button>
                    <button onClick={() => setConfirmDeleteId(null)} style={{ background: "none", border: `1px solid ${C.inkSoft}`, borderRadius: 6, color: C.inkSoft, fontSize: 11, padding: "3px 8px", cursor: "pointer" }}>取消</button>
                  </div>
                )}
              </div>
            </div>
            {item.transitMinutes && idx < items.length - 1 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 42, marginBottom: 10, color: C.inkSoft }}>
                <ArrowRight size={12} />
                <span style={{ fontFamily: FONT_MONO, fontSize: 11 }}>
                  {item.transitMode || "移動"} · {item.transitMinutes} 分鐘
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------
   當日地圖：把當天的站點用直線連起來，標出每段直線距離
--------------------------------------------------------- */
function DayMap({ items }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const [points, setPoints] = useState({});
  const [geocoding, setGeocoding] = useState(false);

  const queries = items.map((it) => (it.location || it.title || "").trim()).filter(Boolean);
  const queryKey = queries.join("||");

  // 地理編碼（有快取，沒查過的才會去問，一次查一個避免超過免費服務的速率限制）
  useEffect(() => {
    let cancelled = false;
    const cache = loadGeocodeCache();
    const uniqueQueries = [...new Set(queries)];
    const missing = uniqueQueries.filter((q) => cache[q.toLowerCase()] === undefined);

    if (missing.length === 0) {
      setPoints(Object.fromEntries(uniqueQueries.map((q) => [q, cache[q.toLowerCase()] || null])));
      return;
    }
    setGeocoding(true);
    (async () => {
      for (const q of missing) {
        if (cancelled) return;
        try {
          const pt = await geocodeOne(q);
          cache[q.toLowerCase()] = pt;
          saveGeocodeCache(cache);
        } catch (e) {
          cache[q.toLowerCase()] = null;
        }
        if (!cancelled) setPoints(Object.fromEntries(uniqueQueries.map((qq) => [qq, cache[qq.toLowerCase()] || null])));
        await new Promise((r) => setTimeout(r, 1100));
      }
      if (!cancelled) setGeocoding(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey]);

  // 畫地圖
  useEffect(() => {
    if (!containerRef.current) return;
    if (!mapRef.current) {
      mapRef.current = L.map(containerRef.current, { zoomControl: true, attributionControl: true });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors", maxZoom: 19,
      }).addTo(mapRef.current);
    }
    const map = mapRef.current;
    map.eachLayer((l) => { if (l.__wp) map.removeLayer(l); });

    const coords = [];
    items.forEach((it, i) => {
      const q = (it.location || it.title || "").trim();
      const pt = points[q];
      if (!pt) return;
      const meta = TYPE_META[it.type] || TYPE_META.其他;
      const marker = L.circleMarker([pt.lat, pt.lon], {
        radius: 8, color: "#fff", weight: 2, fillColor: meta.color, fillOpacity: 0.95,
      }).addTo(map);
      marker.__wp = true;
      marker.bindTooltip(`${i + 1}. ${it.title}`, { direction: "top", offset: [0, -8] });
      coords.push([pt.lat, pt.lon]);
    });

    if (coords.length >= 2) {
      const line = L.polyline(coords, { color: C.trail, weight: 3, dashArray: "5 7", opacity: 0.85 }).addTo(map);
      line.__wp = true;
    }
    if (coords.length > 0) map.fitBounds(coords, { padding: [28, 28], maxZoom: 15 });
    else map.setView([20, 10], 2);
  }, [points, items]);

  useEffect(() => () => { if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; } }, []);

  const legs = [];
  for (let i = 0; i < items.length - 1; i++) {
    const q1 = (items[i].location || items[i].title || "").trim();
    const q2 = (items[i + 1].location || items[i + 1].title || "").trim();
    const km = haversineKm(points[q1], points[q2]);
    legs.push({ from: items[i].title, to: items[i + 1].title, km });
  }

  return (
    <div style={{ marginBottom: 14 }}>
      <div ref={containerRef} style={{ height: 260, borderRadius: 12, overflow: "hidden", border: `1px solid ${C.line}` }} />
      {geocoding && (
        <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 6 }}>正在定位地點座標…第一次查詢比較慢，之後會記住不用重查</div>
      )}
      {legs.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {legs.map((l, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, padding: "6px 2px", borderBottom: i < legs.length - 1 ? `1px solid ${C.line}` : "none" }}>
              <span style={{ color: C.inkSoft }}>{l.from} → {l.to}</span>
              <span style={{ fontFamily: FONT_MONO, fontWeight: 600, color: l.km == null ? C.inkSoft : l.km > 150 ? C.coral : C.trailDeep }}>
                {l.km == null ? "定位中…" : `${l.km < 10 ? l.km.toFixed(1) : l.km.toFixed(0)} km 直線`}
              </span>
            </div>
          ))}
          <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 6, lineHeight: 1.5 }}>
            直線距離僅供判斷方向與大致遠近，不是實際交通距離；超過150km會標紅提醒你確認這天是否排太趕。實際路線請用上方「在 Google 地圖開啟」看真正路況。
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   整趟旅程地圖：把所有天疊在同一張地圖上，一天一種顏色
--------------------------------------------------------- */
function TripMap({ days, onClose }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const [points, setPoints] = useState({});
  const [geocoding, setGeocoding] = useState(false);

  const daysWithItems = days.filter((d) => d.items.length > 0);
  const allQueries = [];
  daysWithItems.forEach((d) => d.items.forEach((it) => {
    const q = (it.location || it.title || "").trim();
    if (q) allQueries.push(q);
  }));
  const queryKey = allQueries.join("||");

  useEffect(() => {
    let cancelled = false;
    const cache = loadGeocodeCache();
    const uniqueQueries = [...new Set(allQueries)];
    const missing = uniqueQueries.filter((q) => cache[q.toLowerCase()] === undefined);

    if (missing.length === 0) {
      setPoints(Object.fromEntries(uniqueQueries.map((q) => [q, cache[q.toLowerCase()] || null])));
      return;
    }
    setGeocoding(true);
    (async () => {
      for (const q of missing) {
        if (cancelled) return;
        try {
          const pt = await geocodeOne(q);
          cache[q.toLowerCase()] = pt;
          saveGeocodeCache(cache);
        } catch (e) {
          cache[q.toLowerCase()] = null;
        }
        if (!cancelled) setPoints(Object.fromEntries(uniqueQueries.map((qq) => [qq, cache[qq.toLowerCase()] || null])));
        await new Promise((r) => setTimeout(r, 1100));
      }
      if (!cancelled) setGeocoding(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey]);

  useEffect(() => {
    if (!containerRef.current) return;
    if (!mapRef.current) {
      mapRef.current = L.map(containerRef.current, { zoomControl: true });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors", maxZoom: 19,
      }).addTo(mapRef.current);
    }
    const map = mapRef.current;
    map.eachLayer((l) => { if (l.__wp) map.removeLayer(l); });

    const allCoords = [];
    daysWithItems.forEach((d, di) => {
      const color = DAY_COLORS[di % DAY_COLORS.length];
      const coords = [];
      d.items.forEach((it, ii) => {
        const q = (it.location || it.title || "").trim();
        const pt = points[q];
        if (!pt) return;
        const marker = L.circleMarker([pt.lat, pt.lon], {
          radius: 6, color: "#fff", weight: 1.5, fillColor: color, fillOpacity: 0.95,
        }).addTo(map);
        marker.__wp = true;
        marker.bindTooltip(`Day${di + 1} · ${it.title}`, { direction: "top", offset: [0, -6] });
        coords.push([pt.lat, pt.lon]);
        allCoords.push([pt.lat, pt.lon]);
      });
      if (coords.length >= 2) {
        const line = L.polyline(coords, { color, weight: 3, opacity: 0.8 }).addTo(map);
        line.__wp = true;
      }
    });
    if (allCoords.length) map.fitBounds(allCoords, { padding: [24, 24], maxZoom: 13 });
    else map.setView([20, 10], 2);
  }, [points, daysWithItems]);

  useEffect(() => () => { if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; } }, []);

  let totalKm = 0;
  daysWithItems.forEach((d) => {
    for (let i = 0; i < d.items.length - 1; i++) {
      const q1 = (d.items[i].location || d.items[i].title || "").trim();
      const q2 = (d.items[i + 1].location || d.items[i + 1].title || "").trim();
      const km = haversineKm(points[q1], points[q2]);
      if (km) totalKm += km;
    }
  });

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(32,48,42,0.5)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }} onClick={onClose}>
      <div style={{ background: C.paper, width: "100%", maxWidth: 640, maxHeight: "88vh", overflowY: "auto", borderRadius: 16, padding: 16 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h2 style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 17, margin: 0 }}>整趟旅程地圖</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft }}><X size={18} /></button>
        </div>
        <div ref={containerRef} style={{ height: 340, borderRadius: 12, overflow: "hidden", border: `1px solid ${C.line}` }} />
        {geocoding && <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 6 }}>正在定位所有地點座標，第一次比較慢，之後會記住不用重查…</div>}
        <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 8 }}>
          {daysWithItems.map((d, i) => (
            <div key={d.id} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: C.inkSoft }}>
              <span style={{ width: 9, height: 9, borderRadius: 99, background: DAY_COLORS[i % DAY_COLORS.length], display: "inline-block" }} />
              Day{i + 1} · {fmtDate(d.date)}
            </div>
          ))}
        </div>
        <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 13, color: C.trailDeep, fontWeight: 600 }}>
          全程直線距離約 {totalKm.toFixed(0)} km
        </div>
        <div style={{ fontSize: 11, color: C.inkSoft, marginTop: 4, lineHeight: 1.5 }}>
          這是把所有站點依時間順序連起來的直線距離總和，用來快速判斷整體路線順不順、有沒有繞遠路；不是實際交通距離。想看某一天的實際交通路況，去「出發模式」選那天、點「在 Google 地圖開啟」。
        </div>
      </div>
    </div>
  );
}

function ItemForm({ initial, onCancel, onSave }) {
  const [f, setF] = useState(initial || {
    id: uid(), time: "", endTime: "", type: "景點", title: "", location: "", note: "",
    cost: "", currency: "JPY", transitMode: "步行", transitMinutes: "", isTrail: false,
    trailDistance: "", trailElevation: "", trailDuration: "",
    bookingStatus: "免訂", bookingDeadline: "", bookingLink: "", photo: "",
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const tips = TIPS[f.type] || [];

  const handlePhoto = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const maxW = 900;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setF((prev) => ({ ...prev, photo: canvas.toDataURL("image/jpeg", 0.72) }));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };

  return (
    <Card style={{ marginTop: 4, marginBottom: 14, border: `1px solid ${C.trail}` }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        {TYPES.map((t) => {
          const meta = TYPE_META[t];
          const Icon = meta.icon;
          const active = f.type === t;
          return (
            <button key={t} onClick={() => setF({ ...f, type: t })} style={{
              display: "flex", alignItems: "center", gap: 5, padding: "6px 10px", borderRadius: 8,
              border: `1px solid ${active ? meta.color : C.line}`, background: active ? meta.color + "1A" : "transparent",
              color: active ? meta.color : C.inkSoft, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
            }}>
              <Icon size={13} /> {meta.label}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: 12 }}>
        <div style={{ flex: 1 }}><Field label="開始時間"><TextInput type="time" value={f.time} onChange={set("time")} /></Field></div>
        <div style={{ flex: 1 }}><Field label="結束時間（選填）"><TextInput type="time" value={f.endTime} onChange={set("endTime")} /></Field></div>
      </div>
      <Field label="名稱"><TextInput value={f.title} onChange={set("title")} placeholder="例如：清水寺／鰻魚飯 廣川／飯店 check-in" /></Field>
      <Field label="地點"><TextInput value={f.location} onChange={set("location")} placeholder="地址或地標" /></Field>

      {f.type === "景點" && (
        <div style={{ background: C.paperDeep, borderRadius: 8, padding: 10, marginBottom: 14 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 600, color: C.trailDeep, cursor: "pointer" }}>
            <input type="checkbox" checked={f.isTrail} onChange={(e) => setF({ ...f, isTrail: e.target.checked })} />
            <Mountain size={13} /> 這是一段健行／戶外路線
          </label>
          {f.isTrail && (
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <TextInput placeholder="距離 km" value={f.trailDistance} onChange={set("trailDistance")} />
              <TextInput placeholder="爬升 m" value={f.trailElevation} onChange={set("trailElevation")} />
              <TextInput placeholder="預估時長" value={f.trailDuration} onChange={set("trailDuration")} />
            </div>
          )}
        </div>
      )}

      <Field label="票務／預訂 或 備註"><TextArea value={f.note} onChange={set("note")} placeholder="訂位代碼、注意事項、行前提醒…" /></Field>
      <Field label="花費（此項）">
        <div style={{ display: "flex", gap: 8 }}>
          <TextInput type="number" value={f.cost} onChange={set("cost")} placeholder="0" style={{ flex: 1 }} />
          <select value={f.currency || "JPY"} onChange={set("currency")} style={{ ...inputStyle, width: 84 }}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </Field>

      <Field label="前往下一站">
        <div style={{ display: "flex", gap: 8 }}>
          <TextInput style={{ flex: 1 }} value={f.transitMode} onChange={set("transitMode")} placeholder="步行／電車／計程車" />
          <TextInput style={{ width: 100 }} type="number" value={f.transitMinutes} onChange={set("transitMinutes")} placeholder="分鐘" />
        </div>
      </Field>

      <div style={{ background: C.paperDeep, borderRadius: 8, padding: 10, marginBottom: 14 }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: 1, color: C.inkSoft, textTransform: "uppercase", marginBottom: 8 }}>訂票狀態</div>
        <div style={{ display: "flex", gap: 8, marginBottom: f.bookingStatus === "未訂" ? 10 : 0 }}>
          {BOOKING_STATUS.map((s) => (
            <button key={s} onClick={() => setF({ ...f, bookingStatus: s })} style={{
              flex: 1, padding: "7px 0", borderRadius: 7, cursor: "pointer", fontSize: 12.5, fontWeight: 600,
              border: `1px solid ${f.bookingStatus === s ? C.trail : C.line}`,
              background: f.bookingStatus === s ? C.trail : "transparent",
              color: f.bookingStatus === s ? "#fff" : C.inkSoft,
            }}>{s}</button>
          ))}
        </div>
        {f.bookingStatus === "未訂" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <TextInput type="date" value={f.bookingDeadline} onChange={set("bookingDeadline")} placeholder="建議訂票期限" />
            <TextInput value={f.bookingLink} onChange={set("bookingLink")} placeholder="訂票網址（選填，也可去「資源」分頁找）" />
          </div>
        )}
      </div>

      <div style={{ marginBottom: 14 }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: 1, color: C.inkSoft, textTransform: "uppercase", marginBottom: 8 }}>票根／確認信照片（選填）</div>
        {f.photo ? (
          <div style={{ position: "relative", display: "inline-block" }}>
            <img src={f.photo} alt="" style={{ maxWidth: "100%", maxHeight: 220, borderRadius: 8, display: "block", border: `1px solid ${C.line}` }} />
            <button onClick={() => setF({ ...f, photo: "" })} style={{
              position: "absolute", top: 6, right: 6, background: "rgba(32,48,42,0.75)", border: "none", borderRadius: 99,
              width: 24, height: 24, color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <X size={13} />
            </button>
          </div>
        ) : (
          <label style={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: 6, border: `1px dashed ${C.line}`,
            borderRadius: 8, padding: 14, cursor: "pointer", color: C.inkSoft, fontSize: 12.5,
          }}>
            <Camera size={14} /> 上傳照片
            <input type="file" accept="image/*" onChange={handlePhoto} style={{ display: "none" }} />
          </label>
        )}
        <div style={{ fontSize: 10.5, color: C.inkSoft, marginTop: 5 }}>照片會壓縮後存在瀏覽器本機，建議只放關鍵票根（機票、訂房確認信），太多張可能佔滿儲存空間</div>
      </div>

      {tips.length > 0 && (
        <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: "#FBF3E3", border: `1px solid ${C.amber}55`, borderRadius: 8, padding: 10, marginBottom: 14 }}>
          <Sparkles size={14} color={C.amber} style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ fontSize: 12, color: "#7A5A1E", lineHeight: 1.5 }}>
            {tips.map((t, i) => <div key={i}>{t}</div>)}
          </div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8 }}>
        <Btn onClick={() => f.title.trim() && onSave(f)} disabled={!f.title.trim()} style={{ flex: 1, justifyContent: "center" }}>儲存</Btn>
        <Btn onClick={onCancel} kind="ghost" style={{ flex: 1, justifyContent: "center" }}>取消</Btn>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------
   待辦
--------------------------------------------------------- */
function TodoTab({ todos, setTodos }) {
  const [text, setText] = useState("");
  const add = () => {
    if (!text.trim()) return;
    setTodos([...todos, { id: uid(), text: text.trim(), done: false }]);
    setText("");
  };
  const toggle = (id) => setTodos(todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  const del = (id) => setTodos(todos.filter((t) => t.id !== id));

  return (
    <div>
      <SectionTitle icon={ListChecks}>待辦事項</SectionTitle>
      <Card style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        <TextInput value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="例如：辦簽證、買轉接頭、換外幣…" />
        <Btn onClick={add}><Plus size={15} /></Btn>
      </Card>
      {todos.length === 0 && <Card><span style={{ color: C.inkSoft, fontSize: 13.5 }}>還沒有待辦事項，加一項開始吧。</span></Card>}
      {todos.map((t) => (
        <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 4px", borderBottom: `1px solid ${C.line}` }}>
          <button onClick={() => toggle(t.id)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, color: t.done ? C.trail : C.inkSoft }}>
            {t.done ? <CheckSquare size={19} /> : <Square size={19} />}
          </button>
          <span style={{ flex: 1, fontSize: 14, textDecoration: t.done ? "line-through" : "none", opacity: t.done ? 0.5 : 1 }}>{t.text}</span>
          <button onClick={() => del(t.id)} style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft }}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------
   匯率換算小工具（Frankfurter.app，免金鑰，歐洲央行匯率）
--------------------------------------------------------- */
function CurrencyConverter() {
  const [amount, setAmount] = useState("100");
  const [from, setFrom] = useState("JPY");
  const [to, setTo] = useState("TWD");
  const [result, setResult] = useState(null);
  const [rate, setRate] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | loading | error

  const convert = async () => {
    if (!amount || isNaN(Number(amount))) return;
    setStatus("loading");
    try {
      const res = await fetch(`https://api.frankfurter.app/latest?amount=${encodeURIComponent(amount)}&from=${from}&to=${to}`);
      if (!res.ok) throw new Error("bad response");
      const data = await res.json();
      const val = data.rates && data.rates[to];
      if (val == null) throw new Error("no rate");
      setResult(val);
      setRate(val / Number(amount));
      setStatus("idle");
    } catch (e) {
      setStatus("error");
      setResult(null);
    }
  };

  return (
    <Card style={{ marginBottom: 14 }}>
      <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: 1, color: C.inkSoft, textTransform: "uppercase", marginBottom: 8 }}>匯率換算</div>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <TextInput type="number" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ flex: 1 }} />
        <select value={from} onChange={(e) => setFrom(e.target.value)} style={{ ...inputStyle, width: 88 }}>
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <span style={{ display: "flex", alignItems: "center", color: C.inkSoft }}><ArrowRight size={14} /></span>
        <select value={to} onChange={(e) => setTo(e.target.value)} style={{ ...inputStyle, width: 88 }}>
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <Btn onClick={convert} kind="ghost" style={{ width: "100%", justifyContent: "center" }} disabled={status === "loading"}>
        {status === "loading" ? "換算中…" : "換算"}
      </Btn>
      {result != null && (
        <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 18, fontWeight: 600, color: C.trailDeep }}>
          ≈ {result.toLocaleString(undefined, { maximumFractionDigits: 2 })} {to}
          <span style={{ display: "block", fontFamily: FONT_BODY, fontSize: 11, color: C.inkSoft, fontWeight: 400, marginTop: 2 }}>
            匯率 1 {from} ≈ {rate?.toFixed(4)} {to}（歐洲央行參考匯率，僅供估算，非即時交易匯率）
          </span>
        </div>
      )}
      {status === "error" && (
        <div style={{ marginTop: 8, fontSize: 12, color: C.coral }}>
          查詢失敗（可能沒有網路，或該幣別暫不支援），可以改到 Google 搜尋「{amount} {from} 換 {to}」
        </div>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------
   預算
--------------------------------------------------------- */
function BudgetTab({ days, budgetItems, setBudgetItems }) {
  const [form, setForm] = useState({ category: "", planned: "", actual: "", currency: "JPY" });

  const byType = {};
  const byTypeCurrency = {};
  const totalsByCurrency = {};
  days.forEach((d) => d.items.forEach((it) => {
    if (!it.cost) return;
    const cur = it.currency || "JPY";
    byType[it.type] = (byType[it.type] || 0) + Number(it.cost);
    byTypeCurrency[it.type] = cur; // last-seen currency label for that type row (display only)
    totalsByCurrency[cur] = (totalsByCurrency[cur] || 0) + Number(it.cost);
  }));
  budgetItems.forEach((b) => {
    const cur = b.currency || "JPY";
    totalsByCurrency[cur] = (totalsByCurrency[cur] || 0) + (Number(b.actual || b.planned) || 0);
  });
  const manualPlanned = budgetItems.reduce((s, b) => s + (Number(b.planned) || 0), 0);
  const manualActual = budgetItems.reduce((s, b) => s + (Number(b.actual) || 0), 0);
  const currencyList = Object.keys(totalsByCurrency);

  const addManual = () => {
    if (!form.category.trim()) return;
    setBudgetItems([...budgetItems, { id: uid(), ...form }]);
    setForm({ category: "", planned: "", actual: "", currency: "JPY" });
  };
  const del = (id) => setBudgetItems(budgetItems.filter((b) => b.id !== id));

  return (
    <div>
      <SectionTitle icon={PiggyBank}>預算</SectionTitle>
      <Card style={{ marginBottom: 14 }}>
        {currencyList.length === 0 ? (
          <div style={{ fontFamily: FONT_MONO, fontSize: 26, fontWeight: 600, color: C.trailDeep }}>0</div>
        ) : (
          currencyList.map((cur) => (
            <div key={cur} style={{ fontFamily: FONT_MONO, fontSize: 22, fontWeight: 600, color: C.trailDeep }}>
              {cur} {totalsByCurrency[cur].toLocaleString()}
            </div>
          ))
        )}
        <div style={{ fontSize: 12, color: C.inkSoft, marginTop: 4 }}>
          目前累計花費，依幣別分開列出（來自行程 + 額外項目）{currencyList.length > 1 ? "，不同幣別不會自動加總，可用下面的匯率換算工具估算" : ""}
        </div>
      </Card>

      <CurrencyConverter />

      {Object.keys(byType).length > 0 && (
        <>
          <SectionTitle icon={MapPin}>來自行程的花費</SectionTitle>
          <Card style={{ marginBottom: 14 }}>
            {Object.entries(byType).map(([type, amt]) => {
              const meta = TYPE_META[type] || TYPE_META.其他;
              return (
                <div key={type} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", fontSize: 13.5 }}>
                  <span style={{ color: meta.color, fontWeight: 600 }}>{meta.label}</span>
                  <span style={{ fontFamily: FONT_MONO }}>{byTypeCurrency[type]} {amt.toLocaleString()}</span>
                </div>
              );
            })}
          </Card>
        </>
      )}

      <SectionTitle icon={Wallet}>額外項目（機票／保險／簽證等）</SectionTitle>      <Card style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", gap: 8, marginBottom: 4 }}>
          <TextInput placeholder="項目" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          <TextInput style={{ width: 74 }} type="number" placeholder="預算" value={form.planned} onChange={(e) => setForm({ ...form, planned: e.target.value })} />
          <TextInput style={{ width: 74 }} type="number" placeholder="實付" value={form.actual} onChange={(e) => setForm({ ...form, actual: e.target.value })} />
          <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} style={{ ...inputStyle, width: 78 }}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <Btn onClick={addManual} kind="ghost" style={{ marginTop: 8 }}><Plus size={13} /> 加入項目</Btn>
      </Card>

      {budgetItems.map((b) => {
        const over = Number(b.actual) > Number(b.planned) && b.planned;
        return (
          <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 4px", borderBottom: `1px solid ${C.line}` }}>
            <span style={{ flex: 1, fontSize: 13.5 }}>{b.category}</span>
            <span style={{ fontFamily: FONT_MONO, fontSize: 12, color: C.inkSoft }}>預算 {b.currency || "JPY"} {Number(b.planned || 0).toLocaleString()}</span>
            <span style={{ fontFamily: FONT_MONO, fontSize: 12, color: over ? C.coral : C.trail, fontWeight: 600 }}>實付 {b.currency || "JPY"} {Number(b.actual || 0).toLocaleString()}</span>
            <button onClick={() => del(b.id)} style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft }}><X size={14} /></button>
          </div>
        );
      })}
      {manualPlanned > 0 && (
        <div style={{ fontSize: 11.5, color: C.inkSoft, marginTop: 8 }}>額外項目預算合計 ${manualPlanned.toLocaleString()}，已實付 ${manualActual.toLocaleString()}</div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   出發模式 — 現場使用的路線圖
--------------------------------------------------------- */
function GoTab({ days, selectedDayId, setSelectedDayId, setDays }) {
  const day = days.find((d) => d.id === selectedDayId);
  const [checked, setChecked] = useState({});
  const [view, setView] = useState("list");
  const [showTripMap, setShowTripMap] = useState(false);

  const toggle = (id) => setChecked((c) => ({ ...c, [id]: !c[id] }));

  if (!days.length) {
    return (
      <div>
        <SectionTitle icon={Rocket}>出發模式</SectionTitle>
        <Card><span style={{ color: C.inkSoft, fontSize: 13.5 }}>先完成行程規劃，這裡會變成你旅途中查看的路線圖。</span></Card>
      </div>
    );
  }

  const doneCount = day ? day.items.filter((i) => checked[i.id]).length : 0;

  return (
    <div>
      <SectionTitle icon={Rocket}>出發模式 — 今日路線圖</SectionTitle>
      <Btn kind="ghost" onClick={() => setShowTripMap(true)} style={{ width: "100%", justifyContent: "center", marginBottom: 12 }}>
        <MapIcon size={14} /> 查看整趟旅程地圖（全部天數疊在一起）
      </Btn>
      {showTripMap && <TripMap days={days} onClose={() => setShowTripMap(false)} />}
      <DayPills days={days} selectedDayId={selectedDayId} setSelectedDayId={setSelectedDayId} />
      {day && (
        <>
          {day.weather && (
            <Card style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 8 }}>
              <Sun size={15} color={C.amber} /><span style={{ fontSize: 13 }}>{day.weather}</span>
            </Card>
          )}
          {day.items.length === 0 ? (
            <Card><span style={{ color: C.inkSoft, fontSize: 13.5 }}>這天還沒有安排任何站點。</span></Card>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                <div style={{ fontSize: 11.5, color: C.inkSoft, fontFamily: FONT_MONO }}>
                  {doneCount} / {day.items.length} 已完成
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <button onClick={() => setView((v) => (v === "list" ? "map" : "list"))} style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", cursor: "pointer", color: C.trailDeep, fontSize: 11.5, fontWeight: 600, padding: 0 }}>
                    {view === "list" ? <><MapIcon size={12} /> 看地圖</> : <><ListIcon size={12} /> 看列表</>}
                  </button>
                  {day.items.some((i) => i.location) && (
                    <a href={mapsDirectionsUrl(day.items.map((i) => i.location))} target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", gap: 4, color: C.trailDeep, fontSize: 11.5, fontWeight: 600, textDecoration: "none" }}>
                      <Navigation size={12} /> 開地圖導航
                    </a>
                  )}
                </div>
              </div>
              {view === "map" ? (
                <DayMap items={day.items} />
              ) : (
                <RouteLine items={day.items} checked={checked} onToggleCheck={toggle} editable={false} />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------
   資源 — 訂票／查價捷徑
--------------------------------------------------------- */
function ResourcesTab() {
  return (
    <div>
      <SectionTitle icon={Link2}>訂票資源</SectionTitle>
      <Card style={{ marginBottom: 14, background: C.paperDeep, border: `1px dashed ${C.line}` }}>
        <div style={{ fontSize: 12.5, color: C.ink, lineHeight: 1.6, display: "flex", gap: 8 }}>
          <Info size={14} color={C.trailDeep} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>這裡先幫你整理常用的查詢／訂票入口，實際比價與下單仍需在對方網站完成。訂好之後回到「行程」把該站標記為「已訂」。</span>
        </div>
      </Card>
      {RESOURCE_GROUPS.map((g) => (
        <div key={g.cat} style={{ marginBottom: 18 }}>
          <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: 1, color: C.inkSoft, textTransform: "uppercase", marginBottom: 8 }}>{g.cat}</div>
          <Card style={{ padding: 6 }}>
            {g.items.map((it, i) => (
              <a key={it.name} href={it.url} target="_blank" rel="noreferrer" style={{
                display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 10px",
                borderBottom: i < g.items.length - 1 ? `1px solid ${C.line}` : "none", textDecoration: "none", color: C.ink,
              }}>
                <span style={{ fontSize: 13.5, fontWeight: 500 }}>{it.name}</span>
                <ExternalLink size={14} color={C.inkSoft} />
              </a>
            ))}
          </Card>
        </div>
      ))}
    </div>
  );
}
