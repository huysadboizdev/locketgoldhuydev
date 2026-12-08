"""Build original, editable vector sticker art for the seven seasonal packs.

These are code-native SVG illustrations, not downloaded art or generated bitmaps.
Run from the repository root: python scripts/build_seasonal_art.py
"""
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "frontend" / "public" / "seasonal"
INK = "#34291f"
PALETTES = {
    "national_day": ("#ad2d31", "#f8d16f", "#fff1d5", "#842b31"),
    "mid_autumn": ("#283858", "#f4cc75", "#f5e5b9", "#8d5a3b"),
    "vietnam_women": ("#b95d75", "#f7c4b5", "#fff0e9", "#547c67"),
    "women_day": ("#7860a5", "#d7bcf0", "#f6eefd", "#a95d8a"),
    "christmas": ("#225c46", "#f4cd78", "#fff3df", "#b73943"),
    "halloween": ("#3e2a58", "#f5b15d", "#f6e7cf", "#b06a35"),
    "tet": ("#ab3830", "#f0c260", "#fff1d1", "#56724e"),
}


def star(x, y, size=12, fill="#f8d16f"):
    return f'<path transform="translate({x} {y}) scale({size/20})" d="M0-20 5-6 20-6 9 3 13 18 0 9-13 18-9 3-20-6-5-6Z" fill="{fill}" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>'


def flower(x, y, color="#eaaeaa", size=1):
    petals = ''.join(f'<ellipse cx="0" cy="-12" rx="8" ry="14" transform="rotate({i*72})" fill="{color}" stroke="{INK}" stroke-width="1.5"/>' for i in range(5))
    return f'<g transform="translate({x} {y}) scale({size})">{petals}<circle r="6" fill="#f6cf6a" stroke="{INK}" stroke-width="1.5"/></g>'


def gift(x, y, size=1, color="#ae3441"):
    return f'<g transform="translate({x} {y}) scale({size})" stroke="{INK}" stroke-width="3" stroke-linejoin="round"><rect x="-27" y="-8" width="54" height="48" rx="5" fill="{color}"/><rect x="-31" y="-16" width="62" height="17" rx="3" fill="{color}"/><path d="M-5-16v56H5v-56" fill="#f3cb76"/><path d="M0-16c-34 2-27-31-10-20 10 6 10 20 10 20s0-15 10-20c18-10 26 23-10 20Z" fill="#f3cb76"/></g>'


def pine(x, y, size=1):
    return f'<g transform="translate({x} {y}) scale({size})" stroke="{INK}" stroke-width="3" stroke-linejoin="round"><path d="M-5 13v30H5V13" fill="#93663c"/><path d="M0-77-22-37h12L-35 1h17L-45 30h90L18 1h17L10-37h12Z" fill="#387653"/><path d="m-22-37 12 0-6 9M-35 1h17l-7 9" fill="none" stroke="#fff0d8"/>{star(0,-82,10)}<circle cx="-6" cy="-25" r="4" fill="#e96960"/><circle cx="15" cy="11" r="4" fill="#f3cb76"/></g>'


def lantern(x, y, size=1, color="#c2513c"):
    return f'<g transform="translate({x} {y}) scale({size})" stroke="{INK}" stroke-width="2.5"><path d="M0-60v35M0 32v23"/><path d="M-20-23Q-43 4-20 30h40Q43 4 20-23Z" fill="{color}"/><path d="M-9-23Q-23 4-9 30M9-23Q23 4 9 30" fill="none" stroke="#f2cd7c"/><path d="M-20-23h40M-20 30h40" stroke="#f7ce76" stroke-width="8"/><path d="m0 55-6 13m6-13v15m0-15 6 13" stroke="#e7b85b"/></g>'


def pumpkin(x, y, size=1):
    return f'<g transform="translate({x} {y}) scale({size})" stroke="{INK}" stroke-width="3"><path d="M0-25q-5-20 9-22" fill="none" stroke="#5e7950" stroke-width="9"/><ellipse cx="-17" cy="8" rx="25" ry="34" fill="#dc8638"/><ellipse cx="17" cy="8" rx="25" ry="34" fill="#edaa4f"/><ellipse cy="8" rx="24" ry="34" fill="#f9b257"/><path d="m-22-2 10-5 1 12Zm44 0-10-5-1 12Z" fill="{INK}"/><path d="M-15 18q15 19 30 0" fill="{INK}"/></g>'


