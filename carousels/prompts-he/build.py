#!/usr/bin/env python3
"""Generates index.html and compositions/s1..s8.html for the Hebrew prompts carousel.

Edit the texts below and run:  python3 build.py
Every slide is a 1080x1350 scene of SLIDE seconds; the render is split into 8 clips.
"""
import html
import pathlib
import re

HANDLE = "@your_handle"
BRAND = "מוצרים דיגיטליים · <b>AI</b>"
SLIDE = 7  # default seconds per slide
# prompt slides hold long enough to read the prompt (about 0.3 s a word)
DUR = {"s1": 6, "s2": 12, "s3": 11, "s4": 12, "s5": 12, "s6": 12, "s7": 8, "s8": 8}
N = 8

COVER = {
    "big": "5 פרומפטים",
    "l1": "שאני משתמשת בהם כדי למכור",
    "l2": "מוצרים דיגיטליים קטנים",
    "l2b": "תוך יום",
    "accent": "שמרו אותם. אתם עוד תצטרכו אותם.",
    "swipe": "החליקו",
    "chips": ["💡 רעיון למוצר", "🏆 הרעיון המנצח", "🛠️ יצירת המוצר", "💰 הצעה שנמכרת", "📣 תוכן שמוכר"],
}

PROMPTS = [
    {
        "kicker": "פרומפט 1",
        "t1": "למצוא",
        "t2": "רעיון למוצר",
        "sub": "תפסיקו לנחש מה למכור.",
        "prompt": "קהל היעד שלי הוא [הקהל שלכם]. תן לי 10 בעיות קטנות ומתסכלות שהם נתקלים בהן באופן קבוע, ושהם ישמחו לשלם כדי לפתור. התמקד בבעיות שאפשר לפתור בעזרת מוצר דיגיטלי פשוט במחיר של 7–27 דולר. הפוך כל רעיון לספציפי וקל ליצירה.",
    },
    {
        "kicker": "פרומפט 2",
        "t1": "למצוא את",
        "t2": "הרעיון המנצח",
        "sub": "לא כל רעיון שווה ליצור אותו.",
        "prompt": "פעל כאסטרטג מוצרים דיגיטליים. נתח את רעיונות המוצר האלה: [הדביקו רעיונות]. דרג אותם לפי פוטנציאל הביקוש, דחיפות הבעיה, קלות היצירה והסיכוי שמישהו ישלם עליהם. בחר את 3 המובילים והסבר למה.",
    },
    {
        "kicker": "פרומפט 3",
        "t1": "ליצור",
        "t2": "את המוצר",
        "sub": "עכשיו הופכים את הרעיון למשהו שאנשים יכולים לקנות.",
        "prompt": "עזור לי ליצור מוצר דיגיטלי שלם סביב הרעיון הזה: [הכניסו רעיון]. קהל היעד שלי הוא [קהל]. תן לי את מבנה המוצר, מודולים או חלקים, תבניות, דפי עבודה וצעדים מעשיים שדרושים כדי להשיג הצלחה מהירה. שמור על זה פשוט, ישים ומתאים למתחילים.",
    },
    {
        "kicker": "פרומפט 4",
        "t1": "להפוך אותו",
        "t2": "למוצר שנמכר",
        "sub": "מוצר הוא לא הצעה עד שאנשים מבינים למה הם צריכים אותו.",
        "prompt": "הפוך את המוצר הדיגיטלי הזה להצעה זולה שאי אפשר לסרב לה: [הכניסו מוצר]. תן לי 5 שמות קליטים למוצר, הבטחה משכנעת, את היתרונות העיקריים, 3 בונוסים, מחיר מומלץ בין 7 ל־27 דולר ומשפט מיצוב קצר שמבהיר את הערך.",
    },
    {
        "kicker": "פרומפט 5",
        "t1": "ליצור תוכן",
        "t2": "שמוכר",
        "sub": "יש לכם מוצר. עכשיו צריך להביא אותו מול אנשים.",
        "prompt": "צור תוכנית השקת תוכן ל־24 שעות למוצר הדיגיטלי שלי: [הכניסו מוצר]. הקהל שלי הוא [קהל]. תן לי 3 הוקים לרילס באינסטגרם, 2 רעיונות לקרוסלות, 5 פריימים לסטורי באינסטגרם ומייל קידום אחד. התמקד בבעיה, בשינוי ובסיבה לקנות עכשיו. כלול קריאות ברורות לפעולה.",
    },
]

