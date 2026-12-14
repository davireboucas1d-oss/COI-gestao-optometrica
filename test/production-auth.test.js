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
let secondCookie;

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
  fs.writeFileSync(path.join(dataDir, "clinic.json"), JSON.stringify({
    patients: [{ id: "legacy-patient", name: "Paciente existente", phone: "(11) 99999-0002", lastExamDate: "", correction: "Monofocal", returnMonths: 12, whatsappConsent: false }],
    appointments: [],
    templates: [
      { id: "appointment-reminder", type: "reminder", name: "Lembrete de consulta", body: "Olá, {nome}! Passando para lembrar da sua consulta no dia {data_consulta}, às {horario_consulta}. Se puder, traga seus óculos atuais. Para lentes de contato, siga a orientação da clínica antes do exame." },
      { id: "annual-return", type: "return", name: "Convite para retorno", body: "Olá, {nome}! Já está na hora de cuidar da sua visão novamente. Seu último exame foi em {data_ultimo_exame}. Vamos agendar sua revisão? Será um prazer receber você!" }
    ],
    settings: {
      clinicName: "Clareza",
      professionalName: "Renato",
      professionalRole: "Optometrista",
      contactEmail: "",
      whatsappNumbers: [{ id: "whatsapp-main", label: "Principal", number: "+55 77 988031344", phoneNumberId: "" }],
      selectedWhatsappNumberId: "whatsapp-main"
    }
  }));
  server = spawn(process.execPath, [path.join(root, "server.js")], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      APP_USERNAME: "admin",
      APP_PASSWORD: password,
      SECOND_USER_USERNAME: "atendente",
      SECOND_USER_PASSWORD: "another strong test password 2026",
      SESSION_SECRET: secret,
      DATA_DIR: dataDir,
      WHATSAPP_ACCESS_TOKEN: "",
      WHATSAPP_PHONE_NUMBER_ID: "",
      WHATSAPP_REMINDER_TEMPLATE: "",
      WHATSAPP_RETURN_TEMPLATE: ""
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

test("production API requires login and migrates existing records to the primary account", async () => {
  const dateHelpers = await fetch(`${origin}/date-utils.js`);
  assert.equal(dateHelpers.status, 200);
  assert.match(await dateHelpers.text(), /addMonthsClamped/);
  const messageStyles = await fetch(`${origin}/messages.css`);
  assert.equal(messageStyles.status, 200);
  const uiStyles = await fetch(`${origin}/ui-enhancements.css`);
  assert.equal(uiStyles.status, 200);
  const logo = await fetch(`${origin}/coi-logo.jpeg`);
  assert.equal(logo.status, 200);
  assert.match(logo.headers.get("content-type"), /image\/jpeg/);

  const unauthenticated = await api("/api/state");
  assert.equal(unauthenticated.status, 401);
  const anonymousSession = await api("/api/auth/session");
  assert.deepEqual(await anonymousSession.json(), { authenticated: false, authRequired: true });

  const badOrigin = await fetch(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password })
  });
  assert.equal(badOrigin.status, 403);

  const failedLogin = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "incorrect password" })
  });
  assert.equal(failedLogin.status, 401);

  const login = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password })
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Strict/);
  cookie = setCookie.match(/clareza_session=([^;]+)/)[1];

  const session = await api("/api/auth/session", { headers: { Cookie: `clareza_session=${cookie}` } });
  assert.deepEqual(await session.json(), { authenticated: true, authRequired: true, accountId: "primary" });

  const stateResponse = await api("/api/state", { headers: { Cookie: `clareza_session=${cookie}` } });
  const state = await stateResponse.json();
  assert.equal(stateResponse.status, 200);
  assert.deepEqual(state.patients.map(patient => patient.id), ["legacy-patient"]);
  assert.deepEqual(state.appointments, []);
  assert.equal(fs.existsSync(path.join(dataDir, "clinic.json")), true);
  assert.equal(fs.existsSync(path.join(dataDir, "workspaces", "primary", "clinic.json")), true);
  const restore = await api("/api/state/restore", {
    method: "POST",
    headers: { Cookie: `clareza_session=${cookie}` },
    body: JSON.stringify(state)
  });
  assert.equal(restore.status, 200);
  assert.deepEqual(await restore.json(), { restored: true, patients: 1, appointments: 0, templates: 2 });
  const invalidRestore = await api("/api/state/restore", {
    method: "POST",
    headers: { Cookie: `clareza_session=${cookie}` },
    body: JSON.stringify({
      ...state,
      appointments: [{ id: "invalid-appointment", patientId: "missing-patient", date: "2026-12-14", time: "09:00", type: "Consulta optométrica", status: "confirmed" }]
    })
  });
  assert.equal(invalidRestore.status, 400);
  const stateAfterInvalidRestore = await api("/api/state", { headers: { Cookie: `clareza_session=${cookie}` } });
  assert.deepEqual((await stateAfterInvalidRestore.json()).patients.map(patient => patient.id), ["legacy-patient"]);

  const indexResponse = await fetch(`${origin}/`);
  const index = await indexResponse.text();
  assert.match(index, /name="username"/);
  assert.equal((index.match(/class="brand-logo"/g) || []).length, 2);
  assert.match(index, /id="mobile-tab-bar"/);
  assert.match(index, /id="sidebar-backdrop"/);
  assert.deepEqual([...index.matchAll(/<button class="stat-card" type="button" data-view="(agenda|returns)"/g)].map(([, view]) => view), ["agenda", "agenda", "agenda", "returns"]);
  assert.match(index, /id="download-backup"/);
  assert.match(index, /id="restore-backup-file"/);
  assert.match(index, /id="print-clinical-record"/);
  assert.match(index, /id="clinical-print-sheet"/);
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

