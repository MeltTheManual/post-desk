"use strict";
// The posts are in a private GitHub repository. This page holds no posts and no keys.
const REPO = "MeltTheManual/linkedin-posts";
const API = `https://api.github.com/repos/${REPO}/`;
const LIMIT = 3000; // characters on LinkedIn
const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const PLACES = 10; // waiting posts on the free Buffer plan
let key = store.get("key"), data, sha, buffer = {}, filled = null, want = null, now = null, base = null, pick = {}, busy = false;

/* GitHub */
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
  try { filled = (await (await api("commits?path=buffer.json&per_page=1")).json())[0].commit.committer.date; } catch { filled = null; } // only information
}
// "change" edits a fresh copy, so a save from another device or from Claude is never lost.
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
const past = at => at <= karachi(Date.now() + 10 * 60e3); // GitHub and Buffer need a few minutes
const clock = t => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
const day = d => new Date(d + "T00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const near = d => d === karachi().slice(0, 10) ? "Today" : d === karachi(Date.now() + 864e5).slice(0, 10) ? "Tomorrow" : day(d);
const full = at => `${day(at.slice(0, 10))}, ${clock(at.slice(11))}`;

/* Posts */
const find = (n, d = data) => d.posts.find(p => p.n === n);
const inBuffer = p => buffer[p.n];
const status = p => { const b = inBuffer(p); return b?.status === "scheduled" && b.at <= karachi() ? "out" : b?.status; };
const isOut = p => ["published", "sending", "out"].includes(status(p));
const text = p => inBuffer(p)?.text ?? p.text;
const time = p => isOut(p) || status(p) === "scheduled" && p.ok && !waitsForSync(p) ? inBuffer(p).at : p.at;
const waitsForSync = p => (p.saved ?? 0) > Date.now() - 180e3; // just saved here; Buffer follows
const color = p => p?.type === "My story" ? "Story" : ["Growth", "AI"].includes(p?.type) ? p.type : "None";
function state(p) {
  const s = status(p);
  if (s === "published") return ["published", "Published"];
  if (isOut(p)) return ["published", "Should be out now"];
  if (!p.ok) return ["ask", "Needs your OK"];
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
const split = t => tidy(t).split(/^\s*-{3,}$/m).map(tidy).filter(Boolean);

/* The list */
function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }
function row(p) {
  const at = time(p), [group, label] = state(p), inB = status(p) === "scheduled" && group === "next";
  const b = el("button", { className: `row ${group === "published" ? "out" : inB ? "on" : ""}`, type: "button", title: label },
    el("b", { textContent: at ? clock(at.slice(11)) : "" }),
    el("i", { className: `dot ${group === "published" ? "out" : group === "ask" ? "ask" : inB ? "full" : ""}` }),
    el("span", { textContent: text(p).split("\n")[0] }));
  if (group === "ask") b.append(el("small", { textContent: label + (at ? `. ${full(at)}` : "") }));
  else b.append(el("span", { className: "sr", textContent: label }));
  b.style.setProperty("--c", `var(--${color(p)})`);
  b.setAttribute("aria-current", now === p.n);
  b.onclick = () => { location.hash = p.n; };
  return b;
}
function freeRow(at) {
  const b = el("button", { className: "row free", type: "button" }, el("b", { textContent: clock(at.slice(11)) }), el("i", { className: "dot free" }), el("span", { textContent: "Free. Add a post" }));
  b.onclick = () => { store.set("draft:new", null); want = at; location.hash === "#new" ? show("new") : location.hash = "new"; };
  return b;
}
const by = (a, b) => (time(a) ?? "9") < (time(b) ?? "9") ? -1 : 1;
const groups = () => { const g = { ask: [], next: [], published: [] }; for (const p of data.posts) g[state(p)[0]].push(p); for (const k in g) g[k].sort(by); return g; };
function paint() {
  const g = groups(), today = karachi().slice(0, 10), end = g.next.at(-1), open = $("list").querySelector("details")?.open;
  $("list").replaceChildren();
  if (g.ask.length) $("list").append(el("section", { className: "day" }, el("h2", { textContent: "These need you" }), ...g.ask.map(row)));
  for (let i = 0; end && i < 400; i++) {
    const d = karachi(Date.now() + i * 864e5).slice(0, 10);
    if (d > time(end).slice(0, 10)) break;
    const posts = [...g.published, ...g.next].filter(p => time(p).startsWith(d)).map(p => [time(p), row(p)]);
    const free = data.times.map(t => `${d}T${t}`).filter(at => !past(at) && !taken(at, 0)).map(at => [at, freeRow(at)]);
    const stops = [...posts, ...free].sort((a, b) => a[0] < b[0] ? -1 : 1).map(x => x[1]);
    if (stops.length) $("list").append(el("section", { className: "day" }, el("h2", { textContent: near(d) }, el("small", { textContent: i < 2 ? day(d) : "" })), ...stops));
  }
  const older = g.published.filter(p => !end || time(p).slice(0, 10) < today).reverse();
  if (older.length) $("list").append(el("details", { open: !!open }, el("summary", { textContent: `Published before (${older.length})` }), el("section", { className: "day" }, ...older.map(p => { const r = row(p); r.append(el("small", { textContent: full(time(p)) })); return r; }))));

  // The board
  const first = g.next[0], inB = g.next.filter(p => status(p) === "scheduled").length, wait = g.next.length - inB;
  $("nextTime").textContent = first ? `Next post: ${near(time(first).slice(0, 10)).replace(/^To/, "to")}, ${clock(time(first).slice(11))}` : "Nothing is scheduled";
  $("nextText").textContent = first ? text(first).split("\n")[0] : "Write a new post, and it goes out by itself.";
  $("full").textContent = inB >= PLACES ? `Buffer is full: ${inB} of ${PLACES}` : `Buffer has ${inB} of ${PLACES} posts`;
  $("places").replaceChildren(...Array.from({ length: PLACES }, (_, i) => el("i", { className: i < inB ? "on" : "" })));
  const at = filled && karachi(Date.parse(filled));
  $("filled").textContent = (wait ? `${wait} more wait here. ` : "No more posts wait. ") + (inB < PLACES && wait ? "GitHub fills the empty places soon." : at ? `Last change: ${near(at.slice(0, 10)).replace(/^To/, "to")}, ${clock(at.slice(11))}.` : "");
  const days = end ? Math.round((Date.parse(time(end).slice(0, 10)) - Date.parse(today)) / 864e5) : 0;
  $("days").textContent = !end ? "Write new posts now" : days <= 4 ? "Write new posts soon" : `You have posts for ${days} more days`;
  $("last").textContent = end ? `The last one goes out on ${full(time(end))}.` : "No post waits.";
  $("left").classList.toggle("soon", days <= 4);
}

/* The post */
const draftKey = () => "draft:" + now;
const note = (t, bad = false) => { $("note").textContent = t; $("note").classList.toggle("bad", bad); $("note").hidden = !t; };
const isNew = () => now === "new";
const mine = () => ({ text: $("text").value, at: pick.date && pick.time ? `${pick.date}T${pick.time}` : null });
const changed = () => now !== null && (mine().text !== base.text || !isNew() && mine().at !== base.at);
const about = p => {
  const s = p && status(p);
  if (!p) return "New post. It goes out by itself at this time.";
  if (s === "published") return "Published. This post is on LinkedIn.";
  if (isOut(p)) return "This post should be out now. The link comes in a few minutes.";
  if (!p.ok) return "Draft. It does not go out before you click Schedule.";
  if (!p.at) return "It has no time. Choose one, then click Schedule.";
  if (!waitsForSync(p)) {
    if (s === "failed") return "Buffer could not publish it. Choose a new time, then click Send again.";
    if (s === "removed") return "It was deleted in Buffer. Click Send again to put it back.";
    if (past(p.at) && s !== "scheduled") return "Its time is past. Choose a new time, then click Save.";
  }
  return s === "scheduled" ? "In Buffer. It goes out at this time, also when your devices are off." : "It waits here. GitHub puts it in Buffer when a place is free.";
};
function show(n) {
  now = n;
  document.body.classList.toggle("reading", n !== null);
  $("post").hidden = n === null;
  if (n === null) return paint();
  const p = isNew() ? null : find(n), s = p && status(p), locked = !!p && isOut(p);
  base = p ? { text: text(p), at: time(p), saved: p.text } : { text: "", at: want ?? freeTimes(1)[0] };
  want = null;
  let kept = null;
  try { kept = JSON.parse(store.get(draftKey())); } catch {}
  if (locked) kept = null;
  const at = kept ? kept.at : base.at;
  pick = { date: at?.slice(0, 10) ?? "", time: at?.slice(11) ?? "" };
  $("post").style.setProperty("--c", `var(--${color(p)})`);
  $("post").style.setProperty("--on", color(p) === "Story" ? "#1d2428" : "#fff");
  $("plate").textContent = p ? n : "+";
  $("status").textContent = about(p);
  $("text").value = kept ? kept.text : base.text;
  $("text").readOnly = locked;
  $("time").hidden = locked;
  $("info").textContent = kept ? "This text is not saved yet." : p && inBuffer(p)?.text ? "You changed this post in Buffer. This is the new text." : "";
  $("info").hidden = !$("info").textContent;
  const again = p?.ok && ["failed", "removed"].includes(s) && !waitsForSync(p);
  $("go").textContent = !p || !p.ok || !p.at ? "Schedule" : again ? "Send again" : "Save";
  $("draft").textContent = !p ? "Keep as draft" : p.ok ? "Change to draft" : "Save draft";
  $("go").hidden = $("draft").hidden = $("delete").hidden = locked;
  if (!p) $("delete").hidden = true;
  $("link").hidden = !(p && inBuffer(p)?.link);
  if (!$("link").hidden) $("link").href = safeLink(inBuffer(p).link);
  sure(false);
  note("");
  paint();
  refresh();
}
const safeLink = u => /^https:\/\/([\w-]+\.)*linkedin\.com\//.test(u) ? u : "https://www.linkedin.com/";
function refresh() {
  const parts = isNew() ? split($("text").value) : [$("text").value.trim()], many = parts.length > 1;
  const y = scrollY;
  $("text").style.height = "auto";
  $("text").style.height = $("text").scrollHeight + "px";
  scrollTo(scrollX, y);
  const long = Math.max(0, ...parts.map(t => t.length));
  $("chars").textContent = $("text").readOnly ? "This post is on LinkedIn. Change it there."
    : many ? `${parts.length} posts. The longest has ${long.toLocaleString("en")} of 3,000 characters.`
    : `${long.toLocaleString("en")} of 3,000 characters.${isNew() ? " To add many posts, put --- on a line between them." : ""}`;
  $("chars").classList.toggle("bad", long > LIMIT);
  $("time").hidden = many || $("text").readOnly;
  $("date").value = pick.date;
  $("date").min = karachi().slice(0, 10);
  $("slots").replaceChildren(...data.times.map(t => {
    const at = pick.date && `${pick.date}T${t}`, b = el("button", { type: "button", textContent: clock(t) });
    const no = at && past(at), other = at && !no && holder(at);
    b.disabled = pick.time !== t && !!(no || other && !canSwap(other));
    b.classList.toggle("used", !!other);
    b.setAttribute("aria-pressed", pick.time === t);
    if (no || other) b.title = no ? "This time is too soon or past" : `Another post has this time: ${text(other).split("\n")[0]}`;
    b.onclick = () => { pick.time = t; touched(); $("timeInfo").scrollIntoView({ block: "nearest" }); };
    return b;
  }));
  const at = mine().at, other = at && at !== base.at && holder(at);
  $("timeInfo").textContent = other && canSwap(other) ? `Another post has this time: “${text(other).split("\n")[0]}” If you save, the two posts swap their times.`
    : isNew() ? "Karachi time. A dashed time already has a post." : "Change the day or the time, then click Save. Buffer changes it too, in about a minute.";
  if (!$("text").readOnly) $("status").textContent = !isNew() && changed() ? "Not saved yet. Click Save to keep your change." : about(isNew() ? null : find(now));
  $("timeInfo").classList.toggle("swap", !!(other && canSwap(other)));
  $("when").textContent = $("text").readOnly ? full(base.at) : many ? (f => `They take the next free times, ${full(f[0])} to ${full(f.at(-1))}.`)(freeTimes(parts.length)) : at ? full(at) : "Choose a day and a time.";
  if (isNew() && !busy) $("go").textContent = many ? `Schedule ${parts.length} posts` : "Schedule";
}
function touched() {
  store.set(draftKey(), changed() ? JSON.stringify(mine()) : null);
  $("info").hidden = true;
  note("");
  refresh();
}
// Two scheduled posts can swap their times, because most days are full.
const holder = at => data.posts.find(p => p.n !== now && time(p) === at);
const canSwap = p => !isNew() && !!p && p.ok && !isOut(p) && !!base.at && !past(base.at) && !!find(now)?.ok;
function check(parts, at, ok) {
  if (!parts.length) throw new Refused("The post is empty. Write some text first.");
  if (parts.some(t => t.length > LIMIT)) throw new Refused("A post is longer than 3,000 characters. LinkedIn does not allow that.");
  if (parts.length > 1 || !ok) return;
  if (!at) throw new Refused("Choose a day and a time first.");
  if (past(at)) throw new Refused("Choose a time that is at least 10 minutes from now.");
  const other = holder(at);
  if (other && !canSwap(other)) throw new Refused("Another post has this time. Choose a different time.");
}
async function work(button, action) {
  if (busy) return;
  busy = true;
  const label = button.textContent;
  button.textContent = "Saving";
  document.querySelectorAll(".bar button, #new").forEach(b => b.disabled = true);
  $("text").readOnly = true;
  let done;
  try { done = await action(); } catch (e) { note(e instanceof Refused ? e.message : `Not saved: ${e.message}`, true); }
  busy = false;
  document.querySelectorAll(".bar button, #new").forEach(b => b.disabled = false);
  if (done) done(); else { button.textContent = label; $("text").readOnly = false; }
}
const put = (button, ok) => work(button, async () => {
  const n = now, old = base, { at } = mine(), swap = !isNew() && ok && at !== base.at && holder(at), parts = isNew() ? split($("text").value) : [tidy($("text").value)].filter(Boolean);
  check(parts, at, ok);
  let first;
  await save(isNew() ? `Add ${parts.length} post${parts.length > 1 ? "s" : ""}` : `Change post ${n}`, d => {
    if (isNew()) {
      const times = parts.length > 1 ? freeTimes(parts.length, d) : [at];
      if (ok && parts.length === 1 && taken(at, 0, d)) throw new Refused("Another post has this time now. Choose a different time.");
      first = d.next;
      parts.forEach((t, i) => d.posts.push({ n: d.next++, type: "", text: t, at: times[i], ok, saved: Date.now() }));
    } else {
      const p = find(n, d);
      if (!p) throw new Refused("This post was deleted on another device. Copy your text and make a new post.");
      if (p.text !== old.saved && p.text !== parts[0]) throw new Refused("This post changed on another device. Copy your text, open the page again, and then change it.");
      const there = d.posts.find(x => x.n !== n && x.at === at && x.ok);
      if (swap) {
        const q = find(swap.n, d);
        if (!q || there && there !== q) throw new Refused("The other post changed on another device. Open this post again.");
        Object.assign(q, { text: text(swap), at: old.at, saved: Date.now() });
      } else if (ok && at !== old.at && there) throw new Refused("Another post has this time now. Choose a different time.");
      Object.assign(p, { text: parts[0], at, ok, saved: Date.now() });
      if (["failed", "removed"].includes(buffer[n]?.status)) p.again = Date.now();
    }
  });
  store.set("draft:" + n, null);
  follow();
  return () => {
    const to = n === "new" ? first : n;
    if (location.hash === "#" + to) show(to); else { history.replaceState(null, "", "#" + to); show(to); }
    note(!ok ? "Saved as a draft. It does not go out." : parts.length > 1 ? `Saved. ${parts.length} posts are scheduled.` : `Saved. It goes out on ${full(at)}.${swap ? " The two posts swapped their times." : ""}`);
  };
});
let saidTimer;
function said(t) { clearTimeout(saidTimer); $("said").textContent = t; $("said").hidden = !t; if (t) saidTimer = setTimeout(said, 8000, ""); }
let sureTimer;
function sure(on) { clearTimeout(sureTimer); $("delete").classList.toggle("sure", on); $("delete").textContent = on ? "Delete now" : "Delete"; if (on) sureTimer = setTimeout(sure, 5000, false); }
$("delete").onclick = () => {
  if (!$("delete").classList.contains("sure")) return sure(true);
  work($("delete"), async () => {
    const n = now;
    await save(`Delete post ${n}`, d => { d.posts = d.posts.filter(p => p.n !== n); });
    store.set("draft:" + n, null);
    follow();
    return () => { history.replaceState(null, "", location.pathname); route(); said(`Post ${n} is deleted.`); };
  });
};
$("go").onclick = () => put($("go"), true);
$("draft").onclick = () => put($("draft"), false);
$("text").oninput = touched;
$("date").onchange = e => { pick.date = e.target.value; touched(); };
$("new").onclick = () => { location.hash === "#new" ? show("new") : location.hash = "new"; };
$("back").onclick = () => { location.hash = ""; };

/* Start, move, and stay fresh */
function route() {
  if (!data) return;
  const h = location.hash.slice(1), n = h === "new" ? h : find(+h) ? +h : innerWidth > 860 ? groups().next[0]?.n ?? "new" : null; // a wide screen is never half empty
  show(n);
  if (n !== null && innerWidth <= 860) scrollTo(0, 0);
}
addEventListener("hashchange", () => { if (!busy) route(); });
async function fresh() {
  if (!data || busy) return;
  try { await load(); } catch { return; }
  if (now === null || !changed()) { const y = scrollY, t = $("note").textContent; now !== null && !isNew() && !find(now) ? route() : show(now); if (t) note(t); scrollTo(0, y); } else paint();
}
let width = innerWidth;
addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; if (data && now !== null && !busy) refresh(); } });
let timers = [];
function follow() { timers.forEach(clearTimeout); timers = [40, 90, 185].map(s => setTimeout(fresh, s * 1000)); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) fresh(); });
function lock(message = "") {
  key = null; data = null; now = null;
  store.set("key", null);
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
  route();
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
$("forget").onclick = () => { for (const k of Object.keys(localStorage)) if (k.startsWith("draft:")) store.set(k, null); lock("The key is removed from this device."); };
$("make").href = "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({ name: "Post desk", description: "Opens my posts on the post desk page", expires_in: "366", contents: "write" });
if (top !== self) document.body.replaceChildren("Open this page in its own tab.");
else if (key) open(); else lock();