NEED = {
    "dont": "אתם לא צריכים:",
    "items": ["6 חודשים של תכנון", "קהל ענק", "אתר מסובך", "50 מוצרים שונים"],
    "do": "אתם צריכים:",
    # [[...]] = gradient words
    "lines": ["בעיה [[אחת]],", "פתרון מועיל [[אחד]]", "ודרך [[פשוטה]] למכור אותו."],
}

CTA = {
    "tag": "🎁 מתנה",
    "q": "רוצים עוד פרומפטים שיעזרו לכם למצוא רעיונות רווחיים למוצרים דיגיטליים?",
    "label": "כתבו בתגובות את המילה",
    "word": "רעיון",
    "dm_head": "📩 נשלח אליך בפרטי",
    "dm_file": "🧮 מחשבון בחירת רעיון למוצר",
    "bottom": "ואשלח לכם בפרטי מחשבון [[חינמי]] שיעזור לכם לבחור את הרעיון למוצר הבא שלכם.",
}

# ---------------------------------------------------------------- shared bits
FONTS = """
@font-face{font-family:'Heebo';font-weight:{w};src:url('assets/fonts/heebo-hebrew-{w}-normal.woff2') format('woff2');unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F;}
@font-face{font-family:'Heebo';font-weight:{w};src:url('assets/fonts/heebo-latin-{w}-normal.woff2') format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}
"""
FRANK = """
@font-face{font-family:'Frank Ruhl Libre';font-weight:{w};src:url('assets/fonts/frank-ruhl-libre-hebrew-{w}-normal.woff2') format('woff2');unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F;}
@font-face{font-family:'Frank Ruhl Libre';font-weight:{w};src:url('assets/fonts/frank-ruhl-libre-latin-{w}-normal.woff2') format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}
"""
FONT_CSS = "".join(FONTS.replace("{w}", str(w)) for w in (400, 500, 700, 800, 900)) + "".join(
    FRANK.replace("{w}", str(w)) for w in (400, 500, 700)
)

BASE_CSS = FONT_CSS + """
#root{position:absolute;inset:0;overflow:hidden;background:#0b0912;color:#fff;
  font-family:'Heebo',sans-serif;direction:rtl;}
#root *{box-sizing:border-box;margin:0;padding:0;}
#root .blob{position:absolute;border-radius:50%;}
#root .violet{background:radial-gradient(circle at center,rgba(124,92,255,.55) 0%,rgba(124,92,255,.18) 38%,rgba(124,92,255,0) 70%);}
#root .coral{background:radial-gradient(circle at center,rgba(255,111,97,.42) 0%,rgba(255,111,97,.14) 38%,rgba(255,111,97,0) 70%);}
#root .vignette{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 45%,rgba(11,9,18,0) 55%,rgba(11,9,18,.7) 100%);}
#root .brand{position:absolute;top:70px;right:72px;font-size:28px;font-weight:500;color:rgba(255,255,255,.66);letter-spacing:.02em;}
#root .brand b{color:#ff8a6b;font-weight:800;}
#root .handle{position:absolute;bottom:72px;left:72px;direction:ltr;font-size:28px;font-weight:500;color:rgba(255,255,255,.72);}
#root .pager{position:absolute;bottom:82px;right:72px;display:flex;gap:9px;align-items:center;direction:ltr;}
#root .pager i{display:block;width:10px;height:10px;border-radius:5px;background:rgba(255,255,255,.28);}
#root .pager i.on{width:34px;background:linear-gradient(90deg,#ffb36b,#ff6f61);}
#root .grad{background:linear-gradient(90deg,#ff4d8d 0%,#ff6f61 45%,#ffb36b 100%);-webkit-background-clip:text;background-clip:text;color:transparent;}
#root .kicker{display:inline-block;font-size:28px;font-weight:700;color:#ffb39f;background:rgba(255,111,97,.14);
  border:1.5px solid rgba(255,111,97,.45);border-radius:40px;padding:6px 22px 8px;}
#root .glass{background:linear-gradient(180deg,rgba(255,255,255,.075),rgba(255,255,255,.03));border:1.5px solid rgba(255,255,255,.12);
  box-shadow:0 30px 80px rgba(0,0,0,.45);}
"""


