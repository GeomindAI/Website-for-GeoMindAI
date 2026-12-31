#!/usr/bin/env python3
"""Build geomindai.com from the sources in _src/.

GitHub Pages ignores folders that start with an underscore, so _src/ is never published.

  _src/layout.html      page shell: <head>, header, footer
  _src/partials/*.html  shared pieces (header, footer, contact band)
  _src/pages/*.html     one file per page: front matter, then the content of <main>
  _src/icons.py         inline SVG icons

Run from anywhere:

    py -3 -I _src/build.py

It writes every page, sitemap.xml and robots.txt, then checks the result
(links, anchors, one <h1> per page, image alt text, words that must never appear).
Edit the sources, not the generated index.html files.
"""
from __future__ import annotations

import datetime
import hashlib
import html
import json
import pathlib
import re
import subprocess
import sys

from bs4 import BeautifulSoup

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "_src"
sys.path.insert(0, str(SRC))
from icons import ICONS  # noqa: E402

SITE = "https://geomindai.com"
SITE_NAME = "GeoMind AI"
TODAY = datetime.date.today()
DEFAULT_OG = "/assets/images/og-card.jpg"

# Words that must never reach the site. The list is private and stays outside this repo.
WORD_LIST = pathlib.Path.home() / ".config" / "geomind-site" / "never-on-the-site.txt"

TOKEN = re.compile(r"\{\{\s*(>?)\s*([a-zA-Z_][\w-]*)(?::([^}]*?))?\s*\}\}")


# --------------------------------------------------------------------------- sources

def read_page(path: pathlib.Path) -> dict:
    text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if not m:
        raise SystemExit(f"{path.name}: missing front matter")
    meta: dict[str, str] = {}
    for line in m.group(1).splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, _, value = line.partition(":")
        meta[key.strip()] = value.strip()
    body = m.group(2)
    blocks = {"content": body, "head": "", "scripts": ""}
    parts = re.split(r"<!--@(head|scripts)-->\n?", body)
    if len(parts) > 1:
        blocks["content"] = parts[0]
        for name, chunk in zip(parts[1::2], parts[2::2]):
            blocks[name] = chunk
    for req in ("url", "title", "description"):
        if req not in meta:
            raise SystemExit(f"{path.name}: front matter needs '{req}'")
    meta["_source"] = path.name
    meta.update({f"_{k}": v for k, v in blocks.items()})
    return meta


def asset_url(path: str) -> str:
    """/styles/site.css -> /styles/site.css?v=<hash of the file>, so browsers pick up changes."""
    file = ROOT / path.lstrip("/")
    if not file.is_file():
        raise SystemExit(f"asset not found: {path}")
    digest = hashlib.sha1(file.read_bytes()).hexdigest()[:8]
    return f"{path}?v={digest}"


def icon(name: str) -> str:
    if name not in ICONS:
        raise SystemExit(f"unknown icon: {name}")
    return (
        '<svg class="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" '
        'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
        f"{ICONS[name]}</svg>"
    )


# --------------------------------------------------------------------------- rendering

def render(template: str, ctx: dict, depth: int = 0) -> str:
    if depth > 6:
        raise SystemExit("partials are nested too deep")

    def sub(m: re.Match) -> str:
        is_partial, name, arg = m.group(1), m.group(2), m.group(3)
        if is_partial:
            partial = SRC / "partials" / f"{name}.html"
            if not partial.is_file():
                raise SystemExit(f"partial not found: {name}")
            return render(partial.read_text(encoding="utf-8"), ctx, depth + 1)
        if name == "icon":
            return icon(arg.strip())
        if name == "asset":
            return asset_url(arg.strip())
        if name == "active":
            return " is-active" if ctx.get("nav") == arg.strip() else ""
        if name == "current":
            return ' aria-current="page"' if ctx.get("url") == arg.strip() else ""
        if name in ctx:
            return str(ctx[name])
        raise SystemExit(f"{ctx.get('_source')}: unknown token {{{{{name}}}}}")

    return TOKEN.sub(sub, template)


