/* global __GITHUB_USERNAME__ */

const GITHUB_USER = typeof __GITHUB_USERNAME__ !== "undefined" ? __GITHUB_USERNAME__ : "";

const API = "https://api.github.com";

function parseHash() {
  const h = window.location.hash.replace(/^#/, "");
  if (!h || h === "/") return { view: "index", repo: null };
  const m = /^\/app\/([^/]+)\/?$/.exec(h);
  if (m) return { view: "app", repo: decodeURIComponent(m[1]) };
  return { view: "index", repo: null };
}

function setHashForApp(repoName) {
  window.location.hash = `/app/${encodeURIComponent(repoName)}`;
}

function setHashIndex() {
  window.location.hash = "/";
}

async function fetchJson(url) {
  const r = await fetch(url, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
}

async function searchRepos(query) {
  const items = [];
  let page = 1;
  for (;;) {
    const url = `${API}/search/repositories?q=${encodeURIComponent(query)}&sort=updated&per_page=100&page=${page}`;
    const data = await fetchJson(url);
    const batch = data.items ?? [];
    items.push(...batch);
    if (batch.length < 100) break;
    page += 1;
    if (page > 10) break;
  }
  return items;
}

/** Works for both personal accounts and organizations (merges user: and org: matches). */
async function fetchReposWithTopic(login) {
  const u = login.trim();
  const [asUser, asOrg] = await Promise.all([
    searchRepos(`topic:simple-app user:${u}`),
    searchRepos(`topic:simple-app org:${u}`),
  ]);
  const byId = new Map();
  for (const r of [...asUser, ...asOrg]) byId.set(r.id, r);
  return [...byId.values()];
}

function decodeContentBase64(b64) {
  const bin = atob(b64.replace(/\n/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function tryCname(owner, repo) {
  const refs = ["gh-pages", "main", "master"];
  for (const ref of refs) {
    const url = `${API}/repos/${owner}/${repo}/contents/CNAME?ref=${ref}`;
    try {
      const r = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
      if (!r.ok) continue;
      const file = await r.json();
      if (file.type !== "file" || !file.content) continue;
      const raw = decodeContentBase64(file.content).trim();
      const line = raw.split(/\r?\n/)[0]?.trim();
      if (line) return line;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function normalizePagesBase(username, repoName, cnameDomain) {
  if (cnameDomain) {
    const host = cnameDomain.replace(/^https?:\/\//i, "").split("/")[0];
    return `https://${host}/`;
  }
  if (repoName.toLowerCase() === `${username.toLowerCase()}.github.io`) {
    return `https://${username.toLowerCase()}.github.io/`;
  }
  return `https://${username.toLowerCase()}.github.io/${repoName}/`;
}

let cacheRepos = null;

async function loadApps() {
  if (!GITHUB_USER.trim()) {
    throw new Error(
      "Set GITHUB_USERNAME when building (e.g. GITHUB_USERNAME=you npm run build).",
    );
  }
  if (cacheRepos) return cacheRepos;
  const items = await fetchReposWithTopic(GITHUB_USER.trim());
  const enriched = await Promise.all(
    items.map(async (repo) => {
      const cname = await tryCname(repo.owner.login, repo.name);
      const pagesUrl = normalizePagesBase(repo.owner.login, repo.name, cname);
      return {
        name: repo.name,
        description: repo.description || "",
        htmlUrl: repo.html_url,
        pagesUrl,
        cname: cname || null,
      };
    }),
  );
  enriched.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  cacheRepos = enriched;
  return enriched;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === "className") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  });
  children.forEach((c) => {
    if (typeof c === "string") node.appendChild(document.createTextNode(c));
    else if (c) node.appendChild(c);
  });
  return node;
}

function renderIndex(root, apps, err) {
  root.innerHTML = "";
  const wrap = el("div", { className: "hub" });
  wrap.appendChild(el("h1", {}, ["Simple apps"]));
  wrap.appendChild(
    el("p", { className: "sub" }, [
      GITHUB_USER ? `Repositories from @${GITHUB_USER} tagged simple-app.` : "Configure GITHUB_USERNAME.",
    ]),
  );

  if (err) {
    wrap.appendChild(el("div", { className: "error" }, [String(err.message || err)]));
  } else if (!apps.length) {
    wrap.appendChild(
      el("p", { className: "sub" }, ["No public repositories found with topic simple-app."]),
    );
  } else {
    const grid = el("div", { className: "app-grid" });
    for (const a of apps) {
      const card = el(
        "a",
        {
          className: "app-card",
          href: `#/app/${encodeURIComponent(a.name)}`,
        },
        [
          el("h2", {}, [a.name]),
          el("p", {}, [a.description || "Open in full screen"]),
        ],
      );
      card.addEventListener("click", (e) => {
        e.preventDefault();
        setHashForApp(a.name);
      });
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
  }

  wrap.appendChild(
    el("p", { className: "hint" }, [
      "Embedded apps may refuse to load in an iframe (X-Frame-Options). In that case use “Open in new tab”.",
    ]),
  );
  root.appendChild(wrap);
}

function renderLoading(root, message = "Loading…") {
  root.innerHTML = "";
  root.appendChild(el("div", { className: "loading" }, [message]));
}

function renderAppShell(root, app) {
  root.innerHTML = "";
  const shell = el("div", { className: "shell" });
  const nav = el("nav", { className: "shell-nav" });
  const back = el(
    "a",
    {
      className: "back",
      href: "#/",
    },
    [document.createTextNode("← "), el("span", {}, ["Index"])],
  );
  back.addEventListener("click", (e) => {
    e.preventDefault();
    setHashIndex();
  });
  nav.appendChild(back);
  nav.appendChild(el("span", { className: "title", title: app.pagesUrl }, [app.name]));
  const open = el(
    "a",
    {
      className: "open",
      href: app.pagesUrl,
      target: "_blank",
      rel: "noopener noreferrer",
    },
    ["Open in new tab"],
  );
  nav.appendChild(open);
  shell.appendChild(nav);

  const frameWrap = el("div", { className: "frame-wrap" });
  const iframe = el("iframe", {
    title: app.name,
    src: app.pagesUrl,
    referrerpolicy: "no-referrer-when-downgrade",
    loading: "lazy",
  });
  frameWrap.appendChild(iframe);
  shell.appendChild(frameWrap);
  root.appendChild(shell);
}

function renderNotFound(root, repoName) {
  root.innerHTML = "";
  const wrap = el("div", { className: "hub" });
  wrap.appendChild(el("h1", {}, ["App not found"]));
  wrap.appendChild(
    el("p", { className: "sub" }, [`No repository “${repoName}” in the simple-app list.`]),
  );
  const a = el("a", { href: "#/" }, ["← Back to index"]);
  a.addEventListener("click", (e) => {
    e.preventDefault();
    setHashIndex();
  });
  wrap.appendChild(el("p", {}, [a]));
  root.appendChild(wrap);
}

async function route() {
  const appEl = document.getElementById("app");
  const { view, repo } = parseHash();

  if (view === "index") {
    renderLoading(appEl);
    try {
      const apps = await loadApps();
      renderIndex(appEl, apps, null);
    } catch (e) {
      renderIndex(appEl, [], e);
    }
    return;
  }

  renderLoading(appEl);
  try {
    const apps = await loadApps();
    const found = apps.find((a) => a.name === repo);
    if (!found) {
      renderNotFound(appEl, repo);
      return;
    }
    renderAppShell(appEl, found);
  } catch (e) {
    renderIndex(appEl, [], e);
  }
}

window.addEventListener("hashchange", route);
route();