def esc(s):
    return html.escape(s, quote=False)


def rich(s, cls="grad"):
    """[[word]] -> gradient span."""
    return re.sub(r"\[\[(.+?)\]\]", lambda m: f'<span class="{cls}">{esc(m.group(1))}</span>', esc(s).replace("&#x27;", "'"))


def chrome(sid, idx):
    dots = "".join(f'<i class="on"></i>' if k == idx else "<i></i>" for k in range(N))
    # pager runs left-to-right like Instagram's own dots
    return f"""
    <div class="blob violet" id="{sid}-b1"></div>
    <div class="blob coral" id="{sid}-b2"></div>
    <div class="vignette"></div>
    <div class="brand">{BRAND}</div>
    <div class="handle">{esc(HANDLE)}</div>
    <div class="pager">{dots}</div>"""


def blob_pos(idx):
    # alternate the light so the slides feel like one continuous strip
    layouts = [
        ((-260, -200, 1000), (520, 760, 900)),
        ((480, -320, 950), (-380, 700, 900)),
        ((-380, 520, 1000), (560, -260, 850)),
        ((520, 640, 950), (-300, -300, 900)),
        ((-320, -260, 950), (460, 820, 900)),
        ((460, -280, 1000), (-360, 760, 850)),
        ((-300, 300, 1000), (520, -200, 900)),
        ((240, -380, 1000), (-200, 820, 1000)),
    ]
    (x1, y1, s1), (x2, y2, s2) = layouts[idx]
    return (
        f"#{{sid}}-b1{{left:{x1}px;top:{y1}px;width:{s1}px;height:{s1}px;}}"
        f"#{{sid}}-b2{{left:{x2}px;top:{y2}px;width:{s2}px;height:{s2}px;}}"
    )


def blob_tweens(sid, idx):
    d = 1 if idx % 2 == 0 else -1
    return (
        f'tl.fromTo("#{sid}-b1",{{x:0,y:0}},{{x:{70*d},y:{50},duration:{DUR[sid]},ease:"sine.inOut"}},0);\n'
        f'tl.fromTo("#{sid}-b2",{{x:0,y:0}},{{x:{-60*d},y:{-40},duration:{DUR[sid]},ease:"sine.inOut"}},0);\n'
    )


def scene(sid, idx, css, body, js):
    css = BASE_CSS + blob_pos(idx).replace("{sid}", sid) + css
    return f"""<template>
  <style>{css}
  </style>
  <div id="root" data-composition-id="{sid}" data-width="1080" data-height="1350">
    {chrome(sid, idx)}
    {body}
  </div>
  <script>
    const tl = gsap.timeline({{ paused: true }});
{blob_tweens(sid, idx)}{js}
    window.__timelines["{sid}"] = tl;
  </script>
</template>
"""


def words(text, sid):
    out = []
    for i, tok in enumerate(re.findall(r"\[[^\]]+\][^\s]*|\S+", text)):
        if tok.startswith("["):
            end = tok.index("]") + 1
            out.append(f'<span class="w"><span class="ph">{esc(tok[:end])}</span>{esc(tok[end:])}</span>')
        else:
            out.append(f'<span class="w">{esc(tok)}</span>')
    return " ".join(out), len(out)