def breadcrumb_items(page: dict, by_url: dict) -> list[tuple[str, str]]:
    url = page["url"]
    if url == "/" or not url.startswith("/") or not url.endswith("/"):
        return []
    items = [("Home", "/")]
    parts = [p for p in url.strip("/").split("/") if p]
    for i in range(len(parts)):
        u = "/" + "/".join(parts[: i + 1]) + "/"
        target = by_url.get(u)
        if target:
            items.append((target.get("crumb") or target["title"].split("|")[0].strip(), u))
    return items


def breadcrumb_html(items: list[tuple[str, str]]) -> str:
    if len(items) < 2:
        return ""
    out = ['<nav class="crumbs" aria-label="Breadcrumb"><ol>']
    for i, (name, url) in enumerate(items):
        if i == len(items) - 1:
            out.append(f'<li aria-current="page">{html.escape(name)}</li>')
        else:
            out.append(f'<li><a href="{url}">{html.escape(name)}</a></li>')
    out.append("</ol></nav>")
    return "".join(out)


def jsonld(page: dict, crumbs: list[tuple[str, str]], content_html: str) -> str:
    org = {
        "@type": "Organization",
        "@id": f"{SITE}/#organization",
        "name": SITE_NAME,
        "legalName": "GEOMINDAI",
        "url": f"{SITE}/",
        "logo": f"{SITE}/assets/images/logo-512.png",
        "foundingDate": "2025-01-29",
        "description": "Geoscience data and AI practice: mineral prospectivity mapping with machine learning, drill "
                       "database health checks, QA/QC management, historic data recovery and AI setup.",
        "founder": {"@id": f"{SITE}/about/#rami-haider"},
    }
    person = {
        "@type": "Person",
        "@id": f"{SITE}/about/#rami-haider",
        "name": "Rami Haider",
        "alternateName": "Rami Abou-Shamalah",   # the name on the PGO register
        "honorificSuffix": "P.Geo.",
        "jobTitle": "Founder, geologist and data scientist",
        "knowsAbout": ["Mineral prospectivity mapping", "Machine learning", "Data science", "Economic geology",
                       "Drill hole databases", "QA/QC", "Geophysics"],
        "worksFor": {"@id": f"{SITE}/#organization"},
        "url": f"{SITE}/about/",
        "sameAs": ["https://www.linkedin.com/in/ramihaider/", "https://ramihaider.me"],
    }
    canonical = SITE + page["url"]
    graph: list[dict] = [org]
    if page["url"] in ("/", "/about/", "/services/mineral-prospectivity-mapping/", "/services/database-qaqc-management/", "/services/historic-data-recovery/", "/services/ai-for-exploration-teams/", "/services/custom-software/", "/services/drill-database-health-check/"):
        graph.append(person)
    if page["url"] == "/":
        graph.append({"@type": "WebSite", "@id": f"{SITE}/#website", "url": f"{SITE}/", "name": SITE_NAME,
                      "publisher": {"@id": f"{SITE}/#organization"}})
    graph.append({
        "@type": "WebPage", "@id": canonical + "#webpage", "url": canonical,
        "name": page["title"], "description": page["description"],
        "isPartOf": {"@id": f"{SITE}/#website"}, "inLanguage": "en",
    })
    if len(crumbs) > 1:
        graph.append({
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "name": name, "item": SITE + url}
                for i, (name, url) in enumerate(crumbs)
            ],
        })
    if page.get("schema") == "service":
        graph.append({
            "@type": "Service",
            "name": page.get("service_name") or page["title"].split("|")[0].strip(),
            "serviceType": page.get("service_type", "Geoscience data services"),
            "description": page["description"],
            "url": canonical,
            "provider": {"@id": f"{SITE}/#organization"},
        })
    if page.get("schema") == "article":
        graph.append(person)
        graph.append({
            "@type": "BlogPosting",
            "headline": page["title"].split("|")[0].strip(),
            "description": page["description"],
            "datePublished": page["published"],
            "dateModified": page.get("updated", page["published"]),
            "author": {"@id": f"{SITE}/about/#rami-haider"},
            "publisher": {"@id": f"{SITE}/#organization"},
            "mainEntityOfPage": {"@id": canonical + "#webpage"},
            "image": SITE + page.get("og_image", DEFAULT_OG),
            "inLanguage": "en",
        })
    # FAQ blocks become FAQPage data automatically.
    soup = BeautifulSoup(content_html, "lxml")
    faqs = []
    for d in soup.select("details.faq"):
        q = d.find("summary")
        a = d.find(class_="faq__a")
        if q and a:
            faqs.append({"@type": "Question", "name": q.get_text(" ", strip=True),
                         "acceptedAnswer": {"@type": "Answer", "text": a.get_text(" ", strip=True)}})
    if faqs:
        graph.append({"@type": "FAQPage", "mainEntity": faqs})
    data = {"@context": "https://schema.org", "@graph": graph}
    return '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "</script>"


