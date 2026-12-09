import csv
import io
import json
import zipfile
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlsplit

import openpyxl
import xlrd

LIMIT = 4 * 1024 * 1024
MAX_PRODUCTS = 1000
XLS_MAGIC = bytes.fromhex("D0CF11E0A1B11AE1")
REQUIRED = {"nama produk", "link komisi ekstra"}
AFFILIATE_HOSTS = {"s.shopee.co.id", "shope.ee"}


def string(value):
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value if value is not None else "").strip()


def header_key(value):
    return " ".join(string(value).lstrip("\ufeff").casefold().split())


def affiliate_link(value):
    try:
        url = urlsplit(value)
        return value if url.scheme == "https" and url.netloc.lower() in AFFILIATE_HOSTS and url.path.strip("/") else ""
    except ValueError:
        return ""


@contextmanager
def open_sheets(data):
    if data.startswith(b"PK"):
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(info.file_size for info in archive.infolist()) > 24 * 1024 * 1024:
                raise ValueError("Ukuran isi Excel terlalu besar.")
        book = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        try:
            yield ((sheet.title, sheet.values) for sheet in book.worksheets)
        finally:
            book.close()
    elif data.startswith(XLS_MAGIC):
        book = xlrd.open_workbook(file_contents=data, on_demand=True)
        try:
            yield ((sheet.name, (sheet.row_values(i) for i in range(sheet.nrows))) for sheet in book.sheets())
        finally:
            book.release_resources()
    else:
        encoding = "utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
        try:
            content = data.decode(encoding)
        except UnicodeError as exc:
            raise ValueError("Gunakan CSV UTF-8 atau file Excel yang valid.") from exc
        try:
            dialect = csv.Sniffer().sniff(content[:4096], delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel
        yield (("CSV", csv.reader(io.StringIO(content, newline=""), dialect, strict=True)),)


def optional_image_url(row):
    for col in ("gambar", "image", "image url", "foto produk", "link gambar", "thumbnail"):
        val = row.get(col, "")
        if not val:
            continue
        try:
            url = urlsplit(val)
            if url.scheme in ("https", "http") and url.netloc:
                return val[:1000]
        except ValueError:
            continue
    return ""


def products(data):
    results, seen = [], set()
    skipped = {"duplicate": 0, "invalid": 0}
    with open_sheets(data) as sheets:
        for sheet, rows in sheets:
            headers = None
            for number, cells in enumerate(rows, 1):
                if number > 20000:
                    raise ValueError("Batasi setiap lembar hingga 20.000 baris.")
                if headers is None:
                    fields = [header_key(cell) for cell in cells]
                    if REQUIRED.issubset(fields):
                        headers = fields
                    continue
                row = dict(zip(headers, map(string, cells)))
                if not any(row.values()):
                    continue
                title = row.get("nama produk", "")
                link = affiliate_link(row.get("link komisi ekstra", ""))
                if not title or not link:
                    skipped["invalid"] += 1
                    continue
                product_id = row.get("id produk", "")
                key = product_id or link
                if key in seen:
                    skipped["duplicate"] += 1
                    continue
                seen.add(key)
                image_url = optional_image_url(row)
                description = (row.get("deskripsi") or row.get("description") or row.get("spesifikasi") or "")[:600]
                category = (row.get("kategori") or row.get("category") or "")[:120]
                results.append({
                    "id": product_id, "title": title[:500], "price": row.get("harga", "")[:80],
                    "shop": row.get("nama toko", "")[:160], "link": link,
                    "productUrl": row.get("link produk", ""), "image": image_url,
                    "description": description, "category": category,
                    "sheet": sheet, "line": number
                })
                if len(results) > MAX_PRODUCTS:
                    raise ValueError("Maksimal 1.000 produk per file.")
    if not results:
        raise ValueError("Tidak ada produk valid. Periksa kolom Nama Produk dan Link Komisi Ekstra.")
    return {"products": results, "skipped": skipped}


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if not 0 < size <= LIMIT:
                raise ValueError("Pilih file CSV, XLS, atau XLSX hingga 4 MB.")
            result = products(self.rfile.read(size))
            code = 200
        except ValueError as exc:
            result, code = {"error": str(exc)}, 400
        except (OSError, csv.Error, zipfile.BadZipFile, xlrd.XLRDError, openpyxl.utils.exceptions.InvalidFileException):
            result, code = {"error": "File tidak dapat dibaca. Pilih CSV, XLS, atau XLSX yang valid."}, 400
        body = json.dumps(result, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)
