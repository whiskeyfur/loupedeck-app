// Builds app/notices.json (shown in the app's Licenses & notices popup) and
// THIRD_PARTY_NOTICES.md: every npm package the app runs with, the native
// libraries bundled inside some of them, and the other notices it needs.
// Run after changing dependencies: npm run notices
// (Native library texts come from Debian's copyright files on this machine.)
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const read = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim()
const licenseText = dir => {
    const f = readdirSync(dir).find(n => /^(licen[cs]e|copying)(\.(md|txt|markdown))?$/i.test(n))
        ?? readdirSync(dir).find(n => /^(licen[cs]e|copying)/i.test(n))
    if (f) return read(path.join(dir, f))
    // Some keep it in the README's License section instead
    const r = readdirSync(dir).find(n => /^readme(\.md)?$/i.test(n))
    const m = r && /^(#+)\s*licen[cs]e\b.*\n([\s\S]*?)(?=^#{1,2}\s|(?![\s\S]))/im.exec(readFileSync(path.join(dir, r), 'utf8'))
    return m?.[2]?.trim() ? `(From the package's README)\n\n${m[2].trim()}` : null
}
const repoUrl = p => {
    let u = typeof p.repository === 'string' ? p.repository : p.repository?.url
    if (u && !u.includes(':')) u = `https://github.com/${u}`
    u = u?.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '')
    return p.homepage || u || `https://www.npmjs.com/package/${p.name}`
}

// npm packages in the production tree (Electron itself is listed separately)
const dirs = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], { cwd: root, encoding: 'utf8' }).trim().split('\n').slice(1)
const seen = new Set(), packages = []
for (const dir of dirs) {
    const p = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const key = `${p.name}@${p.version}`
    if (seen.has(key)) continue
    seen.add(key)
    const license = typeof p.license === 'object' ? p.license.type : p.license ?? (p.licenses ?? []).map(l => l.type).join(' OR ')
    packages.push({ name: p.name, version: p.version, license, url: repoUrl(p), text: licenseText(dir) ?? `(No license file in the package; ${license} applies. See ${repoUrl(p)}.)` })
}
packages.sort((a, b) => a.name.localeCompare(b.name))

// Electron, which runs the app (its own MIT license; Chromium's are in
// node_modules/electron/dist/LICENSES.chromium.html and ship with any build)
const eDir = path.join(root, 'node_modules/electron')
const eVer = JSON.parse(readFileSync(path.join(eDir, 'package.json'), 'utf8')).version
const electron = { name: 'electron', version: eVer, license: 'MIT', url: 'https://www.electronjs.org/',
    text: `${read(path.join(eDir, 'dist/LICENSE'))}\n\nElectron includes Chromium, V8, Node.js, FFmpeg and other components under their own licenses, listed in LICENSES.chromium.html in the Electron distribution (node_modules/electron/dist/LICENSES.chromium.html).` }

// Native libraries bundled inside npm packages, without their own notices there
const deb = pkg => { for (const p of [].concat(pkg)) { const f = `/usr/share/doc/${p}/copyright`; if (existsSync(f)) return read(f) } return null }
const PCRE = `PCRE is a library of functions to support regular expressions whose syntax
and semantics are as close as possible to those of the Perl 5 language.

Written by Philip Hazel. Copyright (c) 1997-2021 University of Cambridge.
Just-in-time compiler: Copyright (c) 2010-2021 Zoltan Herczeg.
Stack-less just-in-time compiler: Copyright (c) 2009-2021 Zoltan Herczeg.

${read(path.join(root, 'licenses/BSD-3-Clause.txt'))}`
const native = [
    // [name, inside, license, source link, Debian package(s) with its notices]
    ['cairo', 'canvas', 'LGPL-2.1 or MPL-1.1', 'https://www.cairographics.org/', 'libcairo2'],
    ['pango', 'canvas', 'LGPL-2.1-or-later', 'https://gitlab.gnome.org/GNOME/pango', 'libpango-1.0-0'],
    ['GLib (glib, gobject, gio, gmodule)', 'canvas', 'LGPL-2.1-or-later', 'https://gitlab.gnome.org/GNOME/glib', ['libglib2.0-0t64', 'libglib2.0-0']],
    ['gdk-pixbuf', 'canvas', 'LGPL-2.1-or-later', 'https://gitlab.gnome.org/GNOME/gdk-pixbuf', 'libgdk-pixbuf-2.0-0'],
    ['librsvg', 'canvas', 'LGPL-2.1-or-later', 'https://gitlab.gnome.org/GNOME/librsvg', 'librsvg2-2'],
    ['GNU FriBidi', 'canvas', 'LGPL-2.1-or-later', 'https://github.com/fribidi/fribidi', 'libfribidi0'],
    ['FreeType', 'canvas', 'FTL or GPL-2.0', 'https://freetype.org/', 'libfreetype6'],
    ['HarfBuzz', 'canvas', 'MIT', 'https://github.com/harfbuzz/harfbuzz', 'libharfbuzz0b'],
    ['Fontconfig', 'canvas', 'MIT-style', 'https://www.freedesktop.org/wiki/Software/fontconfig/', 'libfontconfig1'],
    ['pixman', 'canvas', 'MIT', 'https://www.pixman.org/', 'libpixman-1-0'],
    ['libpng', 'canvas', 'libpng-2.0', 'http://www.libpng.org/pub/png/libpng.html', ['libpng16-16t64', 'libpng16-16']],
    ['libjpeg-turbo', 'canvas, @julusian/jpeg-turbo', 'IJG, BSD-3-Clause, Zlib', 'https://libjpeg-turbo.org/', ['libjpeg-turbo8', 'libjpeg62-turbo']],
    ['giflib', 'canvas', 'MIT', 'https://giflib.sourceforge.net/', 'libgif7'],
    ['libxml2', 'canvas', 'MIT', 'https://gitlab.gnome.org/GNOME/libxml2', ['libxml2', 'libxml2-16']],
    ['Expat', 'canvas', 'MIT', 'https://libexpat.github.io/', 'libexpat1'],
    ['libffi', 'canvas', 'MIT', 'https://sourceware.org/libffi/', 'libffi8'],
    ['zlib', 'canvas', 'Zlib', 'https://zlib.net/', 'zlib1g'],
    ['PCRE', 'canvas', 'BSD-3-Clause', 'https://www.pcre.org/', null, PCRE],
    ['libstdc++ (GCC)', 'canvas', 'GPL-3.0 with GCC Runtime Library Exception', 'https://gcc.gnu.org/', 'libstdc++6'],
    ['hidapi', 'node-hid', 'BSD-3-Clause (chosen of BSD / GPL-3.0 / original)', 'https://github.com/libusb/hidapi', null, read(path.join(root, 'node_modules/node-hid/LICENSE-bsd.txt'))],
    ['python-evdev', 'app/keyboard.py (from the system)', 'BSD-3-Clause', 'https://github.com/gvalkov/python-evdev', 'python3-evdev'],
].map(([name, inside, license, url, pkg, text]) => ({ name, inside, license, url, text: text ?? deb(pkg) ?? `(Notice not found on this machine; see ${url}.)` }))

