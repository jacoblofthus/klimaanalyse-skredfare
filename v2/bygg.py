"""Bygger v2/index.html: én frittstående fil med skript, CSS og data innebygd."""
import base64, json, os, re
HER = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HER, "src")
# Tredjepartsbiblioteker (v2/vendor) og data (v2/data) ligger i repoet, så bygget kan gjentas uten andre mapper.
# vendor: plotly.js-dist-min 2.35.2, Leaflet 1.9.4, docx (IIFE). data: landsraster, klimaprofiler (kss), kommunegrenser og testpunkt fra versjon 1.
VENDOR = os.path.join(HER, "vendor")
D = os.path.join(HER, "data")
les = lambda f: open(f, encoding="utf-8").read()
b64 = lambda f: base64.b64encode(open(f, "rb").read()).decode()
kompakt = lambda o: json.dumps(o, separators=(",", ":"))
skript = lambda kode: "<script>" + kode.replace("</script", "<\\/script") + "</script>"

DATA = (
    "window.AVK2_RAST=" + kompakt({"indeks": json.load(open(f"{D}/rast_indeks.json")), "data": b64(f"{D}/rast_alle.gz")}) + ";"
    + f'window.AVK2_KSS_GZ="{b64(D + "/kss.json.gz")}";'
    + f'window.AVK2_KOMM_GZ="{b64(D + "/kommuner.json.gz")}";'
    + "window.AVK2_SNOREG=" + kompakt(json.load(open(f"{SRC}/data/snoskredregioner.json"))) + ";"
    + "window.AVK2_TESTPUNKT=" + kompakt(json.load(open(f"{D}/testpunkt.json"))) + ";"
)
EKSTERN = {"lib/docx.iife.js": f"{VENDOR}/docx.iife.js", "lib/leaflet.js": f"{VENDOR}/leaflet.js", "plotly.min.js": f"{VENDOR}/plotly.min.js"}

s = les(f"{SRC}/side.html")
s = s.replace('<link rel="stylesheet" href="lib/leaflet.css">', "<style>" + les(f"{VENDOR}/leaflet.css") + "</style>")

def bytt(m):
    navn = m.group(1)
    if navn == "data.js": return skript(DATA)
    return skript(les(EKSTERN.get(navn) or os.path.join(SRC, navn)))
s = re.sub(r'<script src="([^"]+)"></script>', bytt, s)
assert not re.search(r'<script src=|<link rel="stylesheet"', s), "ubrukt ekstern referanse"
open(f"{HER}/index.html", "w", encoding="utf-8").write(s)
print(round(len(s.encode()) / 1e6, 1), "MB")
