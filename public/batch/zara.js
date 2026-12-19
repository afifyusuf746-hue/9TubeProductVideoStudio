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
let popup, connected = false, grantUntil = 0;
let channelStates = {};
let statusInFlight;
const GRANT_MS = 2 * 60 * 60 * 1000;
const TICKET_TIMEOUT_MS = 90000;
const by = id => document.getElementById(id);
export function isConnected() { return !!(connected && Date.now() < grantUntil && popup && !popup.closed); }
export function selectedChannelMode() { return by('zara-channel')?.value || 'auto'; }

export const needsSession = 'Klik Hubungkan NEXORA dan izinkan sesi terlebih dahulu.';
export const canSend = row => row?.status === 'done' && !row.zara?.videoId &&
  (!row.zara || ['ready','retry'].includes(row.zara.state));

// Resolve supported render markets explicitly; never silently default an unknown market to USA.
export function applyNarrationTarget(row, mode) {
  if (['conflicting','unsupported'].includes(row.detectionSource)) {
    throw Error('Negara/mata uang di Excel tidak konsisten atau belum didukung. Perbaiki data produk sebelum render.');
  }
  const key = mode === 'auto' ? row.channelKey : mode;
  const ch = CHANNELS[key];
  if (!ch?.key || !['US', 'BR'].includes(ch.country)) {
    throw Error('Pilih pasar USA atau Brasil yang valid. Narasi Indonesia belum tersedia di batch.');
  }
  if (row.country && row.country !== 'UNKNOWN' && row.country !== ch.country) {
    throw Error('Pasar produk berbeda dari channel pilihan. Periksa negara, harga, dan link pada Excel; jangan ubah tujuan video.');
  }
  // Cached scripts/SEO created without a market marker cannot safely be reused across languages.
  if (row.scriptMarket !== ch.key || row.narrationLang !== ch.narrationLang) {
    for (const field of ['script','seoTitle','seoDescription','seoTags','scriptMarket']) delete row[field];
  }
  Object.assign(row, {channelKey:ch.key, channelName:ch.label, country:ch.country,
    localeCode:ch.localeCode, narrationLang:ch.narrationLang, voiceId:ch.voiceId});
  return ch;
}

export function resolveTargetChannel(row, mode = selectedChannelMode()) {
  const key = mode === 'auto' ? row.channelKey : mode;
  const ch = CHANNELS[key];
  if (!ch?.key || !['US', 'BR'].includes(ch.country)) throw Error('Pilih channel USA atau Brasil yang sesuai dengan video. Narasi Indonesia belum tersedia di batch.');
  const state = channelStates[key];
  if (!state) throw Error('Status channel belum tersedia. Tekan Cek Status Channel.');
  if (state.connected !== true || typeof state.youtubeChannelId !== 'string' || !/^UC[A-Za-z0-9_-]{22}$/.test(state.youtubeChannelId))
    throw Error(ch.label + ' belum terhubung. Periksa OAuth di TubeBot.');
  if (ch.channelId && state.youtubeChannelId !== ch.channelId)
    throw Error('ID channel berbeda dari tujuan. Periksa profil TubeBot.');
  if (![state.dailyLimit, state.todayUploaded].every(n => Number.isSafeInteger(n) && n >= 0))
    throw Error('Kuota belum dapat dipastikan. Periksa TubeBot.');
  return {...ch, channelId: state.youtubeChannelId,
    durableScheduling: state.durableScheduling === true,
    available: Math.max(0, state.dailyLimit - state.todayUploaded)};
}

