# Regenerates app/journal-fields.js: python3 tools/gen-journal-fields.py
import json, re, html, glob, os, urllib.request
d = json.load(urllib.request.urlopen('https://doc.elitedangereuse.fr/search/search_index.json'))
events = {}
def parse_ul(s, prefix=''):
    out = []
    # walk top-level <li> items of this <ul> content
    depth, i, start = 0, 0, None
    while i < len(s):
        if s.startswith('<li>', i):
            if depth == 0: start = i + 4
            depth += 1; i += 4; continue
        if s.startswith('</li>', i):
            depth -= 1
            if depth == 0 and start is not None:
                item = s[start:i]
                m = re.match(r'(.*?)(<ul>(.*)</ul>)?\s*$', item, re.S)
                head = html.unescape(re.sub(r'<[^>]+>', '', m.group(1))).strip()
                name = re.match(r'([A-Za-z_][A-Za-z0-9_]*)', head)
                if name:
                    n = name.group(1)
                    desc = head[len(n):].lstrip(' :').strip()
                    out.append((prefix + n, desc[:80]))
                    if m.group(3): out += parse_ul(m.group(3), prefix + n + '.')
            i += 5; continue
        i += 1
    return out
def examples(text):
    vals = {}
    for code in re.findall(r'<pre><code>(.*?)</code></pre>', text, re.S):
        try: obj = json.loads(html.unescape(code))
        except Exception: continue
        def walk(o, p=''):
            if isinstance(o, dict):
                for k, v in o.items():
                    if isinstance(v, (str, int, float, bool)) and not k.endswith('_Localised') and k not in ('timestamp', 'event'): vals.setdefault(p + k, set()).add(str(v))
                    elif isinstance(v, dict): walk(v, p + k + '.')
        walk(obj)
    return vals
for x in d['docs']:
    loc = x['location']
    if '#' not in loc: continue
    title = x['title'].strip()
    t = x['text']
    m = re.search(r'Parameters:</p>\s*<ul>(.*?)</ul>\s*(<p>|<h|$)', t, re.S)
    fields = []
    if m:
        # take the full first-level list including nested
        body = t[m.start(1):]
        # find matching closing for the first <ul>
        depth, j = 1, 0
        while j < len(body) and depth:
            if body.startswith('<ul>', j): depth += 1; j += 4; continue
            if body.startswith('</ul>', j): depth -= 1
            if depth == 0: break
            j += 1
        fields = parse_ul(body[:j])
    ex = examples(t)
    if not fields and not ex: continue
    e = events.setdefault(title, {})
    for f, desc in fields: e.setdefault(f, {'desc': desc, 'examples': []})
    for f, vs in ex.items():
        e.setdefault(f, {'desc': '', 'examples': []})
        e[f]['examples'] = sorted(set(e[f]['examples']) | vs)[:8]
# fields actually seen in this player's journals
D = os.path.expanduser('~/.steam/debian-installation/steamapps/compatdata/359320/pfx/drive_c/users/steamuser/Saved Games/Frontier Developments/Elite Dangerous')
for f in glob.glob(D + '/Journal.*.log'):
    for line in open(f, encoding='utf8', errors='ignore'):
        try: o = json.loads(line)
        except Exception: continue
        e = events.setdefault(o['event'], {})
        for k, v in o.items():
            if k in ('timestamp', 'event') or k.endswith('_Localised'): continue
            if isinstance(v, (str, int, float, bool)):
                r = e.setdefault(k, {'desc': '', 'examples': []})
                if len(r['examples']) < 8 and str(v) not in r['examples']: r['examples'].append(str(v))
# Common values the examples miss
ENUMS = {
    'StationType': ['Coriolis', 'Orbis', 'Ocellus', 'Outpost', 'AsteroidBase', 'Bernal', 'Dodec', 'MegaShip', 'FleetCarrier', 'CraterOutpost', 'CraterPort', 'SurfaceStation', 'OnFootSettlement', 'PlanetaryConstructionDepot', 'SpaceConstructionDepot'],
    'PlanetClass': ['Metal rich body', 'High metal content body', 'Rocky body', 'Icy body', 'Rocky ice body', 'Earthlike body', 'Water world', 'Ammonia world', 'Water giant', 'Gas giant with water based life', 'Gas giant with ammonia based life', 'Sudarsky class I gas giant', 'Sudarsky class II gas giant', 'Sudarsky class III gas giant', 'Sudarsky class IV gas giant', 'Sudarsky class V gas giant', 'Helium rich gas giant', 'Helium gas giant'],
    'StarType': ['O', 'B', 'A', 'F', 'G', 'K', 'M', 'L', 'T', 'Y', 'TTS', 'AeBe', 'W', 'C', 'S', 'MS', 'D', 'DA', 'DB', 'DC', 'N', 'H', 'SupermassiveBlackHole'],
    'TerraformState': ['Terraformable', 'Terraforming', 'Terraformed'],
    'JumpType': ['Hyperspace', 'Supercruise'],
    'ScanType': ['Basic', 'Detailed', 'NavBeacon', 'NavBeaconDetail', 'AutoScan', 'Log', 'Sample', 'Analyse'],
    'LegalStatus': ['Clean', 'IllegalCargo', 'Speeding', 'Wanted', 'Hostile', 'PassengerWanted', 'Warrant', 'Allied', 'Thargoid'],
}
for ev, fs in events.items():
    for f, vals in ENUMS.items():
        if f in fs: fs[f]['examples'] = sorted(set(fs[f]['examples']) | set(vals))
out = {ev: [{'f': k, 'd': v['desc'], 'x': v['examples']} for k, v in fs.items()] for ev, fs in sorted(events.items())}
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'modules', 'elite', 'journal-fields.js'), 'w').write("// Generated by tools/gen-journal-fields.py from the Player Journal docs\n// (doc.elitedangereuse.fr) and fields seen in your journals; don't edit.\n// event -> [{ f: field (dots for nesting), d: description, x: example values }]\nexport const JOURNAL_FIELDS = " + json.dumps(out, ensure_ascii=False) + "\n")
print(len(out), 'events;', sum(len(v) for v in out.values()), 'fields')
print([x['f'] for x in out['Docked']][:20])
print([ (x['f'], x['x'][:3]) for x in out['Docked'] if x['x']][:6])
