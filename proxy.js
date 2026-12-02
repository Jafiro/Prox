// Cloudflare Pages Function, served at /proxy
// Usage: /proxy?url=<encoded target URL>

const STRIP_RESPONSE = [
  "content-security-policy", "content-security-policy-report-only",
  "x-frame-options", "cross-origin-opener-policy", "cross-origin-embedder-policy",
  "cross-origin-resource-policy", "set-cookie", "content-encoding", "content-length",
];

// Block requests to private/internal addresses so the proxy can't be used to probe networks
function isBlockedHost(host) {
  return (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host) ||
    host === "[::1]"
  );
}

export async function onRequest({ request }) {
  const self = new URL(request.url);
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "*",
  };
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const target = self.searchParams.get("url");
  if (!target) return new Response("Missing ?url= parameter", { status: 400, headers: cors });

  let targetUrl;
  try { targetUrl = new URL(target); } catch { return new Response("Invalid URL", { status: 400, headers: cors }); }
  if (!/^https?:$/.test(targetUrl.protocol)) return new Response("Only http(s) allowed", { status: 400, headers: cors });
  if (isBlockedHost(targetUrl.hostname)) return new Response("Blocked host", { status: 403, headers: cors });

  const proxyBase = `${self.origin}/proxy?url=`;
  const wrap = (u, base) => {
    try {
      if (/^(data:|blob:|javascript:|mailto:|tel:|#)/i.test(u.trim())) return u;
      return proxyBase + encodeURIComponent(new URL(u, base).href);
    } catch { return u; }
  };

  const headers = new Headers();
  for (const h of ["accept", "accept-language", "content-type", "range"]) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("user-agent", request.headers.get("user-agent") || "Mozilla/5.0");

  let upstream;
  try {
    upstream = await fetch(targetUrl.href, {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
      redirect: "manual",
    });
  } catch (err) {
    return new Response("Upstream fetch failed: " + err.message, { status: 502, headers: cors });
  }

  // Redirects: send the browser back through the proxy
  if (upstream.status >= 300 && upstream.status < 400 && upstream.headers.get("location")) {
    return new Response(null, {
      status: 302,
      headers: { ...cors, Location: wrap(upstream.headers.get("location"), targetUrl.href) },
    });
  }

  const out = new Headers(upstream.headers);
  STRIP_RESPONSE.forEach(h => out.delete(h));
  Object.entries(cors).forEach(([k, v]) => out.set(k, v));

  const type = (upstream.headers.get("content-type") || "").toLowerCase();

  // CSS: rewrite url(...)
  if (type.includes("text/css")) {
    const css = (await upstream.text()).replace(
      /url\(\s*(['"]?)([^)'"]+)\1\s*\)/g,
      (_, q, u) => `url(${q}${wrap(u, targetUrl.href)}${q})`
    );
    return new Response(css, { status: upstream.status, headers: out });
  }

  // HTML: rewrite links and inject a helper script
  if (type.includes("text/html")) {
    const attr = (name) => ({
      element(el) {
        const v = el.getAttribute(name);
        if (v) el.setAttribute(name, wrap(v, targetUrl.href));
        el.removeAttribute("integrity");
        el.removeAttribute("nonce");
      },
    });
    return new HTMLRewriter()
      .on("a[href]", attr("href"))
      .on("link[href]", attr("href"))
      .on("area[href]", attr("href"))
      .on("script[src]", attr("src"))
      .on("img[src]", attr("src"))
      .on("source[src]", attr("src"))
      .on("video[src]", attr("src"))
      .on("audio[src]", attr("src"))
      .on("iframe[src]", attr("src"))
      .on("form[action]", attr("action"))
      .on("img[srcset]", { element(el) { el.removeAttribute("srcset"); } })
      .on("source[srcset]", { element(el) { el.removeAttribute("srcset"); } })
      .on("meta[http-equiv]", { element(el) {
        if (/refresh|content-security-policy/i.test(el.getAttribute("http-equiv") || "")) el.remove();
      } })
      .on("head", { element(el) {
        el.prepend(`<script>${clientScript(proxyBase, targetUrl.href)}</script>`, { html: true });
      } })
      .transform(new Response(upstream.body, { status: upstream.status, headers: out }));
  }

  // Everything else streams straight through
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

// Runs inside proxied pages: routes fetch/XHR through the proxy and reports the real URL to the parent.
function clientScript(proxyBase, realUrl) {
  return `(function(){
    var P=${JSON.stringify(proxyBase)}, B=${JSON.stringify(realUrl)};
    function w(u){try{
      if(typeof u!=='string')u=String(u);
      if(u.indexOf(P)===0||/^(data:|blob:|javascript:)/i.test(u))return u;
      return P+encodeURIComponent(new URL(u,B).href);}catch(e){return u;}}
    var f=window.fetch;
    window.fetch=function(i,o){
      if(i instanceof Request){return f.call(this,new Request(w(i.url),i),o);}
      return f.call(this,w(i),o);};
    var x=XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open=function(m,u){
      var a=[].slice.call(arguments);a[1]=w(u);return x.apply(this,a);};
    var wo=window.open;
    window.open=function(u){var a=[].slice.call(arguments);if(u)a[0]=w(u);return wo.apply(this,a);};
    try{parent.postMessage({type:'proxy-nav',url:B},'*');}catch(e){}
  })();`;
}