function showChannelLinks(){
  const container=by('zara-channel-links');
  if(!container)return;
  container.replaceChildren();
  for(const ch of Object.values(CHANNELS)){
    const st=channelStates[ch.key],id=st?.youtubeChannelId;
    if(st?.connected!==true||typeof id!=='string'||!/^UC[A-Za-z0-9_-]{22}$/.test(id)||(ch.channelId&&ch.channelId!==id))continue;
    const row=document.createElement('p');
    for(const [label,url] of [['YouTube','https://www.youtube.com/channel/'],['YouTube Studio','https://studio.youtube.com/channel/']]){
      const a=document.createElement('a');a.href=url+id;a.target='_blank';a.rel='noopener noreferrer';
      a.textContent=label+' — '+ch.label;
      row.append(a,document.createTextNode(' · '));
    }
    container.append(row);
  }
}
// Share overlapping, read-only checks. Never use a stale quota after failure.
export function refreshChannelsStatus() {
  if (statusInFlight) return statusInFlight;
  const info = by('zara-channels-info');
  channelStates = {};
  showChannelLinks();
  statusInFlight = (async () => {
    try {
      let data;
      for (let attempt = 0; attempt < 3; attempt++) {
        let res;
        try {
          res = await fetch(channelsEndpoint, {cache:'no-store', signal:AbortSignal.timeout(12000)});
        } catch (err) {
          if (attempt === 2) throw err;
        }
        if (res?.ok) {
          data = await res.json();
          break;
        }
        // Retry transport failures and transient server errors only. Respect
        // 429, auth, other client errors and Retry-After without evasion.
        if (res && (res.headers.get('Retry-After') ||
            ![408,500,502,503,504].includes(res.status))) throw Error('Status HTTP '+res.status);
        if (attempt === 2) throw Error('Status TubeBot tidak tersedia');
        if (info) info.textContent = 'Koneksi TubeBot terganggu. Mencoba kembali pemeriksaan status…';
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
      }
      if (!data?.channels || typeof data.channels !== 'object' ||
          Array.isArray(data.channels) || !Object.keys(data.channels).length) throw Error('Status kosong');
      channelStates = data.channels;
      showChannelLinks();
      if (info) info.textContent = Object.values(CHANNELS).map(ch => {
        const st = channelStates[ch.key];
        if (!st) return ch.label + ': belum diketahui';
        if (st.connected !== true) return ch.label + ': belum terhubung';
        const quota = [st.todayUploaded,st.dailyLimit].every(n => Number.isSafeInteger(n) && n >= 0)
          ? st.todayUploaded + '/' + st.dailyLimit + ' terpakai' +
            (st.todayUploaded >= st.dailyLimit ? ' — batas tercapai menurut TubeBot' : '')
          : 'kuota tidak diketahui';
        return ch.label + ': terhubung · ' + quota;
      }).join('\n');
      return true;
    } catch {
      channelStates = {};
      showChannelLinks();
      if (info) info.textContent = 'Status TubeBot tidak tersedia. Pengiriman ditahan.';
      return false;
    }
  })().finally(() => { statusInFlight = undefined; });
  return statusInFlight;
}

function showConnection() {
  by('zara-status').textContent = isConnected()
    ? 'Sesi NEXORA diizinkan. Biarkan tab izin terbuka selama pengiriman.'
    : 'Belum ada izin sesi. Hubungkan NEXORA, lalu pilih “Izinkan 9Tube pada sesi ini”.';
  const auto = by('zara-auto');
  if (auto) {
    auto.disabled = !isConnected();
    if (!isConnected()) auto.checked = false;
  }
}
function disconnect(message = needsSession) {
  connected = false; grantUntil = 0;
  for (const waiter of pending.values()) waiter.reject(Error(message));
  pending.clear();
  showConnection();
  by('zara-status').textContent = message;
}

