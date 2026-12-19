import dns from 'node:dns/promises';
import net from 'node:net';
import { metric } from '@vercel/functions';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

function isPrivateOrReservedIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80:') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }
  return false;
}

async function assertPublicHostname(hostname) {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    throw new Error('Hostname lokal atau internal tidak diizinkan.');
  }

  if (net.isIP(lower)) {
    if (isPrivateOrReservedIp(lower)) {
      throw new Error('Alamat IP privat atau internal tidak diizinkan.');
    }
    return;
  }

  const records = await dns.lookup(lower, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Domain gambar tidak ditemukan (DNS lookup gagal).');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Domain mengarah ke jaringan internal yang tidak diizinkan.');
    }
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawUrl = (searchParams.get('url') || '').trim();

    if (!rawUrl) {
      return Response.json(
        { ok: false, error: 'Parameter URL gambar wajib diisi.' },
        { status: 400 }
      );
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return Response.json(
        { ok: false, error: 'Format URL tidak valid. Pastikan diawali https:// atau http://.' },
        { status: 400 }
      );
    }

    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return Response.json(
        { ok: false, error: 'Hanya URL gambar dengan protokol HTTP atau HTTPS yang didukung.' },
        { status: 400 }
      );
    }

    // Never follow an unchecked redirect: validate every destination and bound the hop count.
    let upstream;
    for (let hop = 0; hop <= 4; hop++) {
      if (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
        throw new Error('Tujuan pengalihan gambar tidak valid.');
      }
      await assertPublicHostname(parsedUrl.hostname);
      upstream = await fetch(parsedUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36'
        },
        signal: AbortSignal.timeout(12000)
      });
      if (![301,302,303,307,308].includes(upstream.status)) break;
      const location = upstream.headers.get('location');
      if (hop === 4 || !location) throw new Error('Pengalihan URL gambar terlalu banyak atau tidak valid.');
      await upstream.body?.cancel();
      parsedUrl = new URL(location, parsedUrl);
    }

    if (!upstream.ok) {
      metric('image_proxy.fetch', 1, { outcome: 'http_error', status: String(upstream.status) });
      return Response.json(
        {
          ok: false,
          error: `URL gambar tidak dapat diakses (server sumber merespons HTTP ${upstream.status}). Pastikan tautan publik dan dapat dibuka langsung, atau unggah file gambar dari perangkat Anda.`
        },
        { status: 422 }
      );
    }

    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      metric('image_proxy.fetch', 1, { outcome: 'not_image' });
      return Response.json(
        {
          ok: false,
          error:
            'URL tersebut bukan file gambar langsung (server mengembalikan halaman web/teks, bukan image/*). Klik kanan pada foto produk lalu pilih "Salin alamat gambar" (Copy image address), atau unggah file gambar dari perangkat Anda.'
        },
        { status: 422 }
      );
    }

    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength === 0) {
      return Response.json(
        { ok: false, error: 'File gambar dari URL tersebut kosong (0 byte).' },
        { status: 422 }
      );
    }

    if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
      return Response.json(
        { ok: false, error: 'Ukuran gambar dari URL melebihi batas 10 MB.' },
        { status: 413 }
      );
    }

    metric('image_proxy.fetch', 1, { outcome: 'success' });
    return new Response(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType.split(';')[0],
        'Cache-Control': 'public, max-age=3600'
      }
    });
  } catch (error) {
    console.error('[api/image-proxy] Failed to fetch image URL:', error?.message);
    metric('image_proxy.fetch', 1, { outcome: 'exception' });
    return Response.json(
      {
        ok: false,
        error: `URL gambar tidak dapat diakses (${error?.message || 'koneksi gagal atau timeout'}). Silakan periksa URL atau unggah gambar langsung dari perangkat Anda.`
      },
      { status: 422 }
    );
  }
}