// Full license texts the above refer to (in licenses/)
const texts = ['LGPL-2.1', 'MPL-1.1', 'GPL-2', 'GPL-3', 'Unicode-3.0'].map(id => ({ id, text: read(path.join(root, `licenses/${id}.txt`)) }))

const app = { name: 'Loupedeck app', license: 'ISC', text: read(path.join(root, 'LICENSE')) }
const notices = [
    { title: 'EVE Online', text: '© 2014 CCP hf. All rights reserved. "EVE", "EVE Online", "CCP", and all related logos and images are trademarks or registered trademarks of CCP hf.\nThe EVE Online features use CCP\'s ESI API and EVE SSO under the CCP Developer License Agreement.', url: 'https://developers.eveonline.com/license-agreement' },
    { title: 'Elite Dangerous', text: 'Elite Dangerous is a trademark of Frontier Developments plc. This app is not made, endorsed or supported by Frontier. Game data is read from the files the game writes on this computer.', url: 'https://www.frontier.co.uk/' },
    { title: 'Player Journal descriptions', text: 'Event and field descriptions (app/modules/elite/journal-fields.js, elite-events.js) come from the Elite Dangerous Player Journal documentation at doc.elitedangereuse.fr, which reflects Frontier\'s Player Journal manual. Credit to its authors.', url: 'https://doc.elitedangereuse.fr/' },
    { title: 'Unicode character names', text: 'The symbol search uses character names from the Unicode Character Database. Copyright © 1991-2026 Unicode, Inc. Used under the Unicode License V3 (below).', url: 'https://www.unicode.org/license.txt' },
    { title: 'Online services', text: 'Market data from Ardent Insight (EDDN data); optional uploads to Inara, EDSM and EDDN, each under its own terms of use. None of them endorse this app.', url: 'https://ardent-insight.com/' },
    { title: 'Trademarks', text: 'Loupedeck is a trademark of Logitech; Razer of Razer Inc.; Elgato and Stream Deck of Corsair Memory, Inc.; Corsair and Galleon of Corsair Gaming, Inc.; iPhone and iPad of Apple Inc. Named only to say which devices the app works with.' },
]

writeFileSync(path.join(root, 'app/notices.json'), JSON.stringify({ app, notices, electron, packages, native, texts }) + '\n')

// The same as a readable file in the repository
const md = [`# Third-party notices\n\nGenerated by \`npm run notices\` (tools/gen-notices.mjs). The app shows the same under **Licenses & notices** at the bottom of its window.\n`,
    `## Notices\n`, ...notices.map(n => `### ${n.title}\n\n${n.text}${n.url ? `\n\n<${n.url}>` : ''}\n`),
    `## Electron ${electron.version}\n\n${electron.url}\n\n\`\`\`\n${electron.text}\n\`\`\`\n`,
    `## Native libraries bundled in npm packages\n\nThe LGPL libraries are separate shared libraries (in node_modules/canvas/build/Release/) that can be replaced; their source is at the links given. Copyright notices below are as collected by Debian for the same libraries.\n`,
    ...native.map(n => `### ${n.name} (in ${n.inside}): ${n.license}\n\n<${n.url}>\n\n\`\`\`\n${n.text}\n\`\`\`\n`),
    `## npm packages\n`, ...packages.map(p => `### ${p.name} ${p.version}: ${p.license}\n\n<${p.url}>\n\n\`\`\`\n${p.text}\n\`\`\`\n`),
    `## License texts\n`, ...texts.map(t => `### ${t.id}\n\n\`\`\`\n${t.text}\n\`\`\`\n`)].join('\n')
writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), md)
console.log(`${packages.length} packages, ${native.length} native libraries, ${texts.length} license texts`)
