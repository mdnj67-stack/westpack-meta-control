/**
 * Logo studio - a product photo from the store's image CDN, with CORS, so the studio page can read its pixels.
 *
 *   GET /api/logo-studio/photo?p=3/0/30280060102_1710522019_1_1.jpg&w=1400
 *
 * The studio lays the customer's logo on the store's own packshots and paints Westpack's demo print out of them in
 * the browser, and a browser may only read the pixels of an image served with CORS. westpack.b-cdn.net sends none, so
 * the photo comes through here. Only product photos (`/media/catalog/product/<a>/<b>/<file>.jpg`) at a handful of
 * widths: this is not an open proxy. Public on purpose (an image carries no session), cached by Vercel's edge for a
 * year per URL; a photo the store replaces gets a new file name.
 */
const CDN = "https://westpack.b-cdn.net/media/catalog/product/";
const WIDTHS = [400, 700, 1000, 1400, 2000];
const PATH = /^[0-9a-z_]\/[0-9a-z_]\/[0-9A-Za-z_.-]{3,120}\.(jpe?g|png|webp)$/;

module.exports = async function handler(req, res) {
  const url = new URL(req.url, "http://local");
  const p = url.searchParams.get("p") || "";
  const w = Number(url.searchParams.get("w")) || 1400;
  if (req.method !== "GET" || !PATH.test(p) || p.includes("..") || !WIDTHS.includes(w)) {
    res.statusCode = 400;
    res.setHeader("Cache-Control", "no-store");
    return res.end("bad request");
  }
  let upstream;
  try {
    upstream = await fetch(`${CDN}${p}?width=${w}&height=${w}`, { headers: { "User-Agent": "WestpackLogoStudio/1" } });
  } catch (error) {
    upstream = null;
  }
  if (!upstream || !upstream.ok) {
    res.statusCode = upstream ? upstream.status : 502;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.end("not found");
  }
  const type = upstream.headers.get("content-type") || "image/jpeg";
  if (!/^image\//.test(type)) {
    res.statusCode = 502;
    res.setHeader("Cache-Control", "no-store");
    return res.end("not an image");
  }
  const body = Buffer.from(await upstream.arrayBuffer());
  res.statusCode = 200;
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", body.length);
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=2592000, s-maxage=31536000, immutable");
  res.end(body);
};

module.exports.__internals = { PATH, WIDTHS };