# --------------------------------------------------------------------------- articles

# Order of the sections on /blog/. An article names its section in the front matter: `topic: qaqc`.
TOPICS = {
    "tools": "Free tools",
    "drill": "Drill holes and core",
    "qaqc": "Assays and QA/QC",
    "ai": "AI in geology and exploration",
    "maps": "Maps, GIS and code",
    "software": "Databases and file formats",
    "public": "Public data",
    "rules": "Reporting rules",
}


def nice_date(iso: str) -> str:
    d = datetime.date.fromisoformat(iso)
    return f"{d:%b} {d.day}, {d.year}"


def post_card(p: dict, tag: str = "h3") -> str:
    name = html.escape(p.get("card") or p["title"].split("|")[0].strip())
    return (f'<a class="post" href="{p["url"]}"><div><{tag}>{name}</{tag}><p>{html.escape(p["short"])}</p></div>'
            f'<div class="post__meta"><span>{nice_date(p.get("updated", p["published"]))}</span></div></a>')


def articles(pages: list[dict]) -> list[dict]:
    found = [p for p in pages if p.get("schema") == "article"]
    for p in found:
        if p.get("topic") not in TOPICS or not p.get("short"):
            raise SystemExit(f"{p['_source']}: an article needs 'topic' (one of {', '.join(TOPICS)}) and 'short'")
    return found


def post_list(pages: list[dict]) -> str:
    """Every article, grouped by topic, for /blog/."""
    arts, out = articles(pages), []
    used = [k for k in TOPICS if any(p["topic"] == k for p in arts)]
    out.append('<ul class="keyfacts topics">' + "".join(f'<li><a href="#{k}">{TOPICS[k]}</a></li>' for k in used) + "</ul>")
    for k in used:
        group = sorted((p for p in arts if p["topic"] == k), key=lambda p: int(p.get("order", 50)))
        out.append(f'<h2 class="posts__head" id="{k}">{TOPICS[k]}</h2><div class="posts">' + "".join(post_card(p) for p in group) + "</div>")
    return "".join(out)


def read_next(page: dict, pages: list[dict]) -> str:
    """Three more articles: the ones named in `next:`, then others on the same topic."""
    arts = {p["url"]: p for p in articles(pages) if p["url"] != page["url"]}
    picks = [f"/blog/{slug.strip()}/" for slug in page.get("next", "").split(",") if slug.strip()]
    for url in picks:
        if url not in arts:
            raise SystemExit(f"{page['_source']}: 'next' names an article that does not exist: {url}")
    picks += [u for u, p in arts.items() if p["topic"] == page["topic"] and u not in picks]
    cards = "".join(post_card(arts[u]) for u in picks[:3])
    return ('<section class="section section--tight"><div class="wrap"><h2 class="posts__head">Read next</h2>'
            f'<div class="posts">{cards}</div></div></section>') if cards else ""


def guides(page: dict, pages: list[dict]) -> str:
    """The articles a service or product page names in `guides:`. Put {{guides}} where they should appear."""
    arts = {p["url"]: p for p in articles(pages)}
    urls = [f"/blog/{slug.strip()}/" for slug in page.get("guides", "").split(",") if slug.strip()]
    for url in urls:
        if url not in arts:
            raise SystemExit(f"{page['_source']}: 'guides' names an article that does not exist: {url}")
    cards = "".join(post_card(arts[u]) for u in urls)
    return ('<section class="section section--tight"><div class="wrap"><h2 class="posts__head">Guides on this topic</h2>'
            f'<div class="posts">{cards}</div></div></section>') if cards else ""


