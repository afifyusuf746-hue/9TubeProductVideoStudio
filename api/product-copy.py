import json
import os
import re
import shutil
import tempfile
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL = "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/6849e9f43f1a64e4604f0ef9d23adc8af4b4508f/"
CACHE = "/tmp/9tube-smollm2-360-int8"
_lock = threading.Lock()
_model = None

def asset(name):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=os.path.dirname(path), delete=False) as tmp:
            try:
                with urllib.request.urlopen(MODEL + name, timeout=40) as remote:
                    shutil.copyfileobj(remote, tmp, length=1024 * 1024)
                tmp.flush()
                os.replace(tmp.name, path)
            finally:
                if os.path.exists(tmp.name):
                    os.unlink(tmp.name)
    return path

def load_model():
    global _model
    with _lock:
        if _model is None:
            options = ort.SessionOptions()
            options.intra_op_num_threads = 2
            options.inter_op_num_threads = 1
            options.enable_cpu_mem_arena = False
            with urllib.request.urlopen(MODEL + "onnx/model_int8.onnx", timeout=45) as weights:
                session = ort.InferenceSession(weights.read(), sess_options=options, providers=["CPUExecutionProvider"])
            tokenizer = Tokenizer.from_file(asset("tokenizer.json"))
            with open(asset("config.json")) as handle:
                config = json.load(handle)
            _model = session, tokenizer, config
    return _model

def compose(title, price):
    session, tokenizer, config = load_model()
    title = title.replace("<|", "").replace("|>", "")
    prompt = ("<|im_start|>system\nWrite short English voiceovers. Simplify keyword-heavy listing titles. "
              "Use only facts explicitly written in the title. Never add benefits, performance claims or prices. "
              "Output only spoken words.<|im_end|>\n"
              "<|im_start|>user\nItem: Ceramic Coffee Mug Blue 300 ml Handle<|im_end|>\n"
              "<|im_start|>assistant\nTake a look at this blue ceramic coffee mug. It has a handle and holds 300 milliliters.<|im_end|>\n"
              "<|im_start|>user\nItem: USB Desk Fan Rechargeable 3 Speed Folding Black<|im_end|>\n"
              "<|im_start|>assistant\nThis black USB desk fan folds up. It is rechargeable and offers three speeds.<|im_end|>\n"
              "<|im_start|>user\nItem: " + title + "<|im_end|>\n<|im_start|>assistant\n")
    ids = np.array([tokenizer.encode(prompt, add_special_tokens=False).ids], dtype=np.int64)
    n = ids.shape[1]
    width = config["hidden_size"] // config["num_attention_heads"]
    feeds = {i.name:np.zeros((1,config["num_key_value_heads"],0,width),dtype=np.float32)
             for i in session.get_inputs() if i.name.startswith("past_key_values.")}
    names = {i.name for i in session.get_inputs()}
    generated = []
    for _ in range(72):
        feeds["input_ids"] = ids
        feeds["attention_mask"] = np.ones((1,n), np.int64)
        if "position_ids" in names:
            feeds["position_ids"] = np.arange(n-ids.shape[1],n,dtype=np.int64)[None,:]
        outputs = session.run(None,feeds)
        token = int(outputs[0][0,-1].argmax())
        if token in {config["eos_token_id"],tokenizer.token_to_id("<|im_end|>")}:
            break
        generated.append(token)
        ids = np.array([[token]],dtype=np.int64)
        for meta, value in zip(session.get_outputs()[1:],outputs[1:]):
            feeds[meta.name.replace("present.","past_key_values.")] = value
        n += 1
    script = tokenizer.decode(generated,skip_special_tokens=True).strip().strip('"').strip()
    if len(script.split()) < 4:
        raise ValueError("Naskah terlalu pendek.")
    return grounded_script(script, title, price)

def grounded_script(draft, title, price):
    # Retain generated sentences whose factual vocabulary comes from the listing.
    glue = set("a an and as at be by can carry comes designed do each easily feature features feature find for from get has have here holds in includes into is it its lets look made making meet of offers on or out product provides see take that the these this to up use with you your one two three four five six seven eight nine ten".split())
    def terms(text):
        return re.findall(r"[a-z0-9]+", text.lower())
    def stem(word):
        return word.lower().removesuffix("s")
    source = {stem(w) for w in terms(title)}
    numbers = "zero one two three four five six seven eight nine ten".split()
    for i, word in enumerate(numbers):
        if str(i) in source:
            source.add(word)
        elif word not in source:
            glue.discard(word)
    draft = draft.split("\n\n")[-1].strip().strip('"')
    sentences = re.findall(r"[^.!?]+[.!?](?:\s|$)", draft + " ")
    keep = []
    for sentence in sentences[:3]:
        words = terms(sentence)
        if words and any(stem(w) in source for w in words) and all(w in glue or stem(w) in source for w in words):
            keep.append(sentence.strip())
    if not keep:
        # Choose the longest known product phrase from the model's description.
        words = terms(title)
        phrases = [" ".join(words[start:start+length]) for length in range(min(10,len(words)),2,-1)
                   for start in range(len(words)-length+1)]
        phrase = next((p for p in phrases if " " + p + " " in " " + " ".join(terms(draft)) + " "), None)
        name = phrase if phrase and set(phrase.split()) & set(words[:4]) else " ".join(title.split()[:12])
        keep.append("Take a look at this " + name.strip(" .,!?:") + ".")
    if price:
        keep.append("The listed price is " + price + ".")
    if len(" ".join(keep).split()) < 22:
        keep.append("Check the product listing for the full details.")
    return " ".join(keep)


class handler(BaseHTTPRequestHandler):
    def respond(self, data, code):
        body = json.dumps(data).encode()
        self.send_response(code); self.send_header("Content-Type","application/json")
        self.send_header("Cache-Control","no-store"); self.end_headers(); self.wfile.write(body)

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
            if size < 1 or size > 8192:
                raise ValueError()
            body = json.loads(self.rfile.read(size))
            title = str(body.get("title") or "").strip()[:650]
            price = str(body.get("price") or "").strip()[:60]
            if not title:
                raise ValueError()
        except (ValueError,TypeError,AttributeError):
            return self.respond({"error":"Data produk tidak valid."},400)
        try:
            return self.respond({"script":compose(title,price)},200)
        except Exception as exc:
            print("Product narration unavailable:",type(exc).__name__,str(exc)[:300],flush=True)
            return self.respond({"error":"Model naskah AI belum tersedia. Coba lagi."},503)