def motif(season, x=0, y=0, size=1):
    if season == "national_day":
        art = f'<path d="M-22-36v82" stroke="{INK}" stroke-width="5"/><path d="M-20-34q23-9 57 0v45q-32-9-57 0Z" fill="#b62e34" stroke="{INK}" stroke-width="2.5"/>{star(9,-13,13)}'
    elif season == "mid_autumn":
        art = '<circle r="36" fill="#f6d782" stroke="#34291f" stroke-width="3"/><circle cx="-10" cy="-8" r="10" fill="#e6bf6c"/><circle cx="17" cy="17" r="6" fill="#e6bf6c"/>' + lantern(26, 29, .65)
    elif season in ("vietnam_women", "women_day"):
        color = "#eca2ad" if season == "vietnam_women" else "#c2a0e1"
        art = '<path d="M0 35v-32m0 24q-32 0-28-20 25-6 28 20m0-10q30 1 28-19-22-4-28 19" fill="#8aaf8a" stroke="#34291f" stroke-width="2.5"/>' + flower(0,-14,color,1.25)
    elif season == "christmas":
        art = gift(0,-5,1)
    elif season == "halloween":
        art = pumpkin(0,0,.95)
    else:
        art = '<g transform="rotate(-12)" stroke="#34291f" stroke-width="2.5"><rect x="-25" y="-36" width="50" height="74" rx="6" fill="#c74637"/><path d="m-25-30 25 20 25-20" fill="#d95b48"/><path d="M-14 9 0-5 14 9 0 23Z" fill="#f6cf76"/></g>' + flower(25,-23,"#efbf50",.65)
    return f'<g transform="translate({x} {y}) scale({size})">{art}</g>'


def mascot(season, x, y):
    # Original heart-hugging bear; rabbit ears and costume vary with the holiday.
    ears = '<ellipse cx="-36" cy="-68" rx="20" ry="22" fill="url(#fur)"/><ellipse cx="36" cy="-68" rx="20" ry="22" fill="url(#fur)"/>'
    hat = ''
    if season == 'mid_autumn':
        ears = '<ellipse cx="-25" cy="-94" rx="16" ry="45" fill="#ffedcf"/><ellipse cx="25" cy="-94" rx="16" ry="45" fill="#ffedcf"/><ellipse cx="-25" cy="-99" rx="6" ry="27" fill="#edb6a0"/><ellipse cx="25" cy="-99" rx="6" ry="27" fill="#edb6a0"/>'
    if season == 'christmas':
        hat = '<path d="M-48-69q-7-58 31-64 32-1 62 24-29-4-31 25" fill="#b52e3c" stroke="#34291f" stroke-width="3"/><path d="M-47-69q40-22 91-2" stroke="#fff4e2" stroke-width="18" stroke-linecap="round"/><circle cx="47" cy="-109" r="12" fill="#fff4e2" stroke="#34291f" stroke-width="2"/>'
    elif season == 'halloween':
        hat = '<path d="m-45-76 23-79 44 76" fill="#64467e" stroke="#34291f" stroke-width="3"/><ellipse cx="-2" cy="-75" rx="55" ry="12" fill="#64467e" stroke="#34291f" stroke-width="3"/><path d="m-34-99 46 3" stroke="#f5bb60" stroke-width="10"/>'
    elif season == 'national_day':
        hat = '<path d="M-48-58q48-38 96 0l-5-18q-44-29-86 0Z" fill="#b72f36" stroke="#34291f" stroke-width="2"/>' + star(0,-75,10)
    elif season in ('vietnam_women','women_day'):
        hat = flower(-41,-69,'#eca7ad' if season=='vietnam_women' else '#c3a0e2',.9)
    elif season == 'tet':
        hat = '<path d="M-50-70q2-48 50-50t50 50" fill="#bc3b31" stroke="#34291f" stroke-width="3"/><path d="M-50-70q50-16 100 0" stroke="#f4ca68" stroke-width="13"/><path d="m0-106 13 13-13 13-13-13Z" fill="#f4ca68"/>'
    return f'''<g transform="translate({x} {y})" stroke="{INK}" stroke-width="3" stroke-linejoin="round">
      <ellipse cx="2" cy="88" rx="80" ry="12" fill="#000" opacity=".12" stroke="none"/>
      <ellipse cx="-32" cy="73" rx="27" ry="19" fill="url(#fur)"/><ellipse cx="32" cy="73" rx="27" ry="19" fill="url(#fur)"/>
      <ellipse cy="25" rx="59" ry="63" fill="url(#fur)"/>{ears}<ellipse cy="-38" rx="59" ry="49" fill="url(#fur)"/>
      <ellipse cx="-34" cy="-26" rx="11" ry="7" fill="#e89a8a" opacity=".8" stroke="none"/><ellipse cx="34" cy="-26" rx="11" ry="7" fill="#e89a8a" opacity=".8" stroke="none"/>
      <ellipse cx="-19" cy="-43" rx="4.5" ry="6" fill="{INK}" stroke="none"/><ellipse cx="19" cy="-43" rx="4.5" ry="6" fill="{INK}" stroke="none"/>
      <circle cx="-20" cy="-45" r="1.5" fill="white" stroke="none"/><circle cx="18" cy="-45" r="1.5" fill="white" stroke="none"/>
      <ellipse cy="-25" rx="17" ry="13" fill="#ffe0ba" stroke="none"/><path d="m-4-30 4 4 4-4M0-26v5m-8 0q8 8 16 0" fill="none" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M0 23C-32-17-74 21 0 72 74 21 32-17 0 23Z" fill="url(#heart)" stroke-width="4"/>
      <path d="M-42 10q-25 8-13 30 14 15 22-2M42 10q25 8 13 30-14 15-22-2" fill="url(#fur)"/>
      <path d="M-22 26q-13-9-17 5" fill="none" stroke="#fff3c4" stroke-width="5" stroke-linecap="round"/>{hat}
    </g>'''