# ---------------------------------------------------------------- slide 1
def cover():
    sid, idx = "s1", 0
    cx, cy, r = 540, 400, 228
    # chip anchor points around the ring (x,y of chip centre)
    pts = [(540, 150), (845, 300), (800, 590), (280, 590), (235, 300)]
    chips = "".join(
        f'<div class="chip glass" id="{sid}-c{k}" style="left:{x-150}px;top:{y-34}px">{esc(t)}</div>'
        for k, (t, (x, y)) in enumerate(zip(COVER["chips"], pts))
    )
    css = f"""
#root .ring{{position:absolute;left:{cx-r}px;top:{cy-r}px;width:{2*r}px;height:{2*r}px;border-radius:50%;
  border:2px dashed rgba(255,255,255,.16);}}
#root .orb{{position:absolute;left:{cx-120}px;top:{cy-120}px;width:240px;height:240px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#ffd2a8 0%,#ff6f61 38%,#7c5cff 78%,#3b2a8f 100%);
  box-shadow:0 0 120px rgba(255,111,97,.45),0 0 60px rgba(124,92,255,.6);display:flex;align-items:center;justify-content:center;
  font-size:96px;font-weight:900;color:#fff;direction:ltr;}}
#root .chip{{position:absolute;width:300px;height:68px;border-radius:34px;display:flex;align-items:center;justify-content:center;
  font-size:28px;font-weight:700;color:#fff;background:rgba(20,16,32,.82);}}
#root .big{{position:absolute;top:690px;left:60px;right:60px;text-align:center;font-size:156px;line-height:1;font-weight:900;letter-spacing:-.01em;}}
#root .lines{{position:absolute;top:868px;left:60px;right:60px;text-align:center;font-size:58px;line-height:1.2;font-weight:800;}}
#root .accent{{position:absolute;top:1040px;left:60px;right:60px;text-align:center;font-family:'Frank Ruhl Libre',serif;
  font-size:40px;font-weight:500;color:#ffb39f;}}
#root .swipe{{position:absolute;top:1130px;left:440px;width:200px;height:60px;border-radius:30px;display:flex;align-items:center;
  justify-content:center;gap:12px;font-size:28px;font-weight:700;color:#fff;background:linear-gradient(90deg,#c9433a,#b8335f);}}
"""
    body = f"""
    <div class="ring" id="{sid}-ring"></div>
    <div class="orb" id="{sid}-orb">AI</div>
    {chips}
    <div class="big grad" id="{sid}-big">{esc(COVER['big'])}</div>
    <div class="lines" id="{sid}-lines">{esc(COVER['l1'])}<br>{esc(COVER['l2'])} <span class="grad">{esc(COVER['l2b'])}</span></div>
    <div class="accent" id="{sid}-accent">{esc(COVER['accent'])}</div>
    <div class="swipe" id="{sid}-swipe"><span>{esc(COVER['swipe'])}</span><span id="{sid}-arrow">←</span></div>"""
    js = f"""
    tl.fromTo("#{sid}-ring",{{opacity:0,scale:.85}},{{opacity:1,scale:1,duration:1.2,ease:"expo.out"}},0.05);
    tl.fromTo("#{sid}-orb",{{scale:.6,opacity:.4}},{{scale:1,opacity:1,duration:1.1,ease:"expo.out"}},0.05);
    tl.fromTo("#{sid}-ring",{{rotation:0}},{{rotation:24,duration:{DUR[sid]},ease:"none"}},0);
"""
    for k, (x, y) in enumerate(pts):
        js += (
            f'    tl.fromTo("#{sid}-c{k}",{{x:{cx-x},y:{cy-y},scale:.3,opacity:0}},'
            f'{{x:0,y:0,scale:1,opacity:1,duration:.9,ease:"back.out(1.3)"}},{0.35+k*0.16:.2f});\n'
        )
    js += f"""
    tl.fromTo("#{sid}-accent",{{opacity:0,filter:"blur(8px)"}},{{opacity:1,filter:"blur(0px)",duration:.5,ease:"power3.out"}},1.6);
    tl.fromTo("#{sid}-swipe",{{opacity:0,y:20}},{{opacity:1,y:0,duration:.6,ease:"expo.out"}},2.1);
    tl.fromTo("#{sid}-arrow",{{x:0}},{{x:-14,duration:.35,ease:"power2.inOut",yoyo:true,repeat:3}},2.9);
"""
    return sid, scene(sid, idx, css, body, js)