test("each account has an isolated patient workspace", async () => {
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "atendente", password: "another strong test password 2026" })
  });
  assert.equal(login.status, 200);
  secondCookie = login.headers.get("set-cookie").match(/clareza_session=([^;]+)/)[1];
  const session = await api("/api/auth/session", { headers: { Cookie: `clareza_session=${secondCookie}` } });
  assert.deepEqual(await session.json(), { authenticated: true, authRequired: true, accountId: "secondary" });

  const emptyStateResponse = await api("/api/state", { headers: { Cookie: `clareza_session=${secondCookie}` } });
  const emptyState = await emptyStateResponse.json();
  assert.equal(emptyStateResponse.status, 200);
  assert.deepEqual(emptyState.patients, []);

  const created = await api("/api/patients", {
    method: "POST",
    headers: { Cookie: `clareza_session=${secondCookie}` },
    body: JSON.stringify({ name: "Paciente da segunda conta", phone: "(11) 99999-8765" })
  });
  assert.equal(created.status, 201);

  const primaryStateResponse = await api("/api/state", { headers: { Cookie: `clareza_session=${cookie}` } });
  const primaryState = await primaryStateResponse.json();
  assert.equal(primaryState.patients.length, 4);

  const secondStateResponse = await api("/api/state", { headers: { Cookie: `clareza_session=${secondCookie}` } });
  const secondState = await secondStateResponse.json();
  assert.deepEqual(secondState.patients.map(patient => patient.name), ["Paciente da segunda conta"]);
});

test("messages screen previews templates and sends only with consent", async () => {
    const indexResponse = await fetch(`${origin}/`);
    const index = await indexResponse.text();
    assert.match(index, /id="message-preview"/);
    assert.match(index, /id="message-patient"/);
    assert.match(index, /data-insert="\{data_consulta\}"/);

    const lastExamDate = `${new Date().getFullYear() - 2}-01-01`;
    const patientResponse = await api("/api/patients", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ name: "Paciente Autorizada", phone: "(11) 99999-1234", lastExamDate, returnMonths: 12, whatsappConsent: true })
    });
    assert.equal(patientResponse.status, 201);
    const patient = await patientResponse.json();

    const returnMessage = await api("/api/messages/send", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ patientId: patient.id, templateId: "annual-return" })
    });
    assert.equal(returnMessage.status, 200);
    const returnResult = await returnMessage.json();
    assert.equal(returnResult.mode, "manual");
    assert.equal(new URL(returnResult.url).searchParams.get("text"), `Olá, ${patient.name}! Já está na hora de cuidar da sua visão novamente. Seu último exame foi em ${lastExamDate}. Vamos agendar sua revisão? Será um prazer receber você!`);

    const appointmentDate = new Date();
    const date = `${appointmentDate.getFullYear()}-${String(appointmentDate.getMonth()+1).padStart(2,"0")}-${String(appointmentDate.getDate()).padStart(2,"0")}`;
    const appointmentResponse = await api("/api/appointments", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ patientId: patient.id, date, time: "17:00", type: "Consulta rápida", status: "confirmed" })
    });
    assert.equal(appointmentResponse.status, 201);
    const appointment = await appointmentResponse.json();
    const reminderMessage = await api("/api/messages/send", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ patientId: patient.id, templateId: "appointment-reminder", appointmentId: appointment.id })
    });
    assert.equal(reminderMessage.status, 200);
    const reminderResult = await reminderMessage.json();
    assert.equal(reminderResult.mode, "manual");
    assert.match(new URL(reminderResult.url).searchParams.get("text"), /17:00/);

    const markedNoShow = await api(`/api/appointments/${encodeURIComponent(appointment.id)}`, {
      method: "PUT",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ ...appointment, status: "no-show" })
    });
    assert.equal(markedNoShow.status, 200);
    assert.equal((await markedNoShow.json()).status, "no-show");
    const blockedReminder = await api(`/api/messages/reminder/${encodeURIComponent(appointment.id)}`, {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` }
    });
    assert.equal(blockedReminder.status, 400);
    const blockedMessage = await api("/api/messages/send", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ patientId: patient.id, templateId: "appointment-reminder", appointmentId: appointment.id })
    });
    assert.equal(blockedMessage.status, 400);

    const noConsentResponse = await api("/api/patients", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ name: "Paciente Sem Consentimento", phone: "(11) 99999-4321", lastExamDate, returnMonths: 12, whatsappConsent: false })
    });
    assert.equal(noConsentResponse.status, 201);
    const noConsentPatient = await noConsentResponse.json();
    const rejectedMessage = await api("/api/messages/send", {
      method: "POST",
      headers: { Cookie: `clareza_session=${cookie}` },
      body: JSON.stringify({ patientId: noConsentPatient.id, templateId: "annual-return" })
    });
    assert.equal(rejectedMessage.status, 403);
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
    const sessionWithUnusedCookie = await fetch(`${localOrigin}/api/auth/session`, { headers: { Cookie: "clareza_session=unused" } });
    assert.deepEqual(await sessionWithUnusedCookie.json(), { authenticated: true, authRequired: false });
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
