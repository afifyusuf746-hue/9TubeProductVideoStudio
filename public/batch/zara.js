import { productDescription } from './description.js';

const office = 'https://nexora-ai-holding.vercel.app';
const endpoint = 'https://tubebot-new.vercel.app/api/zara/private';
const channelsEndpoint = 'https://tubebot-new.vercel.app/api/zara/channels';

export const CHANNELS = {
  nexora_finds_usa: {
    key: 'nexora_finds_usa',
    channelId: 'UCnouNQf2q1xneGj70ensy-Q',
    label: 'Nexora Finds USA',
    country: 'US',
    localeCode: 'US_USD_en',
    narrationLang: 'en-US',
    voiceId: 'en-US-AriaNeural',
  },
  nexora_ofertas_brasil: {
    key: 'nexora_ofertas_brasil',
    channelId: '',
    label: 'Nexora Ofertas Brasil',
    country: 'BR',
    localeCode: 'BR_BRL_en',
    narrationLang: 'pt-BR',
    voiceId: 'pt-BR-FranciscaNeural',
  },
  adhella: {
    key: 'adhella',
    channelId: '',
    label: 'YouTube Adhella',
    country: 'ID',
    localeCode: 'US_USD_en',
    narrationLang: 'en-US',
    voiceId: 'en-US-AriaNeural',
  },
};

const pending = new Map();
let popup, connected = false;
let channelStates = {};

const by = id => document.getElementById(id);
export function isConnected() { return connected && popup && !popup.closed; }
export function selectedChannelMode() { return by('zara-channel')?.value || 'auto'; }

export function resolveTargetChannel(row, mode = selectedChannelMode()) {
  const key = mode === 'auto' ? (row.channelKey || 'nexora_finds_usa') : mode;
  const ch = CHANNELS[key];
  if (!ch) {
    throw Error('Negara/channel produk belum terdeteksi. Pilih Target Channel YouTube secara manual.');
  }
  const state = channelStates[key];
  if (state && !state.connected) {
    throw Error(`Channel "${ch.label}" belum terhubung melalui OAuth. Upload ditahan.`);
  }
  return {
    ...ch,
    channelId: state?.youtubeChannelId || ch.channelId || '',
  };
}

