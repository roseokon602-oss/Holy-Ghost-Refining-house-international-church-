import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, "data");
const storePath = path.join(dataRoot, "content.json");
const uploadRoot = path.join(dataRoot, "uploads");
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";
const password = process.env.ADMIN_PASSWORD || "";
const passwordHash = createHash("sha256").update(password).digest();
const validTypes = new Set(["ministry", "event", "sermon", "blog", "testimony", "gallery", "flyer"]);
const sessions = new Map();
const loginFailures = new Map();
const maxUploadBytes = 8 * 1024 * 1024;
const sessionLifetime = 12 * 60 * 60 * 1000;
const publicFiles = new Set([
  "index.html", "styles.css", "script.js", "admin.html", "admin.css", "admin.js",
  "assets/word-and-worship-sample.svg",
]);

if (password.length < 16) {
  throw new Error("Set ADMIN_PASSWORD to a value of at least 16 characters before starting the server.");
}

await mkdir(path.dirname(storePath), { recursive: true });
await mkdir(uploadRoot, { recursive: true });

const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
};

function respond(res, status, data, headers = {}) {
  res.writeHead(status, { ...securityHeaders, "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(data));
}

function cookieMap(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").map((part) => {
    const [key, ...value] = part.trim().split("=");
    return [key, value.join("=")];
  }).filter(([key]) => key));
}

function getSession(req) {
  const token = cookieMap(req).hgrh_session;
  const session = token && sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + sessionLifetime;
  return token;
}

function validOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === req.headers.host && (parsed.protocol === "http:" || parsed.protocol === "https:");
  } catch {
    return false;
  }
}

async function readJson(req, limit = 12 * 1024 * 1024) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) {
      const error = new Error("Request body is too large.");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    throw error;
  }
}

