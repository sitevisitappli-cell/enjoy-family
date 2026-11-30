#!/usr/bin/env python3
"""Récupère la trace de la balise Garmin (MapShare MOFBEF4O2W) et écrit maquette/track.json.

Préfigure le futur endpoint /api/track du Worker Cloudflare.
Ne conserve ni le nom du titulaire ni l'IMEI.
Usage : python3 outils/maj_trace.py
"""
import json
import pathlib
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

FEED = "https://eur-share.explore.garmin.com/Feed/Share/MOFBEF4O2W?d1=2026-11-30T00:00Z"
OUT = pathlib.Path(__file__).resolve().parent.parent / "maquette" / "track.json"
NS = "{http://www.opengis.net/kml/2.2}"


def main():
    req = urllib.request.Request(FEED, headers={"User-Agent": "boat-tracker/0.1"})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())

    points = []
    for pm in root.iter(NS + "Placemark"):
        when = pm.find(f"{NS}TimeStamp/{NS}when")
        if when is None:
            continue
        d = {x.get("name"): (x.findtext(NS + "value") or "") for x in pm.iter(NS + "Data")}
        if d.get("Valid GPS Fix", "True") != "True":
            continue
        kmh = float(d["Velocity"].split()[0])
        cog = float(d["Course"].split()[0])
        ev = d.get("Event", "")
        points.append([
            when.text,
            round(float(d["Latitude"]), 5),
            round(float(d["Longitude"]), 5),
            round(kmh / 1.852, 1),
            cog,
            "on" if "turned on" in ev else "off" if "turned off" in ev else "",
        ])

    points.sort(key=lambda p: p[0])
    data = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "points": points}
    OUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    last = points[-1] if points else None
    print(f"{len(points)} points -> {OUT}")
    if last:
        print(f"dernier point : {last[0]}  {last[1]}, {last[2]}  {last[3]} nd  {last[4]}°")


if __name__ == "__main__":
    main()
