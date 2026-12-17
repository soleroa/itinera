"""Regenerates src/tools/airport-data.json.

Sources: OurAirports airports.csv (public domain, https://ourairports.com/data/) and GeoNames
cities15000.txt (CC BY 4.0, https://download.geonames.org/export/dump/).
Usage: python3 scripts/build-airports.py airports.csv cities15000.txt
"""
import csv, json, math, sys
from pathlib import Path

def km(a, b, c, d):
    a, b, c, d = map(math.radians, (a, b, c, d))
    h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))

cities = []
with open(sys.argv[2], encoding='utf-8') as f:
    for row in (line.split('\t') for line in f):
        # PPLX is a district of a city, not a city.
        if row[7] != 'PPLX' and int(row[14] or 0) > 0:
            cities.append((row[1], float(row[4]), float(row[5]), int(row[14])))

# Where the most populous neighbor is a district of the city the airport is known for.
OVERRIDES = {'VCE': 'Venice'}

out = []
with open(sys.argv[1], encoding='utf-8') as f:
    for a in csv.DictReader(f):
        if a['type'] not in ('large_airport', 'medium_airport') or a['scheduled_service'] != 'yes' or not a['iata_code']:
            continue
        lat, lng = float(a['latitude_deg']), float(a['longitude_deg'])
        # The city an airport serves: the most populous one nearby, discounted by distance.
        best, score, people = a['municipality'].split(' (')[0] or a['name'], 0, 0
        for name, clat, clng, pop in cities:
            if abs(clat - lat) > 1 or abs(clng - lng) > 2:
                continue
            d = km(lat, lng, clat, clng)
            if d <= 80 and pop / (1 + (d / 20) ** 2) > score:
                best, score, people = name, pop / (1 + (d / 20) ** 2), pop
        out.append([a['iata_code'], round(lat, 4), round(lng, 4), a['iso_country'], OVERRIDES.get(a['iata_code'], best), int(a['type'] == 'large_airport'), people])

target = Path(__file__).resolve().parent.parent / 'src/tools/airport-data.json'
target.write_text('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in sorted(out)) + '\n]\n', encoding='utf-8')
print(len(out), 'airports')
