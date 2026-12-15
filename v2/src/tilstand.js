/* Prosjekttilstand og lagring. Ren logikk uten DOM; lager (localStorage) sendes inn. */
(function (root) {
  "use strict";
  const FEIL_FIL = "Filen er ikke en prosjektfil fra Klimaanalyse skredfare versjon 2.";
  const NOKKEL = "avk2-prosjekt-";
  const tall = v => typeof v === "number" && isFinite(v);
  const VARIGHETER = ["1-3t", "6-24t", "1-3d"];
  const lagerEllerStandard = l => l || (typeof localStorage !== "undefined" ? localStorage : null);

  function nyttProsjekt({ navn, nord, ost }) {
    return {
      versjon: 2,
      id: Date.now().toString(36),
      navn: navn || "",
      nord: nord === undefined ? null : nord,       // null til punktet er valgt
      ost: ost === undefined ? null : ost,
      skredtyper: [],
      tilvalg: [],
      krav: null,
      losne: { hFra: null, hTil: null, celler: [], forventningSpenn: null, begrunnelse: "", felt: null },
      temaer: {},
      endret: new Date().toISOString(),
    };
  }

  function starttrinnFerdig(p, n) {
    if (n === 1) return p.skredtyper.length > 0 && tall(p.nord) && tall(p.ost);
    if (n === 2) return !!p.krav;
    if (n === 3) {
      const l = p.losne;
      const f = l.felt;
      const feltOk = !!f && tall(f.arealKm2) && f.arealKm2 > 0 && VARIGHETER.includes(f.varighet);
      return tall(l.hFra) && tall(l.hTil) && l.hFra <= l.hTil && l.celler.length > 0 && (!p.skredtyper.includes("jord") || feltOk);
    }
    return false;
  }

  function temaStatus(p, temaId) {
    const t = p.temaer[temaId];
    if (!t) return "ikke_startet";
    if (typeof t.vurdering === "string" && t.vurdering.trim() !== "") return "vurdert";
    if (t.vist) return "vist";
    if (t.forventning !== undefined && t.forventning !== null && t.forventning !== "") return "forventning";
    return "ikke_startet";
  }

  // register: liste eller objekt av {id?, skredtyper: {sno|sorpe|jord|stein: "std"|...}}
  function aktiveTemaer(p, register) {
    const poster = Array.isArray(register)
      ? register.map(t => [t.id, t])
      : Object.entries(register).map(([id, t]) => [t.id || id, t]);
    const valg = p.tilvalg || [];
    return poster
      .filter(([id, t]) => {
        const type = st => (t.skredtyper && t.skredtyper[st]) || "";
        // Tilvalg teller bare for temaer som hører til en valgt skredtype; tilvalg beholdes når skredtypen velges bort.
        return p.skredtyper.some(st => type(st) === "std") || (valg.includes(id) && p.skredtyper.some(st => type(st) === "std" || type(st) === "valg"));
      })
      .map(([id]) => id);
  }

  function oppdater(p, sti, verdi) {
    const deler = sti.split(".");
    if (deler.some(d => d === "__proto__" || d === "constructor" || d === "prototype")) throw new Error("Ugyldig sti: " + sti);
    const ut = Object.assign({}, p);
    let kopi = ut, orig = p;
    deler.forEach((d, i) => {
      if (i === deler.length - 1) { kopi[d] = verdi; return; }
      const neste = orig && typeof orig[d] === "object" && orig[d] !== null ? orig[d] : {};
      kopi[d] = Array.isArray(neste) ? neste.slice() : Object.assign({}, neste);
      kopi = kopi[d]; orig = neste;
    });
    ut.endret = new Date().toISOString();
    return ut;
  }

  function lagre(p, lager) {
    lagerEllerStandard(lager).setItem(NOKKEL + p.id, tilJson(p));
  }
  function hentProsjekt(id, lager) {
    const s = lagerEllerStandard(lager).getItem(NOKKEL + id);
    if (s === null || s === undefined) return null;
    try { return fraJson(s); } catch (e) { return null; }
  }
  function listProsjekter(lager) {
    const l = lagerEllerStandard(lager);
    const ut = [];
    for (let i = 0; i < l.length; i++) {
      const k = l.key(i);
      if (!k || !k.startsWith(NOKKEL)) continue;
      const p = hentProsjekt(k.slice(NOKKEL.length), l);
      if (p) ut.push({ id: p.id, navn: p.navn, endret: p.endret });
    }
    return ut;
  }

  const tilJson = p => JSON.stringify(p, null, 2);
  function fraJson(s) {
    let p;
    try { p = JSON.parse(s); } catch (e) { throw new Error(FEIL_FIL); }
    const ok = p && typeof p === "object" && p.versjon === 2 && typeof p.id === "string" && p.id
      && (p.nord == null || tall(p.nord)) && (p.ost == null || tall(p.ost)) && Array.isArray(p.skredtyper)
      && p.losne && typeof p.losne === "object" && Array.isArray(p.losne.celler)
      && p.temaer && typeof p.temaer === "object" && !Array.isArray(p.temaer);
    if (!ok) throw new Error(FEIL_FIL);
    if (!Array.isArray(p.tilvalg)) p.tilvalg = [];
    if (p.nord == null) p.nord = null;                     // prosjekt uten punkt (lagret før trinn 1 er ferdig)
    if (p.ost == null) p.ost = null;
    return p;
  }

  const api = { VARIGHETER, nyttProsjekt, starttrinnFerdig, temaStatus, aktiveTemaer, oppdater, lagre, hentProsjekt, listProsjekter, tilJson, fraJson };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AVKTilstand = api;
})(typeof self !== "undefined" ? self : this);