def feed(pages: list[dict]) -> str:
    arts = sorted(articles(pages), key=lambda p: (p["published"], p["url"]), reverse=True)
    when = lambda iso: f"{datetime.date.fromisoformat(iso):%a, %d %b %Y} 12:00:00 GMT"
    items = "".join(
        f"  <item><title>{html.escape(p['title'].split('|')[0].strip())}</title><link>{SITE}{p['url']}</link>"
        f"<guid>{SITE}{p['url']}</guid><pubDate>{when(p['published'])}</pubDate>"
        f"<description>{html.escape(p['description'])}</description></item>\n" for p in arts)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>\n'
            f"  <title>GeoMind AI Insights</title><link>{SITE}/blog/</link>"
            "<description>Drill data, QA/QC, maps and AI for geologists.</description><language>en</language>\n"
            f"{items}</channel></rss>\n")


def out_path(url: str) -> pathlib.Path:
    if url.endswith(".html"):
        return ROOT / url.lstrip("/")
    return ROOT / url.strip("/") / "index.html" if url != "/" else ROOT / "index.html"


def last_changed(source: str) -> str:
    """The day a page's own source last changed, so the sitemap does not claim every page is new."""
    rel = f"_src/pages/{source}"
    try:
        run = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
        if not run("status", "--porcelain", "--", rel):
            return run("log", "-1", "--format=%cs", "--", rel) or TODAY.isoformat()
    except (OSError, subprocess.CalledProcessError):
        pass
    return TODAY.isoformat()


def stack_headings(content: str) -> str:
    """Tables with the class table--stack become blocks on a phone, where the heading row is hidden.
    Each cell gets its column heading, and the style sheet prints it in front. table--bare: cells that explain themselves."""
    def table(m: re.Match) -> str:
        heads = [re.sub(r"<[^>]+>", "", h).strip() for h in re.findall(r"<th[^>]*>(.*?)</th>", m.group(2), re.S)]

        def row(r: re.Match) -> str:
            n = [0]

            def cell(c: re.Match) -> str:
                i, n[0] = n[0], n[0] + 1
                if c.group(1) == "th" or i >= len(heads) or not heads[i]:
                    return c.group(0)
                label = heads[i] + ("" if heads[i][-1] in "?:" else ":")
                return f'<td data-h="{html.escape(html.unescape(label), quote=True)}"{c.group(2)}>'
            return re.sub(r"<(th|td)((?:\s[^>]*)?)>", cell, r.group(0))
        return m.group(1) + m.group(2) + re.sub(r"<tr>.*?</tr>", row, m.group(3), flags=re.S)
    return re.sub(r'(<table class="[^"]*table--stack(?![^"]*table--bare)[^"]*">\s*)(<thead>.*?</thead>)(.*?</table>)', table, content, flags=re.S)