async function readStore() {
  try {
    return JSON.parse(await readFile(storePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    let initial = { items: [] };
    const seedPath = path.join(root, "seed", "content.json");
    try {
      initial = JSON.parse(await readFile(seedPath, "utf8"));
    } catch (seedError) {
      if (seedError.code !== "ENOENT") throw seedError;
    }
    await writeFile(storePath, JSON.stringify(initial, null, 2), { mode: 0o600 });
    return initial;
  }
}

let writeQueue = Promise.resolve();
function saveStore(store) {
  writeQueue = writeQueue.then(async () => {
    const tempPath = `${storePath}.${randomUUID()}.tmp`;
    await writeFile(tempPath, JSON.stringify(store, null, 2), { mode: 0o600 });
    await rename(tempPath, storePath);
  });
  return writeQueue;
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

async function saveUpload(dataUri) {
  if (typeof dataUri !== "string") throw new Error("Choose a flyer or image file.");
  const match = dataUri.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) throw new Error("Uploads must be a JPEG, PNG, WebP, or PDF.");
  const mime = match[1];
  const encoded = match[2].replace(/\s/g, "");
  const buffer = Buffer.from(encoded, "base64");
  if (buffer.length === 0 || buffer.length > maxUploadBytes || buffer.toString("base64") !== encoded) {
    throw new Error("The file is empty, invalid, or larger than 8 MB.");
  }
  const extension = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf" }[mime];
  const filename = `${randomUUID()}${extension}`;
  await writeFile(path.join(uploadRoot, filename), buffer, { mode: 0o640 });
  return { filename, mime, size: buffer.length };
}

async function removeUpload(filename) {
  if (typeof filename === "string" && path.basename(filename) === filename) {
    await rm(path.join(uploadRoot, filename), { force: true });
  }
}

function safeFilename(value) {
  const cleaned = cleanText(value, 120).replace(/[\r\n"]/g, "").replace(/[^\w .()-]/g, "_");
  return cleaned || "download";
}

async function serveFile(req, res, pathname) {
  let requested;
  try {
    requested = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, securityHeaders).end();
    return;
  }
  const isUpload = requested.startsWith("/uploads/");
  const base = isUpload ? uploadRoot : root;
  const relative = isUpload ? requested.slice("/uploads/".length) : requested === "/" ? "index.html" : requested.slice(1);
  const filePath = path.resolve(base, relative);
  if (!filePath.startsWith(`${base}${path.sep}`) || relative.includes("\0")) {
    res.writeHead(403, securityHeaders).end();
    return;
  }
  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) throw new Error("Not a file");
    const extension = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
      ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
      ".pdf": "application/pdf",
    };
    res.writeHead(200, {
      ...securityHeaders,
      "Content-Type": mimeTypes[extension] || "application/octet-stream",
      "Content-Length": fileStat.size,
      ...(isUpload ? { "Cache-Control": "private, max-age=3600" } : {}),
    });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, securityHeaders).end("Not found");
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;
    const method = req.method || "GET";

    if (method === "GET" && pathname === "/health") {
      respond(res, 200, { status: "ok" });
      return;
    }

    if (method === "GET" && pathname === "/api/public") {
      const store = await readStore();
      respond(res, 200, {
        items: store.items.filter((item) => item.status === "published").map((item) => ({
          ...item,
          file: item.file ? {
            mime: item.file.mime,
            previewUrl: item.file.mime.startsWith("image/") ? `/uploads/${encodeURIComponent(item.file.filename)}` : null,
            downloadUrl: `/download/${item.id}`,
          } : null,
        })),
      });
      return;
    }

    if (pathname.startsWith("/api/admin/") || pathname === "/api/admin/items") {
      if (pathname === "/api/admin/login" && method === "POST") {
        const address = req.socket.remoteAddress || "unknown";
        const failures = loginFailures.get(address) || { count: 0, reset: Date.now() + 10 * 60 * 1000 };
        if (failures.reset < Date.now()) {
          failures.count = 0;
          failures.reset = Date.now() + 10 * 60 * 1000;
        }
        if (failures.count >= 5) {
          respond(res, 429, { error: "Too many sign-in attempts. Try again in ten minutes." });
          return;
        }
        const body = await readJson(req, 2048);
        const candidate = createHash("sha256").update(typeof body.password === "string" ? body.password : "").digest();
        if (!timingSafeEqual(candidate, passwordHash)) {
          failures.count += 1;
          loginFailures.set(address, failures);
          respond(res, 401, { error: "Sign-in failed." });
          return;
        }
        loginFailures.delete(address);
        const token = randomBytes(32).toString("base64url");
        sessions.set(token, { expiresAt: Date.now() + sessionLifetime });
        const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
        respond(res, 200, { ok: true }, {
          "Set-Cookie": `hgrh_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime / 1000}${secure}`,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/admin/session") {
        const sessionToken = getSession(req);
        respond(res, 200, { authenticated: Boolean(sessionToken) });
        return;
      }

      const sessionToken = getSession(req);
      if (!sessionToken) {
        respond(res, 401, { error: "Sign in to continue." });
        return;
      }

      if (method === "POST" && pathname === "/api/admin/logout") {
        if (!validOrigin(req)) {
          respond(res, 403, { error: "Request origin was not accepted." });
          return;
        }
        sessions.delete(sessionToken);
        respond(res, 200, { ok: true }, { "Set-Cookie": "hgrh_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" });
        return;
      }
      if (method === "GET" && pathname === "/api/admin/items") {
        const store = await readStore();
        respond(res, 200, { items: store.items });
        return;
      }
      if (method === "POST" && pathname === "/api/admin/items") {
        if (!validOrigin(req)) {
          respond(res, 403, { error: "Request origin was not accepted." });
          return;
        }
        const body = await readJson(req);
        if (!validTypes.has(body.type) || !["draft", "published"].includes(body.status)) {
          respond(res, 400, { error: "Choose a valid content type and status." });
          return;
        }
        const title = cleanText(body.title, 160);
        if (!title) {
          respond(res, 400, { error: "A title is required." });
          return;
        }
        const store = await readStore();
        const existing = body.id ? store.items.find((item) => item.id === body.id) : null;
        let file = existing?.file || null;
        let previousFile = null;
        const uploadMime = typeof body.fileData === "string" ? body.fileData.match(/^data:([^;,]+);base64,/)?.[1] : null;
        if (body.type === "gallery" && ((uploadMime && !uploadMime.startsWith("image/")) || (file && !file.mime.startsWith("image/")))) {
          respond(res, 400, { error: "Gallery entries require an image upload." });
          return;
        }
        if (body.status === "published" && ["flyer", "gallery"].includes(body.type) && !file && !body.fileData) {
          respond(res, 400, { error: "Upload a file before publishing a flyer or gallery item." });
          return;
        }
        if (body.fileData) {
          previousFile = file;
          file = await saveUpload(body.fileData);
        }
        const item = {
          id: existing?.id || randomUUID(),
          type: body.type,
          title,
          description: cleanText(body.description, 1200),
          body: cleanText(body.body, 8000),
          date: cleanText(body.date, 80),
          time: cleanText(body.time, 80),
          venue: cleanText(body.venue, 240),
          theme: cleanText(body.theme, 240),
          category: cleanText(body.category, 100),
          author: cleanText(body.author, 120),
          status: body.status,
          file,
          sample: existing?.sample || false,
          updatedAt: new Date().toISOString(),
          createdAt: existing?.createdAt || new Date().toISOString(),
        };
        if (existing) store.items = store.items.map((row) => row.id === item.id ? item : row);
        else store.items.unshift(item);
        await saveStore(store);
        if (previousFile) await removeUpload(previousFile.filename);
        respond(res, 200, { item });
        return;
      }
      const deleteMatch = pathname.match(/^\/api\/admin\/items\/([a-f0-9-]+)$/i);
      if (method === "DELETE" && deleteMatch) {
        if (!validOrigin(req)) {
          respond(res, 403, { error: "Request origin was not accepted." });
          return;
        }
        const store = await readStore();
        const removed = store.items.find((item) => item.id === deleteMatch[1]);
        if (!removed) {
          respond(res, 404, { error: "Content item not found." });
          return;
        }
        store.items = store.items.filter((item) => item.id !== removed.id);
        await saveStore(store);
        if (removed.file) await removeUpload(removed.file.filename);
        respond(res, 200, { ok: true });
        return;
      }
      respond(res, 404, { error: "Admin endpoint not found." });
      return;
    }

    if (method === "POST" && pathname === "/api/testimonies") {
      if (!validOrigin(req)) {
        respond(res, 403, { error: "Request origin was not accepted." });
        return;
      }
      const body = await readJson(req, 32 * 1024);
      const name = cleanText(body.name, 120);
      const story = cleanText(body.body, 4000);
      if (!name || story.length < 20) {
        respond(res, 400, { error: "Add your name and a testimony of at least 20 characters." });
        return;
      }
      const store = await readStore();
      const item = {
        id: randomUUID(), type: "testimony", title: name,
        description: story, body: story, category: cleanText(body.category, 100) || "Personal story",
        status: "draft", file: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      store.items.unshift(item);
      await saveStore(store);
      respond(res, 201, { message: "Thank you. Your testimony was submitted for administrator review." });
      return;
    }

    const downloadMatch = pathname.match(/^\/download\/([a-f0-9-]+)$/i);
    if (method === "GET" && downloadMatch) {
      const store = await readStore();
      const item = store.items.find((row) => row.id === downloadMatch[1] && row.status === "published" && row.file);
      if (!item) {
        res.writeHead(404, securityHeaders).end("Published download not found");
        return;
      }
      const filePath = path.join(uploadRoot, item.file.filename);
      try {
        const fileStat = await stat(filePath);
        res.writeHead(200, {
          ...securityHeaders,
          "Content-Type": item.file.mime,
          "Content-Length": fileStat.size,
          "Content-Disposition": `attachment; filename="${safeFilename(item.title)}${path.extname(item.file.filename)}"`,
          "Cache-Control": "public, max-age=3600",
        });
        createReadStream(filePath).pipe(res);
      } catch {
        res.writeHead(404, securityHeaders).end("File not found");
      }
      return;
    }

    if (method === "GET" && pathname === "/admin") {
      await serveFile(req, res, "/admin.html");
      return;
    }
    if (method === "GET" && (pathname === "/api" || pathname.startsWith("/api/"))) {
      respond(res, 404, { error: "Endpoint not found." });
      return;
    }
    const publicPath = pathname === "/" ? "index.html" : pathname.slice(1);
    if (method === "GET" && pathname.startsWith("/uploads/")) {
      let filename;
      try {
        filename = decodeURIComponent(pathname.slice("/uploads/".length));
      } catch {
        res.writeHead(400, securityHeaders).end();
        return;
      }
      const store = await readStore();
      const isPublished = store.items.some((item) => item.status === "published" && item.file?.filename === filename);
      if (!isPublished) {
        res.writeHead(404, securityHeaders).end("Not found");
        return;
      }
      await serveFile(req, res, pathname);
      return;
    }
    if (method === "GET" && publicFiles.has(publicPath)) {
      await serveFile(req, res, pathname);
      return;
    }
    res.writeHead(404, securityHeaders).end("Not found");
  } catch (error) {
    if (error.status) {
      respond(res, error.status, { error: error.message });
      return;
    }
    console.error(error);
    respond(res, 500, { error: "The server could not complete the request." });
  }
});

server.listen(port, host, () => {
  console.log(`Holy Ghost Refining House site running on http://localhost:${port}`);
});