export async function refreshChannelsStatus() {
  const infoEl = by('zara-channels-info');
  if (!infoEl) return;
  try {
    const res = await fetch(channelsEndpoint, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw Error('HTTP ' + res.status);
    const data = await res.json();
    channelStates = data.channels || {};
    const parts = Object.values(CHANNELS).map(ch => {
      const st = channelStates[ch.key];
      const badge = st?.connected
        ? `Terhubung (${st.youtubeChannelId} · ${st.todayUploaded}/${st.dailyLimit})`
        : 'Belum terhubung';
      return `${ch.label}: ${badge}`;
    });
    infoEl.textContent = 'Status Channel YouTube: ' + parts.join(' · ');
  } catch {
    infoEl.textContent = 'Status Channel YouTube akan diverifikasi oleh TubeBot saat upload.';
  }
}

function showConnection() {
  by('zara-status').textContent = isConnected()
    ? 'Vira dan Zara terhubung ke Nexora Finds USA (UCnouNQf2q1xneGj70ensy-Q) & Multi-Channel.'
    : 'Hubungkan akun CEO NEXORA untuk menyerahkan video.';
  const auto = by('zara-auto');
  if (auto) {
    auto.disabled = !isConnected();
    if (!isConnected()) auto.checked = false;
  }
}

export function setupZara() {
  by('zara-connect').onclick = () => {
    if (isConnected()) { popup.focus(); return; }
    popup = window.open(office + '/zara.html', 'nexora-zara', 'width=690,height=740');
    by('zara-status').textContent = popup
      ? 'Klik “Izinkan 9Tube pada sesi ini” di jendela NEXORA.'
      : 'Izinkan pop-up dari 9Tube untuk menghubungkan NEXORA.';
  };
  const refreshBtn = by('zara-refresh-channels');
  if (refreshBtn) refreshBtn.onclick = refreshChannelsStatus;
  window.addEventListener('focus', () => {
    if (connected && !isConnected()) { connected = false; showConnection(); }
  });
  window.addEventListener('message', e => {
    if (e.origin !== office || e.source !== popup) return;
    if (e.data?.type === 'zara-connected') { connected = true; showConnection(); return; }
    if (e.data?.type !== 'zara-ticket') return;
    const waiter = pending.get(e.data.id); if (!waiter) return;
    pending.delete(e.data.id);
    if (e.data.error) waiter.reject(Error(e.data.error)); else waiter.resolve(e.data.data);
  });
  showConnection();
  refreshChannelsStatus();
}

export function runClientQC(row, blob, target) {
  const issues = [];
  if (!blob?.size) issues.push('File MP4 tidak ditemukan di IndexedDB');
  else if (blob.size > 52428800) issues.push('Ukuran MP4 melebihi batas 50 MiB');
  if (!row.title || String(row.title).trim().length < 5) issues.push('Judul produk tidak valid');
  const desc = productDescription(row);
  if (!/commission|affiliate|afiliado|comiss/i.test(desc)) issues.push('Pengungkapan afiliasi belum ada');
  if (row.link) {
    try { new URL(row.link); } catch { issues.push('Link afiliasi tidak valid'); }
  }
  if (target.country === 'BR' && row.narrationLang && row.narrationLang !== 'pt-BR') {
    issues.push('Narasi harus pt-BR untuk Nexora Ofertas Brasil');
  }
  return issues;
}

function authorize(metadata) {
  if (!isConnected()) throw Error('Klik Hubungkan NEXORA dan izinkan sesi terlebih dahulu.');
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(Error('Izin belum diterima. Buka kembali jendela NEXORA.')); }, 30000);
    pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    popup.postMessage({ type: 'zara-authorize', id, metadata }, office);
  });
}

async function call(ticket, action, target, options = {}) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ticket },
    body: JSON.stringify({
      action,
      channelKey: target.key,
      channelId: target.channelId,
      country: target.country,
      localeCode: target.localeCode,
      narrationLang: target.narrationLang,
      schedulePublish: Boolean(options.schedulePublish),
      slotIndex: options.slotIndex || 0,
    }),
    signal: AbortSignal.timeout(135000)
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Pengiriman Zara gagal.');
  return data;
}

export async function deliver(row, blob, progress, options = {}) {
  const target = resolveTargetChannel(row);
  const qcIssues = runClientQC(row, blob, target);
  if (qcIssues.length) {
    throw Error('QC Gagal (perlu revisi): ' + qcIssues.join('; '));
  }
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), n => n.toString(16).padStart(2, '0')).join('');
  const rawTitle = (row.seoTitle || row.title || '').replace(/[<>]/g, '').trim();
  const title = Array.from(rawTitle).slice(0, 100).join('').trim();
  const { ticket } = await authorize({
    p_digest: digest,
    p_bytes: blob.size,
    p_title: title,
    p_description: productDescription(row)
  });
  let job = await call(ticket, 'prepare', target, options);
  if (job.state === 'verified' || job.state === 'review') return job;
  if (job.uploadUrl) {
    progress(`Vira menyimpan MP4 privat ke Supabase Storage untuk ${target.label}…`);
    const res = await fetch(job.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: blob, signal: AbortSignal.timeout(150000) });
    if (!res.ok) { job = await call(ticket, 'prepare', target, options); if (!job.staged) throw Error('MP4 belum tersimpan. Coba kirim ulang.'); }
  }
  progress(`Zara QC & mengunggah ke ${target.label} (${target.channelId || 'OAuth'})…`);
  return call(ticket, 'send', target, options);
}