def build() -> list[dict]:
    layout = (SRC / "layout.html").read_text(encoding="utf-8")
    pages = [read_page(p) for p in sorted((SRC / "pages").glob("*.html"))]
    by_url = {p["url"]: p for p in pages}
    if len(by_url) != len(pages):
        raise SystemExit("two pages share the same url")

    for page in pages:
        crumbs = breadcrumb_items(page, by_url)
        ctx = dict(page)
        ctx["year"] = TODAY.year
        ctx["canonical"] = SITE + (page["url"] if not page["url"].endswith("404.html") else "/")
        ctx["og_title"] = html.escape(page.get("og_title") or page["title"].split("|")[0].strip(), quote=True)
        ctx["title"] = html.escape(page["title"], quote=True)
        ctx["description"] = html.escape(page["description"], quote=True)
        ctx["og_image"] = SITE + page.get("og_image", DEFAULT_OG)
        ctx["robots"] = f'<meta name="robots" content="{page["robots"]}">' if page.get("robots") else ""
        ctx["body_class"] = page.get("body_class", "")
        ctx["breadcrumb"] = breadcrumb_html(crumbs)
        is_article = page.get("schema") == "article"
        ctx["og_type"] = "article" if is_article else "website"
        ctx["article_meta"] = (f'<meta property="article:published_time" content="{page["published"]}">\n'
                               f'<meta property="article:modified_time" content="{page.get("updated", page["published"])}">\n') if is_article else ""
        ctx["guides"] = guides(page, pages) if page.get("guides") else ""
        if page["url"] == "/blog/":
            ctx["post_list"] = post_list(pages)
        content = stack_headings(render(page["_content"], ctx))
        if is_article:
            content += read_next(page, pages)
        ctx["content"] = content
        ctx["head"] = render(page["_head"], ctx)
        ctx["scripts"] = render(page["_scripts"], ctx)
        ctx["jsonld"] = jsonld(page, crumbs, content) if not page.get("robots") else ""
        out = render(layout, ctx)
        # The doctype stays the very first thing in the file; the note goes right after it.
        note = "<!-- Generated by _src/build.py from _src/pages/%s. Edit the source, not this file. -->" % page["_source"]
        if not out.startswith("<!DOCTYPE html>\n"):
            raise SystemExit("layout must start with <!DOCTYPE html>")
        out = "<!DOCTYPE html>\n" + note + "\n" + out[len("<!DOCTYPE html>\n"):]
        target = out_path(page["url"])
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(out, encoding="utf-8", newline="\n")
        page["_out"] = target

    # sitemap + robots
    urls = [p for p in pages if p.get("sitemap", "yes") != "no" and not p.get("robots")]
    urls.sort(key=lambda p: (p["url"].count("/"), p["url"]))
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for p in urls:
        prio = "1.0" if p["url"] == "/" else ("0.9" if p["url"].startswith("/services/") else "0.7")
        lines.append(f"  <url><loc>{SITE}{p['url']}</loc><lastmod>{last_changed(p["_source"])}</lastmod><priority>{prio}</priority></url>")
    lines.append("</urlset>")
    (ROOT / "sitemap.xml").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    (ROOT / "feed.xml").write_text(feed(pages), encoding="utf-8", newline="\n")
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n", encoding="utf-8", newline="\n")
    return pages


# --------------------------------------------------------------------------- checks

