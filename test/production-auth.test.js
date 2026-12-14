const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");

const root = path.resolve(__dirname, "..");
const password = "strong test password 2026";
const secret = "test-session-secret-0123456789-abcdefghijk";
let port;
let dataDir;
let server;
let startupError = "";
let origin;
let cookie;

async function unusedPort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const address = listener.address();
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForServer() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Server exited during startup: ${startupError}`);
    try {
      const response = await fetch(`${origin}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`Server did not start: ${startupError}`);
}

async function api(pathname, options = {}) {
  return fetch(`${origin}${pathname}`, {
    ...options,
    headers: {
      Origin: origin.replace("http:", "https:"),
      "X-Forwarded-Proto": "https",
      ...(options.headers || {})
    }
  });
}

before(async () => {
  port = await unusedPort();
  origin = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "clareza-prod-auth-"));
  server = spawn(process.execPath, [path.join(root, "server.js")], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      APP_PASSWORD: password,
      SESSION_SECRET: secret,
      DATA_DIR: dataDir
    },
    stdio: ["ignore", "ignore", "pipe"]
  });
  server.stderr.on("data", chunk => { startupError += chunk.toString(); });
  await waitForServer();
});

after(async () => {
  if (server && server.exitCode === null) {
    server.kill();
    await new Promise(resolve => server.once("exit", resolve));
  }
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

test("production API requires a same-origin login and starts with no records", async () => {
  const dateHelpers = await fetch(`${origin}/date-utils.js`);
  assert.equal(dateHelpers.status, 200);
  assert.match(await dateHelpers.text(), /addMonthsClamped/);

  const unauthenticated = await api("/api/state");
  assert.equal(unauthenticated.status, 401);

  const badOrigin = await fetch(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
  assert.equal(badOrigin.status, 403);

  const failedLogin = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "incorrect password" })
  });
  assert.equal(failedLogin.status, 401);

  const login = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Strict/);
  cookie = setCookie.match(/clareza_session=([^;]+)/)[1];

  const session = await api("/api/auth/session", { headers: { Cookie: `clareza_session=${cookie}` } });
  assert.deepEqual(await session.json(), { authenticated: true, authRequired: true });

  const stateResponse = await api("/api/state", { headers: { Cookie: `clareza_session=${cookie}` } });
  const state = await stateResponse.json();
  assert.equal(stateResponse.status, 200);
  assert.deepEqual(state.patients, []);
  assert.deepEqual(state.appointments, []);

  const indexResponse = await fetch(`${origin}/`);
  const index = await indexResponse.text();
  const correctionOptions = index.match(/name="correction">([\s\S]*?)<\/select>/)?.[1] || "";
  assert.match(correctionOptions, /<option>Monofocal<\/option>/);
  assert.match(correctionOptions, /<option>Bifocal<\/option>/);
  assert.doesNotMatch(correctionOptions, /Óculos de grau/);

  for (const correction of ["Monofocal", "Bifocal", "Óculos de grau"]) {
    const createdResponse = await api("/api/patients", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ name: `Paciente ${correction}`, phone: "(11) 99999-0001", correction })
    });
    assert.equal(createdResponse.status, 201);
    assert.equal((await createdResponse.json()).correction, correction);
  }
});

test("logout invalidates access to protected API routes", async () => {
  const logout = await api("/api/auth/logout", {
    method: "POST",
    headers: { Cookie: `clareza_session=${cookie}` }
  });
  assert.equal(logout.status, 200);

  const state = await api("/api/state", { headers: { Cookie: `clareza_session=${cookie}` } });
  assert.equal(state.status, 401);
});

test("local development mode remains available without authentication", async () => {
  const localPort = await unusedPort();
  const localOrigin = `http://127.0.0.1:${localPort}`;
  const localDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "clareza-local-test-"));
  let localServerError = "";
  const localServer = spawn(process.execPath, [path.join(root, "server.js")], {
    cwd: root,
    env: { ...process.env, NODE_ENV: "development", PORT: String(localPort), DATA_DIR: localDataDir },
    stdio: ["ignore", "ignore", "pipe"]
  });
  localServer.stderr.on("data", chunk => { localServerError += chunk.toString(); });
  try {
    const deadline = Date.now() + 8000;
    let ready = false;
    while (Date.now() < deadline) {
      if (localServer.exitCode !== null) throw new Error(`Local server exited: ${localServerError}`);
      try {
        const response = await fetch(`${localOrigin}/api/health`);
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(ready, true, `Local server did not start: ${localServerError}`);
    const session = await fetch(`${localOrigin}/api/auth/session`);
    assert.deepEqual(await session.json(), { authenticated: true, authRequired: false });
    const stateResponse = await fetch(`${localOrigin}/api/state`);
    const state = await stateResponse.json();
    assert.equal(stateResponse.status, 200);
    assert.equal(state.patients.length, 8);
  } finally {
    if (localServer.exitCode === null) {
      localServer.kill();
      await new Promise(resolve => localServer.once("exit", resolve));
    }
    fs.rmSync(localDataDir, { recursive: true, force: true });
  }
});