def scene(season, colors):
    primary, gold, cream, secondary = colors
    defs = f'''<defs>
      <linearGradient id="fur" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="#f8d3a4"/><stop offset="1" stop-color="#c99162"/></linearGradient>
      <linearGradient id="heart" x1="0" y1="0" x2=".6" y2="1"><stop stop-color="#ffe99a"/><stop offset=".45" stop-color="{gold}"/><stop offset="1" stop-color="#d39a35"/></linearGradient>
      <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop stop-color="{cream}"/><stop offset="1" stop-color="{gold}"/></linearGradient>
      <pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="{cream}" opacity=".2"/></pattern>
    </defs>'''
    sky = f'<circle cx="400" cy="118" r="54" fill="{gold}" stroke="{INK}" stroke-width="3"/>'
    if season == 'mid_autumn':
        sky += '<circle cx="384" cy="102" r="13" fill="#d8ad5f" opacity=".6"/><circle cx="421" cy="137" r="8" fill="#d8ad5f" opacity=".6"/>' + lantern(82,127,.9)
    elif season == 'christmas':
        sky = pine(422,346,1.1) + pine(75,385,.8) + '<path d="M74 65q180 100 385 0" fill="none" stroke="#34291f" stroke-width="3"/>'
        for i in range(8):
            sky += f'<path d="M{95+i*48} {76+(i if i<4 else 7-i)*9}v14" stroke="#34291f" stroke-width="2"/><ellipse cx="{95+i*48}" cy="{94+(i if i<4 else 7-i)*9}" rx="6" ry="9" fill="{gold if i%2 else secondary}" stroke="#34291f" stroke-width="2"/>'
    elif season == 'halloween':
        sky += '<path d="M75 128q4-27 26-20 20-6 23 18v34l-9-7-10 8-10-8-10 7Z" fill="#fff5e7" stroke="#34291f" stroke-width="3"/><circle cx="94" cy="128" r="3" fill="#34291f"/><circle cx="108" cy="128" r="3" fill="#34291f"/>' + pumpkin(89,430,1.1)
    elif season == 'national_day':
        sky = motif(season,420,130,1.1) + star(95,142,24,gold) + '<path d="m74 91 379 0" stroke="#34291f" stroke-width="2"/>'
        for i in range(7):
            sky += f'<path d="m{90+i*53} 91 16 26 16-26Z" fill="{gold if i%2 else secondary}" stroke="#34291f" stroke-width="2"/>'
    elif season in ('vietnam_women','women_day'):
        sky = flower(420,139,gold,1.6)+flower(77,159,secondary,.9)+flower(103,108,gold,.6)
        sky += '<path d="M72 385q-27-54 5-96m5 63q-36-23-40 1 7 20 40 6m-2-25q27-26 35-4-1 20-35 18" fill="#8ba88a" stroke="#34291f" stroke-width="2"/>'
    elif season == 'tet':
        sky = lantern(86,129,.9,primary)+flower(422,97,gold,1.2)+flower(450,145,'#e69794',.8)+flower(385,120,gold,.65)
        sky += '<path d="M371 160q20-42 74-87" stroke="#79583f" stroke-width="5" fill="none"/>'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 600" fill="none">
      {defs}<path d="M63 77q0-30 30-30h363q30 0 30 30v420q0 28-30 28H94q-31 0-31-28Z" fill="{INK}" transform="translate(7 9)"/>
      <rect x="58" y="42" width="428" height="480" rx="25" fill="{primary}" stroke="{INK}" stroke-width="4"/>
      <rect x="60" y="44" width="424" height="476" rx="24" fill="url(#dots)"/>
      <path d="M60 458q100-42 209 1t215-7v47q0 21-21 21H83q-23 0-23-23Z" fill="{cream}"/>
      {sky}{star(115,230,9,gold)}{star(433,248,13,gold)}{star(85,292,7,cream)}
      <g transform="translate(139 104) rotate(-8 120 180)">
        <rect x="6" y="9" width="235" height="369" rx="35" fill="{INK}" opacity=".35"/>
        <rect width="235" height="369" rx="35" fill="#29282a" stroke="{INK}" stroke-width="5"/>
        <rect x="10" y="10" width="215" height="349" rx="27" fill="url(#screen)" stroke="#1e2225" stroke-width="2"/>
        <rect x="79" y="9" width="77" height="18" rx="9" fill="#29282a"/>
        <text x="118" y="69" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" letter-spacing="2" fill="{INK}">LOCKET GOLD</text>
        <text x="118" y="92" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" font-weight="800" fill="{INK}">Huy Dev</text>
        <rect x="34" y="112" width="168" height="155" rx="25" fill="{primary}" stroke="{INK}" stroke-width="3"/>
        <path d="M118 157c-34-44-91 0 0 70 91-70 34-114 0-70Z" fill="url(#heart)" stroke="{INK}" stroke-width="3"/>
        <path d="M99 160q-20-15-28 4" stroke="#fff2c3" stroke-width="7" stroke-linecap="round"/>
        <g transform="translate(34 285)" stroke="{INK}" stroke-width="2"><rect width="47" height="38" rx="12" fill="{cream}"/><rect x="61" width="47" height="38" rx="12" fill="{cream}"/><rect x="122" width="47" height="38" rx="12" fill="{cream}"/><path d="M13 12h13v14H13Z m13 3 7-4v15l-7-4" fill="none"/><rect x="72" y="12" width="25" height="16" rx="4"/><circle cx="84" cy="20" r="5"/>{star(145,20,10,secondary)}</g>
        <rect x="90" y="341" width="56" height="4" rx="2" fill="{INK}" opacity=".6"/>
      </g>
      <g transform="translate(56 359) rotate(-9)"><rect width="125" height="103" rx="10" fill="{cream}" stroke="{INK}" stroke-width="3"/>{motif(season,62,46,.7)}<path d="M29 88h67" stroke="{INK}" stroke-width="3" stroke-linecap="round"/></g>
      {mascot(season,386,466)}{star(480,374,11,gold)}{star(148,501,9,primary)}
      <path d="M133 554q146 22 291-4" stroke="{INK}" stroke-opacity=".14" stroke-width="3" stroke-linecap="round"/>
    </svg>'''


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for season, colors in PALETTES.items():
        (OUT / f'{season}.svg').write_text(scene(season, colors), encoding='utf-8')
        icon = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-52 -55 104 110">{motif(season)}</svg>'
        (OUT / f'{season}-icon.svg').write_text(icon, encoding='utf-8')
    print(f'Built {len(PALETTES)} scenes and icons ({sum(p.stat().st_size for p in OUT.glob("*.svg")):,} bytes total)')


if __name__ == '__main__':
    main()