def published_files() -> set[str] | None:
    """Every file git holds or would add, spelled exactly. None when git is not available."""
    try:
        raw = subprocess.run(
            ["git", "-c", "core.quotepath=off", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            cwd=ROOT, capture_output=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        return None
    return {name for name in raw.decode("utf-8", "replace").split("\0") if name}


def check(pages: list[dict]) -> int:
    problems: list[str] = []
    never = []
    if WORD_LIST.is_file():
        never = [w.strip().lower() for w in WORD_LIST.read_text(encoding="utf-8").splitlines() if w.strip() and not w.startswith("#")]
    if not never:
        problems.append(f"the private word list is missing or empty: {WORD_LIST}")
    warnings: list[str] = []
    ids_by_file: dict[pathlib.Path, set[str]] = {}
    soups: dict[pathlib.Path, BeautifulSoup] = {}
    for page in pages:
        soup = BeautifulSoup(page["_out"].read_text(encoding="utf-8"), "lxml")
        soups[page["_out"]] = soup
        ids_by_file[page["_out"]] = {t["id"] for t in soup.select("[id]")}

    known = published_files()

    def resolve(url: str) -> pathlib.Path | None:
        path = url.split("#")[0].split("?")[0]
        if not path.startswith("/"):
            return None
        f = ROOT / path.lstrip("/")
        if f.is_dir():
            f = f / "index.html"
        if not f.is_file():
            return None
        # The web host tells upper and lower case apart and only has what git holds.
        # Windows does neither, so a file can open here and still be missing on the live site.
        if known is not None and f.relative_to(ROOT).as_posix() not in known:
            return None
        return f

    for page in pages:
        name = page["_source"]
        soup = soups[page["_out"]]
        raw = page["_out"].read_text(encoding="utf-8")
        h1 = soup.find_all("h1")
        if len(h1) != 1:
            problems.append(f"{name}: {len(h1)} <h1> elements (need exactly 1)")
        if len(page["title"]) > 65:
            warnings.append(f"{name}: title is {len(page['title'])} characters (aim for 65 or fewer)")
        if not 70 <= len(page["description"]) <= 165 and not page.get("robots"):
            warnings.append(f"{name}: description is {len(page['description'])} characters (aim for 70 to 165)")
        for img in soup.find_all("img"):
            if img.get("alt") is None:
                problems.append(f"{name}: <img src={img.get('src')}> has no alt")
            if not (img.get("width") and img.get("height")):
                warnings.append(f"{name}: <img src={img.get('src')}> has no width/height")
        visible = soup.get_text(" ").lower() + " " + " ".join(
            str(v) for t in soup.find_all(True) for v in t.attrs.values())
        for word in never:
            if re.search(r"(?<![a-z])" + re.escape(word) + r"(?![a-z])", visible):
                problems.append(f"{name}: forbidden word '{word}'")
        if "{{" in raw.replace('{{"', ""):
            problems.append(f"{name}: unrendered token left in the page")
        for tag, attr in (("a", "href"), ("link", "href"), ("script", "src"), ("img", "src"), ("source", "src"), ("video", "poster"),
                          ("video", "data-src"), ("source", "data-src")):
            for el in soup.find_all(tag):
                url = el.get(attr)
                if not url or url.startswith(("http://", "https://", "mailto:", "tel:", "data:")):
                    continue
                if url.startswith("#"):
                    if len(url) > 1 and url[1:] not in ids_by_file[page["_out"]]:
                        problems.append(f"{name}: anchor {url} does not exist on the page")
                    continue
                if not url.startswith("/"):
                    problems.append(f"{name}: relative link {url} (use a path that starts with /)")
                    continue
                target = resolve(url)
                if target is None:
                    problems.append(f"{name}: broken link {url}")
                elif "#" in url and target in ids_by_file:
                    frag = url.split("#", 1)[1]
                    if frag and frag not in ids_by_file[target]:
                        problems.append(f"{name}: {url} points at an id that is not on that page")

        # Files named anywhere else on the page, such as the example behind a button.
        for el in soup.find_all(True):
            for attr, value in el.attrs.items():
                if isinstance(value, str) and attr not in ("href", "src", "poster") and re.match(r"/(assets|js|styles)/\S+\.\w+", value) and resolve(value) is None:
                    problems.append(f"{name}: {attr} names a file that is missing: {value}")

    # Files the scripts load by name, which no page links to.
    wanted = [f"/assets/MPM/overlays/{metal}{size}.webp"
              for metal in ("au", "ag", "cu", "co", "ni") for size in ("", "-512", "-1024")]
    wanted += ["/assets/MPM/overlays/geology.webp", "/assets/MPM/overlays/faults.txt", "/assets/images/og-card.jpg"]
    data_js = ROOT / "js" / "prospectivity-data.js"
    if data_js.is_file():
        found = re.search(r"blocks:\s*\[(.*?)\]", data_js.read_text(encoding="utf-8"), re.S)
        if found:
            wanted += [f"/assets/MPM/grid/b{block}.bin" for block in re.findall(r"'(-?\d+_-?\d+)'", found.group(1))]
    missing = [w for w in wanted if resolve(w) is None]
    if missing:
        problems.append(f"{len(missing)} file(s) the scripts load are missing or not in git, e.g. {', '.join(missing[:3])}")

    for w in warnings:
        print("  note:", w)
    for p in problems:
        print("  PROBLEM:", p)
    return len(problems)


def main() -> None:
    pages = build()
    print(f"built {len(pages)} pages + sitemap.xml + robots.txt")
    for p in sorted(pages, key=lambda p: p["url"]):
        print(f"  {p['url']:<48} {p['_out'].stat().st_size / 1024:6.1f} KB")
    bad = check(pages)
    print("checks:", "all passed" if not bad else f"{bad} problem(s)")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