# ---------------------------------------------------------------- slides 2-6
PROMPT_CSS = """
#root .num{position:absolute;top:40px;left:56px;font-family:'Playfair Display',serif;font-style:italic;font-weight:400;
  font-size:210px;line-height:1;color:transparent;-webkit-text-stroke:2px rgba(255,255,255,.32);direction:ltr;}
#root .head{position:absolute;top:150px;right:72px;left:72px;}
#root .title{margin-top:26px;font-size:92px;line-height:1.04;font-weight:900;}
#root .title span{display:block;}
#root .sub{margin-top:22px;font-size:36px;line-height:1.35;font-weight:400;color:rgba(255,255,255,.72);}
#root .card{position:absolute;left:64px;right:64px;top:{CARD_TOP}px;border-radius:28px;padding:0 40px 34px;background:rgba(17,14,27,.88);}
#root .card-head{display:flex;direction:ltr;justify-content:space-between;align-items:center;height:70px;
  border-bottom:1.5px solid rgba(255,255,255,.08);margin:0 -40px 26px;padding:0 30px;}
#root .card-head .lights{display:flex;gap:10px;}
#root .card-head .lights i{display:block;width:16px;height:16px;border-radius:8px;}
#root .card-head .app{font-size:28px;font-weight:700;color:rgba(255,255,255,.75);}
#root .label{font-family:'Frank Ruhl Libre',serif;font-size:34px;font-weight:700;color:#ff8a6b;margin-bottom:14px;}
#root .prompt{font-family:'Frank Ruhl Libre',serif;font-size:{PFS}px;line-height:1.55;font-weight:400;color:#f3efff;}
#root .prompt .ph{white-space:nowrap;color:#c9b8ff;background:rgba(124,92,255,.22);border-radius:10px;padding:0 4px;}
#root .copy{position:relative;margin-top:26px;width:210px;height:58px;border-radius:29px;background:rgba(255,255,255,.1);
  border:1.5px solid rgba(255,255,255,.16);}
#root .copy span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:700;color:#fff;}
#root .copy .c2{color:#1a0f14;background:linear-gradient(90deg,#ffb36b,#ff6f61);border-radius:29px;}
"""


