import io
import json
import re
import zipfile
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse

import openpyxl
import xlrd

LIMIT = 4 * 1024 * 1024

CHANNEL_PRESETS = {
    "US": {
        "country": "US",
        "localeCode": "US_USD_en",
        "narrationLang": "en-US",
        "voiceId": "en-US-AriaNeural",
        "channelKey": "nexora_finds_usa",
        "channelName": "Nexora Finds USA",
    },
    "BR": {
        "country": "BR",
        "localeCode": "BR_BRL_en",
        "narrationLang": "pt-BR",
        "voiceId": "pt-BR-FranciscaNeural",
        "channelKey": "nexora_ofertas_brasil",
        "channelName": "Nexora Ofertas Brasil",
    },
}


def detect_country(row, sheet_name):
    explicit = (
        row.get("country")
        or row.get("negara")
        or row.get("market")
        or row.get("region")
        or row.get("channel")
        or ""
    ).strip().casefold()
    price_raw = (row.get("discount price") or row.get("origin price") or row.get("price") or "").strip().casefold()
    currency_col = (row.get("currency") or "").strip().casefold()
    link = (row.get("promotion url") or "").strip()
    sheet = (sheet_name or "").strip().casefold()

    def unknown(reason="unassigned"):
        return {
            "country": "UNKNOWN",
            "localeCode": "",
            "narrationLang": "",
            "voiceId": "",
            "channelKey": "",
            "channelName": "",
            "detectionSource": reason,
        }

    # Explicit, recognized target names only. Substrings such as "us" in
    # "Australia" or "br" in "Britain" are not valid country evidence.
    normalized = re.sub(r"[\s_-]+", " ", explicit).strip()
    aliases = {
        "us": "US", "usa": "US", "united states": "US",
        "united states of america": "US", "nexora finds usa": "US", "us usd en": "US",
        "br": "BR", "brasil": "BR", "brazil": "BR",
        "nexora ofertas brasil": "BR", "br brl en": "BR",
    }
    explicit_market = aliases.get(normalized)
    if explicit and not explicit_market:
        return unknown("unsupported")

    # Record only region-specific evidence; generic "$" and ".com" are
    # insufficient to infer a market. Conflicting evidence requires review.
    signals = set()
    if explicit_market:
        signals.add(explicit_market)
    if re.search(r"\bbrl\b", price_raw + " " + currency_col) or "r$" in price_raw:
        signals.add("BR")
    if re.search(r"\busd\b", price_raw + " " + currency_col) or "us$" in price_raw:
        signals.add("US")
    if re.search(r"\b(brasil|brazil|brl|br)\b", sheet.replace("_", " ")):
        signals.add("BR")
    if re.search(r"\b(usa|us|usd|united states)\b", sheet.replace("_", " ")):
        signals.add("US")
    try:
        hostname = (urlparse(link).hostname or "").lower()
        if hostname.endswith(".com.br"):
            signals.add("BR")
    except ValueError:
        pass

    if len(signals) != 1:
        return unknown("conflicting" if len(signals) > 1 else "unassigned")
    market = signals.pop()
    return dict(CHANNEL_PRESETS[market], detectionSource="explicit" if explicit_market else "auto_" + market.lower())


def products(data):
    if data.startswith(b"PK"):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(f.file_size for f in archive.infolist()) > 24 * 1024 * 1024:
                raise ValueError("Ukuran isi Excel terlalu besar.")
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        sheets = ((s.title, s.values) for s in book.worksheets)
    else:
        book = xlrd.open_workbook(file_contents=data, on_demand=True)
        sheets = ((s.name, (s.row_values(i) for i in range(s.nrows))) for s in book.sheets())
    output = []
    try:
        for sheet, rows in sheets:
            fields = []
            for number, cells in enumerate(rows, 1):
                if number > 20000:
                    raise ValueError("Batasi setiap lembar hingga 20.000 baris.")
                if not fields:
                    header = [str(c or "").strip().casefold() for c in cells]
                    if "product desc" in header and ("image url" in header or "video url" in header):
                        fields = header
                    continue
                row = dict(zip(fields, (str(v if v is not None else "").strip() for v in cells)))
                if not any(row.values()):
                    continue
                market = detect_country(row, sheet)
                output.append(
                    dict(
                        title=row.get("product desc", ""),
                        price=row.get("discount price") or row.get("origin price") or row.get("price") or "",
                        image=row.get("image url", ""),
                        video=row.get("video url", ""),
                        link=row.get("promotion url", ""),
                        sheet=sheet,
                        line=number,
                        **market,
                    )
                )
                if len(output) > 1000:
                    raise ValueError("Maksimal 1.000 produk per file.")
    finally:
        (book.close if hasattr(book, "close") else book.release_resources)()
    if not output:
        raise ValueError("Produk tidak ditemukan. Periksa kolom Product Desc dan Image Url atau Video Url.")
    return output

class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 < size <= LIMIT:
                raise ValueError("Pilih file XLS atau XLSX hingga 4 MB.")
            result = {"products": products(self.rfile.read(size))}
            code = 200
        except ValueError as exc:
            result, code = {"error": str(exc)}, 400
        except Exception:
            result, code = {"error": "Excel tidak dapat dibaca. Pilih file XLS atau XLSX yang valid."}, 400
        body = json.dumps(result, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)