export function setupZara(onChange = () => {}) {
  by('zara-connect').onclick = () => {
    disconnect();
    popup = window.open(office + '/zara.html', 'nexora-zara', 'width=690,height=740');
    by('zara-status').textContent = popup
      ? 'Memeriksa izin tersimpan. Jika diminta, pilih “Izinkan 9Tube pada sesi ini”.'
      : 'Izinkan pop-up dari 9Tube untuk menghubungkan NEXORA.';
  };
  const btn = by('zara-refresh-channels');
  if (btn) btn.onclick = () => refreshChannelsStatus();
  function checkPopup() {
    if (connected && !isConnected()) { disconnect('Izin sesi berakhir atau tab NEXORA ditutup. Hubungkan NEXORA kembali.'); return; }
    if (isConnected()) popup.postMessage({type:'zara-ping'}, office);
  }
  window.addEventListener('focus', checkPopup);
  document.addEventListener('visibilitychange', checkPopup);
  window.addEventListener('message', e => {
    if (!popup || popup.closed || e.origin !== office || e.source !== popup) return;
    if (e.data?.type === 'zara-ready') { popup.postMessage({type:'zara-ping'}, office); return; }
    if (e.data?.type === 'zara-disconnected') { disconnect(); return; }
    if (e.data?.type === 'zara-connected') {
      // Only an explicitly approved, bounded grant from the expected popup.
      const until = e.data.expiresAt;
      if (!Number.isFinite(until) || until <= Date.now() || until > Date.now() + GRANT_MS) {
        disconnect('Izin sesi tidak valid atau versi NEXORA belum diperbarui. Hubungkan kembali.');
        return;
      }
      const wasConnected = isConnected();
      if (wasConnected && until > grantUntil) return; // never extend silently
      connected = true;
      grantUntil = until;
      showConnection();
      if (!wasConnected) { onChange(); refreshChannelsStatus(); }
      return;
    }
    if (e.data?.type !== 'zara-ticket') return;
    const waiter = pending.get(e.data.id);
    if (!waiter) return;
    pending.delete(e.data.id);
    if (!isConnected()) { waiter.reject(Error(needsSession)); disconnect(); return; }
    if (e.data.errorCode === 'TEMPORARY') {
      waiter.reject(Error('NEXORA belum dapat merespons. Izin sesi belum dicabut; coba kirim video ini lagi.'));
      return;
    }
    const ticket = e.data.data?.ticket;
    if (e.data.error || typeof ticket !== 'string' || !ticket.trim()) {
      const reason = 'Izin pengiriman tidak diterima. Periksa sesi CEO di NEXORA.';
      waiter.reject(Error(reason));
      disconnect(reason);
    } else waiter.resolve({ticket});
  });
  showConnection();
  if (by('zara-channels-info')) refreshChannelsStatus();
}

export function runClientQC(row, blob, target) {
  const issues = [];
  if (!blob?.size) issues.push('File MP4 tidak ditemukan di IndexedDB');
  else if (blob.size > 52428800) issues.push('Ukuran MP4 melebihi batas 50 MiB');
  if (!row.title || String(row.title).trim().length < 5) issues.push('Judul produk tidak valid');
  const desc = productDescription(row);
  if (!/commission|affiliate|afiliado|comiss/i.test(desc)) issues.push('Pengungkapan afiliasi belum ada');
  if (row.link) {
    try {
      const url = new URL(row.link);
      if (!['https:', 'http:'].includes(url.protocol)) throw Error('unsupported URL');
      if (!desc.includes(row.link)) issues.push('Deskripsi tidak memuat link afiliasi asli');
    } catch { issues.push('Link afiliasi tidak valid'); }
  }
  if (!['US','BR'].includes(target.country) || row.country !== target.country ||
      row.channelKey !== target.key || row.narrationLang !== target.narrationLang ||
      row.localeCode !== target.localeCode) {
    issues.push('Pasar, channel, atau bahasa video tidak sesuai; periksa video dan Excel sebelum mengirim');
  }
  if (row.renderedMarket && row.renderedMarket !== target.key) issues.push('Video dirender untuk pasar berbeda');
  return issues;
}