def prompt_slide(n, p):
    sid, idx = f"s{n+2}", n + 1
    toks, count = words(p["prompt"], sid)
    sub_lines = 2 if len(p["sub"]) > 30 else 1
    card_top = 600 if sub_lines == 2 else 560
    pfs = 37 if len(p["prompt"]) < 230 else 35
    css = PROMPT_CSS.replace("{CARD_TOP}", str(card_top)).replace("{PFS}", str(pfs))
    body = f"""
    <div class="num" id="{sid}-num">0{n+1}</div>
    <div class="head">
      <div class="kicker" id="{sid}-kicker">{esc(p['kicker'])}</div>
      <h1 class="title"><span id="{sid}-t1">{esc(p['t1'])}</span><span class="grad" id="{sid}-t2">{esc(p['t2'])}</span></h1>
      <p class="sub" id="{sid}-sub">{esc(p['sub'])}</p>
    </div>
    <div class="card glass" id="{sid}-card">
      <div class="card-head"><div class="lights"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div><div class="app">Claude</div></div>
      <div class="label" id="{sid}-label">העתיקו את הפרומפט:</div>
      <p class="prompt" id="{sid}-prompt">{toks}</p>
      <div class="copy" id="{sid}-copy" data-layout-allow-overlap><span class="c1" id="{sid}-c1">⧉ העתקה</span><span class="c2" id="{sid}-c2">✓ הועתק</span></div>
    </div>"""
    gap = min(0.085, 2.5 / count)
    js = f"""
    tl.fromTo("#{sid}-num",{{opacity:0,x:-50}},{{opacity:1,x:0,duration:.9,ease:"expo.out"}},0.05);
    tl.fromTo("#{sid}-kicker",{{opacity:0,scale:.8}},{{opacity:1,scale:1,duration:.5,ease:"back.out(1.6)"}},0.1);
    tl.fromTo("#{sid}-t1",{{opacity:0,filter:"blur(10px)"}},{{opacity:1,filter:"blur(0px)",duration:.35,ease:"power3.out"}},0.25);
    tl.fromTo("#{sid}-t2",{{opacity:0,filter:"blur(10px)"}},{{opacity:1,filter:"blur(0px)",duration:.35,ease:"power3.out"}},0.4);
    tl.fromTo("#{sid}-sub",{{opacity:0}},{{opacity:1,duration:.5,ease:"power2.out"}},0.65);
    tl.fromTo("#{sid}-card",{{opacity:0,y:40,scale:.97}},{{opacity:1,y:0,scale:1,duration:.8,ease:"expo.out"}},0.85);
    tl.fromTo("#{sid}-label",{{opacity:0}},{{opacity:1,duration:.3}},1.1);
    tl.fromTo("#{sid}-prompt .w",{{opacity:0,filter:"blur(6px)"}},{{opacity:1,filter:"blur(0px)",duration:.16,ease:"power2.out",stagger:{gap:.4f}}},1.3);
    tl.fromTo("#{sid}-c2",{{opacity:0}},{{opacity:1,duration:.2}},{1.3+gap*count+0.35:.2f});
    tl.fromTo("#{sid}-copy",{{scale:1}},{{scale:1.08,duration:.15,ease:"power2.out",yoyo:true,repeat:1}},{1.3+gap*count+0.35:.2f});
"""
    return sid, scene(sid, idx, css, body, js)


