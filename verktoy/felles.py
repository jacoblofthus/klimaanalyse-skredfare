"""Felles hjelpefunksjoner for skriptene som kjøres av GitHub Actions."""
import base64, http.client, json, os, time, urllib.error, urllib.request

UA = "klimaanalyse-skredfare/1.0 (github.com/jacoblofthus/klimaanalyse-skredfare)"


def hent_json(url, bruker=None, forsok=5, timeout=180):
    """GET med nye forsøk ved nettverksfeil og HTTP 429/5xx. 404 og 412 gir None (ingen data)."""
    hode = {"User-Agent": UA, "Accept": "application/json"}
    if bruker:
        hode["Authorization"] = "Basic " + base64.b64encode(f"{bruker}:".encode()).decode()
    for i in range(forsok):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=hode), timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (404, 412):
                return None
            if e.code not in (429, 500, 502, 503, 504) or i == forsok - 1:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.IncompleteRead):
            if i == forsok - 1:
                raise
        time.sleep(min(60, 5 * 2 ** i))


def skriv_json(sti, data):
    os.makedirs(os.path.dirname(sti), exist_ok=True)
    tmp = sti + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, sti)