function authorize(metadata) {
  if (!isConnected()) throw Error(needsSession);
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      if (!isConnected()) { disconnect(); reject(Error(needsSession)); return; }
      // A suspended mobile tab or slow RPC is not an expired grant.
      // No upload has started. Ignore a late reply; require explicit retry.
      reject(Error('Respons izin NEXORA terlambat. Buka tab NEXORA, kembali ke 9Tube, lalu coba lagi tanpa menghubungkan ulang.'));
    }, Math.min(TICKET_TIMEOUT_MS, Math.max(0, grantUntil - Date.now())));
    pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
    try { popup.postMessage({ type: 'zara-authorize', id, metadata }, office); }
    catch (err) { pending.delete(id); clearTimeout(timer); disconnect(); reject(Error(needsSession)); }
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
  const data = await response.json().catch(() => null);
  if (response.status === 401) disconnect();
  if (!response.ok || !data || data.ok === false || data.error) {
    if (response.status === 429 || /quota|kuota|daily.limit|batas harian/i.test(data?.error || ''))
      throw Error('Batas unggah dilaporkan TubeBot. Periksa kembali kuota sebelum melanjutkan.');
    throw Error('TubeBot gagal pada tahap ' + action + ' (HTTP ' + response.status + '). Periksa riwayat Zara.');
  }
  return data;
}

export async function deliver(row, blob, progress, options = {}) {
  if (!isConnected()) { disconnect(); throw Error(needsSession); }
  if (!await refreshChannelsStatus()) throw Error('Tidak dapat memeriksa kuota. Tekan Cek Status Channel.');
  const target = resolveTargetChannel(row, options.mode);
  // Do not schedule on a server that cannot guarantee persistent slots.
  if (options.schedulePublish && !target.durableScheduling)
    throw Error('Penjadwalan ditahan: TubeBot belum mengonfirmasi slot permanen. Pilih privat atau tunggu perbaikan server.');
  // Limit each run as well if TubeBot returns a stale counter.
  const budget = options.budget || new Map();
  const left = Math.min(target.available, budget.get(target.channelId) ?? Infinity);
  if (left < 1) throw Error('Batas unggah ' + target.label + ' tercapai. Periksa kuota TubeBot sebelum mencoba lagi.');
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
  const hasResult = value => value.videoId || ['verified','review','uploading'].includes(value.state);
  const confirmResultChannel = result => {
    if ((result.state === 'verified' || result.videoId) && result.channelId !== target.channelId) {
      return {state:'review', note:'TubeBot belum membuktikan ID channel hasil unggahan. Periksa riwayat sebelum mencoba lagi.'};
    }
    return result;
  };
  const prepare = async () => {
    const result = await call(ticket, 'prepare', target, options);
    if (hasResult(result)) return confirmResultChannel(result);
    if (result.channelId && result.channelId !== target.channelId) throw Error('Tujuan TubeBot tidak sesuai.');
    return result;
  };
  let job = await prepare();
  if (hasResult(job)) return job;
  if (!job.uploadUrl && job.staged !== true) throw Error('TubeBot belum mengonfirmasi penyimpanan MP4.');
  if (job.uploadUrl && job.staged !== true) {
    progress(`Vira menyimpan MP4 privat ke Supabase Storage untuk ${target.label}…`);
    let res;
    try {
      res = await fetch(job.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: blob, signal: AbortSignal.timeout(150000) });
    } catch (err) {
      if (err.name === "AbortError") throw err;
      // Check storage after a lost mobile reply, without repeating the PUT.
    }
    if (!res?.ok) {
      job = await prepare();
      if (hasResult(job)) return job;
      if (job.staged !== true) throw Error('MP4 belum tersimpan. Coba kirim ulang.');
    }
  }
  progress(`Zara QC & mengunggah ke ${target.label} (${target.channelId || 'OAuth'})…`);
  if (!isConnected()) throw Error(needsSession);
  // Persist a conservative checkpoint before the irreversible request.
  await options.beforeSend?.();
  if (!isConnected()) throw Error(needsSession);
  budget.set(target.channelId, left - 1);
  // A lost reply does not prove YouTube failed. Never blindly resubmit.
  try {
    const result = await call(ticket, 'send', target, options);
    if (result.channelId && result.channelId !== target.channelId) throw Error('Channel berbeda. Periksa riwayat.');
    return confirmResultChannel(result);
  } catch (err) {
    return {state:'review', note:err.message + ' Periksa riwayat Zara dan YouTube Studio sebelum mencoba lagi.'};
  }
}