# ---------------------------------------------------------------- slide 7
def need_slide():
    sid, idx = "s7", 6
    rows = "".join(
        f'<div class="row glass" id="{sid}-r{k}"><span class="x">✕</span><span class="txt">{esc(t)}'
        f'<i class="strike" id="{sid}-k{k}"></i></span></div>'
        for k, t in enumerate(NEED["items"])
    )
    lines = "".join(f'<div class="ln" id="{sid}-l{k}">{rich(t)}</div>' for k, t in enumerate(NEED["lines"]))
    css = """
#root .dont{position:absolute;top:180px;right:72px;font-size:64px;font-weight:900;}
#root .rows{position:absolute;top:300px;right:72px;left:72px;display:flex;flex-direction:column;gap:18px;}
#root .row{position:relative;height:96px;border-radius:22px;display:flex;align-items:center;gap:22px;padding:0 30px;font-size:40px;font-weight:500;background:rgba(17,14,27,.75);}
#root .row .x{color:#ff6f61;font-size:34px;font-weight:900;}
#root .row .txt{position:relative;display:inline-block;}
#root .strike{position:absolute;right:-6px;left:-6px;top:52%;height:4px;border-radius:2px;background:#ff6f61;transform-origin:100% 50%;}
#root .do{position:absolute;top:800px;right:72px;font-size:40px;font-weight:700;color:#ffb39f;}
#root .lines{position:absolute;top:870px;right:72px;left:72px;font-size:70px;line-height:1.18;font-weight:900;}
"""
    body = f"""
    <div class="dont" id="{sid}-dont">{esc(NEED['dont'])}</div>
    <div class="rows">{rows}</div>
    <div class="do" id="{sid}-do">{esc(NEED['do'])}</div>
    <div class="lines">{lines}</div>"""
    js = f'    tl.fromTo("#{sid}-dont",{{opacity:0,filter:"blur(10px)"}},{{opacity:1,filter:"blur(0px)",duration:.35,ease:"power3.out"}},0.1);\n'
    for k in range(len(NEED["items"])):
        js += f'    tl.fromTo("#{sid}-r{k}",{{opacity:0,x:-40}},{{opacity:1,x:0,duration:.6,ease:"expo.out"}},{0.35+k*0.14:.2f});\n'
    for k in range(len(NEED["items"])):
        t = 1.3 + k * 0.28
        js += f'    tl.fromTo("#{sid}-k{k}",{{scaleX:0}},{{scaleX:1,duration:.35,ease:"power3.inOut"}},{t:.2f});\n'
        js += f'    tl.to("#{sid}-r{k}",{{opacity:.45,duration:.3}},{t+0.2:.2f});\n'
    js += f'    tl.fromTo("#{sid}-do",{{opacity:0}},{{opacity:1,duration:.4}},2.65);\n'
    for k in range(len(NEED["lines"])):
        js += f'    tl.fromTo("#{sid}-l{k}",{{opacity:0,filter:"blur(10px)"}},{{opacity:1,filter:"blur(0px)",duration:.35,ease:"power3.out"}},{2.9+k*0.35:.2f});\n'
    return sid, scene(sid, idx, css, body, js)


# ---------------------------------------------------------------- slide 8
def cta_slide():
    sid, idx = "s8", 7
    css = """
#root .tagwrap{position:absolute;top:150px;left:0;right:0;text-align:center;}
#root .q{position:absolute;top:240px;left:90px;right:90px;text-align:center;font-family:'Frank Ruhl Libre',serif;font-size:42px;line-height:1.4;font-weight:500;color:#e6ddff;}
#root .label{position:absolute;top:400px;left:0;right:0;text-align:center;font-size:44px;font-weight:700;color:rgba(255,255,255,.85);}
#root .word{position:absolute;top:440px;left:0;right:0;text-align:center;font-size:250px;line-height:1.1;font-weight:900;}
#root .comment{position:absolute;top:760px;left:150px;right:150px;height:116px;border-radius:30px;display:flex;align-items:center;gap:22px;padding:0 28px;background:rgba(17,14,27,.85);}
#root .avatar{width:66px;height:66px;border-radius:33px;background:radial-gradient(circle at 35% 30%,#ffd2a8,#ff6f61 45%,#7c5cff);flex:none;}
#root .who{display:flex;flex-direction:column;}
#root .who small{font-size:28px;color:rgba(255,255,255,.55);direction:ltr;text-align:right;}
#root .who b{font-size:36px;font-weight:800;}
#root .heart{margin-right:auto;font-size:40px;color:rgba(255,255,255,.35);position:relative;width:44px;height:44px;}
#root .heart span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;}
#root .heart .on{color:#ff3b5c;}
#root .dm{position:absolute;top:905px;left:200px;right:200px;border-radius:26px;padding:18px 26px;background:linear-gradient(90deg,rgba(255,111,97,.22),rgba(124,92,255,.22));border:1.5px solid rgba(255,255,255,.16);text-align:center;}
#root .dm small{display:block;font-size:28px;color:rgba(255,255,255,.7);margin-bottom:6px;}
#root .dm b{font-size:32px;font-weight:800;}
#root .bottom{position:absolute;top:1060px;left:100px;right:100px;text-align:center;font-size:36px;line-height:1.4;font-weight:500;color:rgba(255,255,255,.9);}
"""
    body = f"""
    <div class="tagwrap"><span class="kicker" id="{sid}-tag">{esc(CTA['tag'])}</span></div>
    <p class="q" id="{sid}-q">{esc(CTA['q'])}</p>
    <div class="label" id="{sid}-label">{esc(CTA['label'])}</div>
    <div class="word grad" id="{sid}-word">{esc(CTA['word'])}</div>
    <div class="comment glass" id="{sid}-comment"><div class="avatar"></div><div class="who"><small>you</small><b>{esc(CTA['word'])}</b></div>
      <div class="heart" data-layout-allow-overlap><span>♡</span><span class="on" id="{sid}-heart">♥</span></div></div>
    <div class="dm" id="{sid}-dm"><small>{esc(CTA['dm_head'])}</small><b>{esc(CTA['dm_file'])}</b></div>
    <p class="bottom" id="{sid}-bottom">{rich(CTA['bottom'])}</p>"""
    js = f"""
    tl.fromTo("#{sid}-tag",{{opacity:0,scale:.8}},{{opacity:1,scale:1,duration:.5,ease:"back.out(1.6)"}},0.05);
    tl.fromTo("#{sid}-q",{{opacity:0,filter:"blur(8px)"}},{{opacity:1,filter:"blur(0px)",duration:.4,ease:"power3.out"}},0.2);
    tl.fromTo("#{sid}-label",{{opacity:0}},{{opacity:1,duration:.4}},0.7);
    tl.fromTo("#{sid}-word",{{opacity:0,scale:.82,filter:"blur(14px)"}},{{opacity:1,scale:1,filter:"blur(0px)",duration:.9,ease:"expo.out"}},0.95);
    tl.fromTo("#{sid}-comment",{{opacity:0,y:50}},{{opacity:1,y:0,duration:.7,ease:"expo.out"}},1.8);
    tl.fromTo("#{sid}-heart",{{opacity:0,scale:.3}},{{opacity:1,scale:1,duration:.5,ease:"back.out(2.2)"}},2.5);
    tl.fromTo("#{sid}-dm",{{opacity:0,y:30,scale:.95}},{{opacity:1,y:0,scale:1,duration:.7,ease:"expo.out"}},3.0);
    tl.fromTo("#{sid}-bottom",{{opacity:0}},{{opacity:1,duration:.6,ease:"power2.out"}},3.6);
"""
    return sid, scene(sid, idx, css, body, js)


