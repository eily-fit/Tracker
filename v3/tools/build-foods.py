"""Builds v3/data/foods.json, FitPro 3's own copy of the food database.

Source: the Health Ministry's Tzameret data with the everyday names, as prepared for the old app
(v2/tzameret.json). Run once when the source changes:  python3 v3/tools/build-foods.py
After this, FitPro 3 reads only its own data/foods.json.

Output (all values per 100 g):
  foods:    [id, name, kcal, protein, carbs, fat, [unitIndex, grams, unitIndex, grams, ...]]
  units:    unit names (unitIndex points here)
  basics:   [everyday name, other names, food id, default unit, default grams, cooked]
  families: [family name, default food id, [food ids]]   (used for "החלף סוג")
"""
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', '..', 'v2', 'tzameret.json')
OUT = os.path.join(HERE, '..', 'data', 'foods.json')

d = json.load(open(SRC, encoding='utf-8'))
hidden = set(d['hidden'])
units = d['units']

# Meat and fish are counted in grams or pieces, never in cups or spoons.
MEAT = re.compile(r'עוף|פרגית|חזה|שוק|כרעיים|בשר|סטייק|אנטריקוט|קבב|קציצ|המבורגר|שניצל|הודו|שווארמה|כבד|דג|סלמון|טונה|אמנון|לברק|דניס|בקלה|נקניק|פסטרמה')
SPOONCUP = {i for i, u in enumerate(units) if u.startswith(('כוס', 'כף', 'כפית', 'מצקת'))}

foods = []
for f in d['foods']:
    fid, name, kc, p, c, fat, pairs = f
    if fid in hidden:
        continue
    if MEAT.search(name):
        pairs = [x for i in range(0, len(pairs), 2) for x in (pairs[i], pairs[i + 1]) if pairs[i] not in SPOONCUP]
    foods.append([fid, name, kc, p, c, fat, pairs])

ids = {f[0] for f in foods}
basics = [b for b in d['basics'] if b[2] in ids]
families = []
for name, dflt, members in d['families']:
    members = [m for m in members if m in ids]
    if len(members) > 1:
        families.append([name, dflt if dflt in ids else members[0], members])

out = {'v': d['v'], 'units': units, 'foods': foods, 'basics': basics, 'families': families}
json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f"{len(foods)} foods, {len(basics)} everyday names, {len(families)} families -> {OUT}")
