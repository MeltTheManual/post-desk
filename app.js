"use strict";
const REPO = "MeltTheManual/linkedin-posts";
const API = `https://api.github.com/repos/${REPO}/`;
const LIMIT = 3000;
const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const PLACES = 10;
let key = store.get("key"), data, sha, buffer = {}, now = null, base = null, busy = false;

class Refused extends Error {}
async function api(file, options = {}) {
  let r;
  try {
    r = await fetch(API + file, { ...options, cache: "no-store", headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${key}`, "X-GitHub-Api-Version": "2022-11-28" } });
  } catch { throw new Refused("No connection. Your text is safe on this device. Try again."); }
  if (r.status === 401) { lock("The key does not work any more. Make a new one."); throw new Refused("The key does not work any more."); }
  if (r.status === 403 && options.method) throw new Refused("GitHub did not allow the save. Your key needs Contents: Read and write.");
  return r;
}
const decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), c => c.charCodeAt(0)));
const encode = text => { let s = ""; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
async function load() {
  const [a, b] = await Promise.all([api("contents/posts.json?ref=main"), api("contents/buffer.json?ref=main")]);
  if (a.status === 404) throw new Refused("This key cannot open your posts. Choose the repository linkedin-posts for it.");
  if (!a.ok || !(b.ok || b.status === 404)) throw new Refused(`GitHub has a problem (${a.status}, ${b.status}). Try again in a minute.`);
  const file = await a.json();
  data = JSON.parse(decode(file.content));
  sha = file.sha;
  buffer = b.ok ? JSON.parse(decode((await b.json()).content)) : {};
}
async function save(message, change) {
  for (let i = 0; i < 4; i++) {
    const next = structuredClone(data);
    change(next);
    const r = await api("contents/posts.json", { method: "PUT", body: JSON.stringify({ message, sha, branch: "main", content: encode(JSON.stringify(next, null, 1) + "\n") }) });
    if (r.ok) { sha = (await r.json()).content.sha; data = next; return; }
    if (r.status !== 409 && r.status !== 422) throw new Refused(`Not saved. GitHub has a problem (${r.status}). Try again in a minute.`);
    await load();
  }
  throw new Refused("Not saved. Try again.");
}

/* Time: always Karachi, five hours before UTC, with no summer time */
const karachi = (ms = Date.now()) => new Date(ms + 5 * 3600e3).toISOString().slice(0, 16);
const past = at => at <= karachi(Date.now() + 10 * 60e3);
const clock = t => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
const day = d => new Date(d + "T00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const today = (add = 0) => karachi(Date.now() + add * 864e5).slice(0, 10);
const short = d => day(d).split(" ").slice(0, 2).map((w, i) => i ? w : w.slice(0, 3)); // ["Fri", "8"]
const near = d => d === today() ? "Today" : d === today(1) ? "Tomorrow" : short(d).join(" ");
const full = at => `${day(at.slice(0, 10))}, ${clock(at.slice(11))}`;

/* Posts */
const find = (n, d = data) => d.posts.find(p => p.n === n);
const inBuffer = p => buffer[p.n];
const status = p => { const b = inBuffer(p); return b?.status === "scheduled" && b.at <= karachi() && !data.paused ? "out" : b?.status; };
const isOut = p => ["published", "sending", "out"].includes(status(p));
const text = p => inBuffer(p)?.text ?? p.text;
const time = p => isOut(p) || !data.paused && status(p) === "scheduled" && p.ok && !waitsForSync(p) ? inBuffer(p).at : p.at;
const waitsForSync = p => (p.saved ?? 0) > Date.now() - 180e3;
const color = p => p?.type === "My story" ? "Story" : ["Growth", "AI"].includes(p?.type) ? p.type : "None";
function state(p) {
  const s = status(p);
  if (s === "published") return ["published", "Published"];
  if (isOut(p)) return ["published", "Should be out now"];
  if (!p.ok) return ["ask", "Needs your OK"];
  if (data.paused) return ["next", "Nothing goes out now"];
  if (!p.at) return ["ask", "Needs a time"];
  if (!waitsForSync(p)) {
    if (s === "failed") return ["ask", "Buffer could not publish it"];
    if (s === "removed") return ["ask", "Deleted in Buffer"];
  }
  if (s === "scheduled") return ["next", "In Buffer"];
  return past(p.at) ? ["ask", "Its time is past"] : ["next", "Waits for a place"];
}
const taken = (at, not, d = data) => d.posts.some(p => p.n !== not && p.at && (p === find(p.n) ? time(p) : p.at) === at);
function freeTimes(count, d = data) {
  const out = [];
  for (let i = 0; out.length < count && i < 400; i++) for (const t of d.times) {
    const at = karachi(Date.now() + i * 864e5).slice(0, 11) + t;
    if (out.length < count && !past(at) && !taken(at, 0, d)) out.push(at);
  }
  return out;
}
const tidy = t => t.replace(/\r/g, "").split("\n").map(l => l.trimEnd()).join("\n").trim();
const plan = (p, d = data) => p.at && !past(p.at) && !taken(p.at, p.n, d) ? p.at : freeTimes(1, d)[0];

/* The board */
function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }
function icon(name) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), u = document.createElementNS(s.namespaceURI, "use"); u.setAttribute("href", "#i-" + name); s.setAttribute("aria-hidden", "true"); s.append(u); return s; }
const wide = matchMedia("(min-width:1180px)");
const by = (a, b) => (time(a) ?? "9") < (time(b) ?? "9") ? -1 : 1;
const groups = () => { const g = { ask: [], next: [], published: [] }; for (const p of data.posts) g[state(p)[0]].push(p); for (const k in g) g[k].sort(by); return g; };
function cell(p, at, place = "") {
  const [group, label] = state(p), inB = group === "next" && status(p) === "scheduled" && !data.paused, line = text(p).split("\n")[0];
  const b = el("button", { type: "button", className: `cell ${group === "ask" ? "ask" : inB ? "in" : "wait"}${data.paused || data.times.includes(at?.slice(11)) ? "" : " odd"}`, title: `${label}: ${line}` },
    el("i", {}, icon(color(p))), el("time", { textContent: at ? clock(at.slice(11)) : place }), el("span", { textContent: line }));
  b.dataset.c = color(p);
  b.setAttribute("aria-current", now === p.n);
  b.setAttribute("aria-label", `${at ? full(at) : data.paused ? "Paused" : "No time"}, ${p.type || "no topic"}, ${label}: ${line}`);
  b.onclick = () => { location.hash === "#" + p.n ? show(p.n) : location.hash = p.n; };
  return b;
}
function paint() {
  const g = groups(), paused = !!data.paused, next = g.next[0], last = g.next.at(-1), free = p => p.at && !past(p.at) && !g.next.some(q => time(q) === p.at);
  // A post goes in the column of its time. An unusual time goes in the nearest free column.
  const rows = {}, strip = [];
  for (const p of paused ? [] : [...g.next, ...g.ask]) {
    const at = g.next.includes(p) ? time(p) : free(p) ? p.at : null;
    if (!at) { strip.push(p); continue; }
    const row = rows[at.slice(0, 10)] ??= [], minutes = t => t.slice(0, 2) * 60 + +t.slice(3);
    const col = data.times.map((t, i) => [Math.abs(minutes(t) - minutes(at.slice(11))), i]).sort((a, b) => a[0] - b[0]).find(([, i]) => !row[i]);
    col ? row[col[1]] = [p, at] : strip.push(p);
  }
  const line = (cls, head, cells) => { const r = el("div", { className: cls }, head, ...cells); r.style.setProperty("--rows", cells.filter(c => c.className !== "none").length); return r; };
  const name = d => { const [a, b] = short(d); return el("b", {}, a, el("br"), b); };
  $("board").style.setProperty("--cols", data.times.length);
  const fill = n => Array.from({ length: (5 - n % 5) % 5 }, () => el("div", { className: "none" }));
  $("board").replaceChildren(paused ? el("p", { className: "pause", textContent: "Posting is paused. Nothing goes out." }) : line("hours", el("b"), data.times.map(t => el("b", { textContent: clock(t) }))));
  if (strip.length) $("board").append(line("day strip", el("b", { textContent: "!" }), [...strip.map(p => cell(p, p.at)), ...fill(strip.length)]));
  // In a pause the posts stand in their order, five in a row.
  const order = paused ? [...g.ask, ...g.next] : [];
  for (let i = 0; i < order.length; i += 5) {
    const five = order.slice(i, i + 5);
    $("board").append(line("day", el("b", {}, `${i + 1}`, ...(five.length > 1 ? [el("br"), `to ${i + five.length}`] : [])), [...five.map((p, j) => cell(p, null, `${i + j + 1}`)), ...fill(five.length)]));
  }
  const end = Object.keys(rows).sort().at(-1);
  for (let i = 0; !paused && (today(i) <= (end ?? "") || i < 7); i++) { // always at least one week, so that free days are in view
    const row = rows[today(i)] ?? [];
    if (row.length || i) $("board").append(line(row.length ? "day" : "day free", name(today(i)), data.times.map((_, c) => row[c] ? cell(...row[c]) : el("div", { className: "none" }))));
  }

  const say = (id, short, long) => { $(id).querySelector("b").textContent = short; $(id).title = long; $(id).setAttribute("aria-label", long); };
  const inB = g.next.filter(p => status(p) === "scheduled").length, days = last ? Math.round((Date.parse(time(last).slice(0, 10)) - Date.parse(today())) / 864e5) : 0;
  const at = next && time(next);
  say("next", at ? (at.startsWith(today()) ? "" : short(at.slice(0, 10))[0] + " ") + clock(at.slice(11)) : "None", at ? `Next post: ${full(at)}` : "Nothing is scheduled");
  say("full", `${inB}/${PLACES}`, `${inB} of ${PLACES} places in Buffer are full. ${g.next.length - inB} posts wait.`);
  say("days", last ? `Until ${day(time(last).slice(0, 10)).split(" ").slice(1).map(w => w.slice(0, 3)).join(" ")}` : "No posts", last ? `The last post goes out on ${full(time(last))}` : "Write new posts");
  $("days").classList.toggle("soon", days <= 4);
  $("days").hidden = paused;
  if (paused) { say("next", "Paused", "Nothing goes out now"); say("full", `${g.next.length} wait`, `${g.next.length} posts wait`); }
  say("asks", g.ask.length, `${g.ask.length} posts need your OK`);
  $("asks").hidden = !g.ask.length;
  $("asks").onclick = () => { location.hash = g.ask[0].n; };

  $("topics").replaceChildren(...["Growth", "AI", "My story", ""].map(t => {
    const of = list => list.filter(p => (p.type || "") === t).length, out = of(g.published), all = out + of(g.next);
    if (!t && !all) return "";
    const c = color({ type: t }), box = el("p", { title: `${out} posted, ${all - out} ${paused ? "wait" : "scheduled"}` }, icon(c), el("b", { textContent: t || "No topic" }), el("span", { textContent: `${out}/${all}` }));
    box.dataset.c = c;
    box.style.setProperty("--n", Math.max(all, 1));
    return box;
  }));
}

/* The post */
const label = (id, t) => { $(id).querySelector("span").textContent = t; };
const note = (t, bad = false) => { $("note").textContent = t; $("note").classList.toggle("bad", bad); $("note").hidden = !t; };
const changed = () => now !== null && $("text").value !== base.text;
const safeLink = u => /^https:\/\/([\w-]+\.)*linkedin\.com\//.test(u) ? u : "https://www.linkedin.com/";
function show(n) {
  now = n;
  document.body.classList.toggle("reading", n !== null);
  $("post").hidden = n === null;
  $("empty").hidden = n !== null || data.posts.some(p => state(p)[0] !== "published");
  paint();
  if (n === null) return;
  const p = find(n), s = status(p), locked = isOut(p), [group, words] = state(p), at = group === "ask" && !(data.paused && p.at) ? plan(p) : time(p), paused = data.paused && !locked;
  base = { text: text(p), at, saved: p.text };
  let kept = null;
  try { kept = JSON.parse(store.get("draft:" + n)); } catch {}
  if (locked) kept = null;
  $("post").dataset.c = color(p);
  $("topic").firstChild.setAttribute("href", "#i-" + color(p));
  $("when").textContent = paused ? "Paused" : `${near(at.slice(0, 10))}, ${clock(at.slice(11))}`;
  $("status").textContent = words;
  $("text").value = kept?.text ?? base.text;
  $("text").readOnly = locked;
  $("text").scrollTop = 0;
  label("go", !p.ok ? "Approve" : group === "ask" ? "Send again" : "Save");
  $("go").hidden = $("delete").hidden = locked;
  $("link").hidden = !inBuffer(p)?.link;
  if (!$("link").hidden) $("link").href = safeLink(inBuffer(p).link);
  sure(false);
  note(changed() ? "Not saved yet" : "");
  fit();
}
// On a PC the text gets a little smaller until all of it is in view. On a phone the page grows.
function fit() {
  const t = $("text").style;
  t.fontSize = t.height = "";
  if (!wide.matches) { const y = scrollY; t.height = "auto"; t.height = $("text").scrollHeight + "px"; return scrollTo(0, y); }
  for (let size = 18; size > 14 && $("text").scrollHeight > $("text").clientHeight; size -= .5) t.fontSize = size + "px";
}
$("text").oninput = () => {
  const n = tidy($("text").value).length;
  store.set("draft:" + now, changed() ? JSON.stringify({ text: $("text").value }) : null);
  note(n > LIMIT ? `${n.toLocaleString("en")} characters. LinkedIn allows 3,000.` : changed() ? "Not saved yet" : "", n > LIMIT);
  fit();
};
async function work(id, action) {
  if (busy) return;
  busy = true;
  const words = $(id).querySelector("span").textContent;
  label(id, "Saving");
  $("go").disabled = $("delete").disabled = $("text").readOnly = true;
  let done;
  try { done = await action(); } catch (e) { note(e instanceof Refused ? e.message : `Not saved: ${e.message}`, true); }
  busy = false;
  $("go").disabled = $("delete").disabled = false;
  if (done) done(); else { label(id, words); $("text").readOnly = false; fit(); }
}
const go = n => { history.replaceState(null, "", n === null ? location.pathname : "#" + n); show(n); };
$("go").onclick = () => work("go", async () => {
  const n = now, old = base, p0 = find(n), words = tidy($("text").value), inB = !data.paused && status(p0) === "scheduled" && p0.ok, wasAsk = state(p0)[0] === "ask";
  if (!words) throw new Refused("The post is empty. Write some text, or delete the post.");
  if (words.length > LIMIT) throw new Refused("LinkedIn allows 3,000 characters. Make the post shorter.");
  if (!wasAsk && words === old.text) return () => { store.set("draft:" + n, null); show(n); note("Nothing changed"); };
  if (inB && past(old.at)) throw new Refused("This post goes out in a few minutes. Change it on LinkedIn after that.");
  let at;
  await save(wasAsk ? `Approve post ${n}` : `Change post ${n}`, d => {
    const p = find(n, d);
    if (!p) throw new Refused("This post was deleted on another device.");
    if (p.text !== old.saved && p.text !== words) throw new Refused("This post changed on another device. Copy your text and open the page again.");
    at = d.paused && p.at ? p.at : inB ? old.at : plan(p, d);
    Object.assign(p, { text: words, at, ok: true, saved: Date.now() });
    if (["failed", "removed"].includes(buffer[n]?.status)) p.again = Date.now();
  });
  store.set("draft:" + n, null);
  follow();
  return () => {
    const more = wasAsk ? groups().ask : [];
    go(more[0]?.n ?? n);
    note(more.length ? `Approved. ${more.length} more to read.` : wasAsk ? data.paused ? "Approved. It waits until the pause ends." : `Approved. It goes out ${near(at.slice(0, 10))}, ${clock(at.slice(11))}.` : "Saved");
  };
});
let sureTimer, outTimer;
function sure(on) { clearTimeout(sureTimer); $("delete").classList.toggle("sure", on); label("delete", on ? "Sure?" : "Delete"); if (on) sureTimer = setTimeout(sure, 5000, false); }
$("delete").onclick = () => {
  if (!$("delete").classList.contains("sure")) return sure(true);
  work("delete", async () => {
    const n = now;
    await save(`Delete post ${n}`, d => { d.posts = d.posts.filter(p => p.n !== n); });
    store.set("draft:" + n, null);
    follow();
    return () => { go(home()); note("Deleted"); };
  });
};
$("back").onclick = () => { location.hash = ""; };

/* Start, move, and stay fresh */
// A PC opens with the next post. A phone opens with the board.
const home = () => { const g = groups(); return wide.matches ? (g.next[0] ?? g.ask[0])?.n ?? null : null; };
function route() {
  if (!data) return;
  const n = +location.hash.slice(1);
  show(find(n) ? n : home());
  if (!wide.matches && now !== null) scrollTo(0, 0);
}
addEventListener("hashchange", () => { if (!busy) route(); });
async function fresh() {
  if (!data || busy) return;
  const was = now !== null && find(now) && state(find(now))[0];
  try { await load(); } catch { return; }
  if (busy) return;
  if (now !== null && changed()) return paint();
  const p = now !== null && find(now), y = scrollY, t = $("note").textContent;
  // When the open post goes out, the next one opens.
  if (now !== null && (!p || was !== "published" && isOut(p))) go(home()); else { show(now); if (t) note(t); }
  scrollTo(0, y);
}
let timers = [];
function follow() { timers.forEach(clearTimeout); timers = [40, 90, 185].map(s => setTimeout(fresh, s * 1000)); }
setInterval(() => { if (!document.hidden) fresh(); }, 300e3);
document.addEventListener("visibilitychange", () => { if (!document.hidden) fresh(); });
addEventListener("resize", () => { if (data && now !== null && !busy) fit(); });
wide.addEventListener("change", () => { if (data && !busy && now === null) route(); });
function lock(message = "") {
  key = null; data = null; now = null;
  store.set("key", null);
  document.body.classList.remove("reading");
  $("page").hidden = true;
  $("lock").hidden = false;
  $("lockNote").textContent = message;
  $("lockNote").hidden = !message;
}
async function open() {
  try { await load(); }
  catch (e) { if (key && !(e instanceof Refused && e.message.startsWith("This key"))) { $("lock").hidden = false; $("lockNote").textContent = e.message; $("lockNote").hidden = false; } else if (key) lock(e.message); return; }
  store.set("key", key);
  $("lock").hidden = true;
  $("page").hidden = false;
  go(home()); // also after a refresh
  document.fonts?.ready.then(() => { if (data && now !== null) fit(); });
}
$("lock").onsubmit = async e => {
  e.preventDefault();
  const k = $("key").value.trim() || key;
  if (!k) return;
  if (!/^github_pat_\w+$/.test(k)) return lock(/^gh[a-z]_/.test(k) ? "This type of key opens everything on your GitHub. Use the link in step 1 to make a safe one." : "This is not a GitHub key. It must start with github_pat_.");
  key = k;
  $("open").textContent = "Opening";
  await open();
  $("open").textContent = "Open";
  $("key").value = "";
};
$("forget").onclick = () => {
  const b = $("forget");
  clearTimeout(outTimer);
  if (!b.classList.contains("sure")) {
    b.classList.add("sure");
    label("forget", "Sure?");
    b.title = "You need your key to open the page again";
    outTimer = setTimeout(() => { b.classList.remove("sure"); label("forget", "Log out"); }, 5000);
    return;
  }
  b.classList.remove("sure");
  label("forget", "Log out");
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("draft:")) store.set(k, null); } catch {}
  lock();
};
$("make").href = "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({ name: "Post desk", description: "Opens my posts on the post desk page", expires_in: "366", contents: "write" });
if (top !== self) document.body.replaceChildren("Open this page in its own tab.");
else if (key) open(); else lock();