# ---------------------------------------------------------------- index
def main():
    here = pathlib.Path(__file__).parent
    comp = here / "compositions"
    comp.mkdir(exist_ok=True)
    scenes = [cover()] + [prompt_slide(i, p) for i, p in enumerate(PROMPTS)] + [need_slide(), cta_slide()]
    hosts = []
    t = 0
    for i, (sid, src) in enumerate(scenes):
        (comp / f"{sid}.html").write_text(src, encoding="utf-8")
        hosts.append(
            f'      <div id="{sid}" class="clip" data-composition-id="{sid}" data-composition-src="compositions/{sid}.html" '
            f'data-start="{t}" data-duration="{DUR[sid]}" data-track-index="0" data-track-kind="graphics" '
            f'data-width="1080" data-height="1350"></div>'
        )
        t += DUR[sid]
    total = t
    index = f"""<!doctype html>
<html lang="he">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1350" />
    <script src="assets/gsap.min.js"></script>
    <style>
      * {{ margin: 0; padding: 0; box-sizing: border-box; }}
      html, body {{ width: 1080px; height: 1350px; overflow: hidden; background: #0b0912; }}
      #root {{ position: relative; width: 100%; height: 100%; }}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="{total}" data-width="1080" data-height="1350">
{chr(10).join(hosts)}
    </div>
    <script>
      const tl = gsap.timeline({{ paused: true }});
      window.__timelines = window.__timelines || {{}};
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
"""
    (here / "index.html").write_text(index, encoding="utf-8")
    print(f"wrote {len(scenes)} scenes, {total}s")


if __name__ == "__main__":
    main()
