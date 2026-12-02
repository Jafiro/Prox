# Browse: a web proxy on Cloudflare Pages

A single repo that holds both the website and the proxy.

```
index.html          the browser UI
functions/proxy.js  the proxy (served at /proxy)
```

## Setup

1. **Create a GitHub repo** and upload `index.html` and the `functions/` folder to the root of the repo.
2. **Create a Cloudflare account** (free) at https://dash.cloudflare.com/sign-up.
3. Go to **Workers & Pages → Create → Pages → Connect to Git**, and authorize GitHub.
4. Select your repo. Build settings:
   - Framework preset: **None**
   - Build command: *(leave empty)*
   - Build output directory: `/`
5. Click **Save and Deploy**. After about a minute you get a URL like `https://your-project.pages.dev`.
6. Open that URL, type a website or a search, and press Go.

Every `git push` redeploys automatically.

## Troubleshooting

- **"Missing ?url= parameter" or 404 on /proxy**: `functions/` must be at the repo root, not inside another folder.
- **Blank page**: some sites block proxies or rely on features that can't be proxied. Try a simpler site first.
- **Logins don't work**: cookies and storage are not passed through, so most login flows fail.

## Limits

Cloudflare's free plan allows about 100,000 function requests per day. Each page load uses one request per resource (HTML, CSS, JS, images), so heavy browsing can use this up. Use at your own risk and follow the rules of the sites you visit.