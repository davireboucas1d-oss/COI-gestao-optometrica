const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const {AsyncLocalStorage} = require("node:async_hooks");
const {addMonthsClamped,daysBetweenDateKeys}=require("./date-utils");

loadEnv();
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
const STORE_FILE = path.join(DATA_DIR, "clinic.json");
const WORKSPACES_DIR = path.join(DATA_DIR, "workspaces");
const MIME_TYPES = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".json":"application/json; charset=utf-8",".svg":"image/svg+xml",".jpeg":"image/jpeg"};
const PUBLIC_FILES = new Set(["index.html","styles.css","settings.css","clinical.css","auth.css","messages.css","ui-enhancements.css","app.js","date-utils.js","coi-logo.jpeg"]);
const SESSION_COOKIE = "clareza_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;
const activeSessions = new Map();
const workspaceContext = new AsyncLocalStorage();
const workspaces = new Map();
let appUsers = [];
const DEFAULT_SETTINGS = Object.freeze({
  clinicName:"Clareza",professionalName:"Renato",professionalRole:"Optometrista",contactEmail:"",
  whatsappNumbers:[{id:"whatsapp-main",label:"Principal",number:"+55 77 988031344",phoneNumberId:""}],
  selectedWhatsappNumberId:"whatsapp-main"
});
const OPTOMETRY_RECORD_FIELD_LIMITS = Object.freeze({
  anamnesis:4000,personalHistory:2000,familyHistory:2000,
  avFarOdSc:80,avFarOdCc:80,avFarOdPh:80,avFarOeSc:80,avFarOeCc:80,avFarOePh:80,
  avNearOdSc:80,avNearOdCc:80,avNearOeSc:80,avNearOeCc:80,
  lensOd:160,lensOe:160,lensAdd:80,lensType:120,hirschberg:40,hirschbergOd:120,hirschbergOe:120,kappa:120,
  versionsOd:300,versionsOe:300,ductionsOd:300,ductionsOe:300,phoriaFar:160,phoriaNear:160,phoriaTest:160,ppc:120,lightTest:120,lightFilter:120,
  pupilDirectOd:120,pupilDirectOe:120,pupilConsensualOd:120,pupilConsensualOe:120,accOd:120,accOe:120,
  biomicroscopyOd:3000,biomicroscopyOe:3000,fundoscopyOd:3000,fundoscopyOe:3000,
  rxOdSphere:80,rxOdCylinder:80,rxOdAxis:80,rxOdVa:80,rxOeSphere:80,rxOeCylinder:80,rxOeAxis:80,rxOeVa:80,rxAdd:80,rxPd:80,
  conduct:4000,professionalSignature:120
});
const currentWorkspace = () => workspaceContext.getStore()||workspaces.get("primary");
const store = new Proxy({}, {
  get(_target,property) { return currentWorkspace()?.store?.[property]; },
  set(_target,property,value) {
    const workspace=currentWorkspace();
    if(!workspace?.store)throw new Error("O espaço de trabalho não está inicializado.");
    workspace.store[property]=value;
    return true;
  }
});
const remindersRunning = new Set();

function loadEnv() {
  try {
    const contents = require("node:fs").readFileSync(path.join(__dirname, ".env"), "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (match && !Object.hasOwn(process.env, match[1])) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const id = () => crypto.randomUUID();
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const isValidDate = value => {
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime())&&dateKey(date)===value;
};
function shiftDate(days) { const date=new Date();date.setDate(date.getDate()+days);return dateKey(date); }
function starterTemplates() {
  return [
    {id:"appointment-reminder",type:"reminder",name:"Lembrete de consulta",body:"Olá, {nome}! Passando para lembrar da sua consulta no dia {data_consulta}, às {horario_consulta}. Se puder, traga seus óculos atuais. Para lentes de contato, siga a orientação da clínica antes do exame."},
    {id:"annual-return",type:"return",name:"Convite para retorno",body:"Olá, {nome}! Já está na hora de cuidar da sua visão novamente. Seu último exame foi em {data_ultimo_exame}. Vamos agendar sua revisão? Será um prazer receber você!"}
  ];
}
function emptyStore() {
  return {
    patients:[],appointments:[],templates:starterTemplates(),
    settings:{...DEFAULT_SETTINGS,whatsappNumbers:DEFAULT_SETTINGS.whatsappNumbers.map(number=>({...number}))}
  };
}
function seedStore() {
  const patients=[
    ["Mariana Costa","(11) 99912-3456",-348,"Monofocal",12,true,"Cansaço visual ao final do dia."],
    ["Rafael Oliveira","(11) 98876-5432",-361,"Lentes de contato",12,true,"Adaptação de lentes; retornar para avaliação."],
    ["Beatriz Almeida","(11) 97765-4321",-165,"Multifocal",6,true,"Acompanhamento semestral."],
    ["Lucas Ferreira","(11) 96654-3210",-42,"Monofocal",12,false,""],
    ["Camila Santos","(11) 95543-2109",-380,"Nenhum",12,true,"Revisão de acuidade visual."],
    ["Pedro Martins","(11) 94432-1098",-75,"Lentes de contato",6,true,"Refere ressecamento ocular."],
    ["Ana Clara Souza","(11) 93321-0987",-350,"Monofocal",12,true,""],
    ["Gabriel Lima","(11) 92210-9876",-25,"Multifocal",12,false,""]
  ].map(([name,phone,offset,correction,returnMonths,whatsappConsent,notes],index)=>({
    id:id(),name,phone,birthDate:`${1980+index*3}-${String(index%12+1).padStart(2,"0")}-${String(index%25+1).padStart(2,"0")}`,
    lastExamDate:shiftDate(offset),correction,returnMonths,whatsappConsent,notes,observations:""
  }));
  const appointments=[
    {patientIndex:0,time:"09:00",type:"Consulta optométrica",status:"confirmed"},
    {patientIndex:1,time:"10:00",type:"Retorno / adaptação",status:"pending"},
    {patientIndex:2,time:"11:00",type:"Consulta optométrica",status:"confirmed"},
    {patientIndex:3,time:"14:00",type:"Consulta rápida",status:"pending"}
  ].map(item=>({id:id(),patientId:patients[item.patientIndex].id,date:shiftDate(0),time:item.time,type:item.type,status:item.status,notes:""}));
  return {patients,appointments,templates:starterTemplates()};
}
function configuredUsers() {
  const primaryUsername=(process.env.APP_USERNAME||"admin").trim();
  const secondUsername=(process.env.SECOND_USER_USERNAME||"").trim();
  const secondPassword=process.env.SECOND_USER_PASSWORD||"";
  if(Boolean(secondUsername)!==Boolean(secondPassword))throw new Error("Configure SECOND_USER_USERNAME e SECOND_USER_PASSWORD juntos.");
  const users=[{id:"primary",username:primaryUsername,password:process.env.APP_PASSWORD||""}];
  if(secondUsername)users.push({id:"secondary",username:secondUsername,password:secondPassword});
  const usernames=new Set();
  for(const user of users) {
    if(user.username.length<2||user.username.length>80)throw new Error("Cada nome de usuário deve ter entre 2 e 80 caracteres.");
    const normalized=user.username.toLocaleLowerCase("pt-BR");
    if(usernames.has(normalized))throw new Error("Os nomes de usuário precisam ser diferentes.");
    usernames.add(normalized);
    if(process.env.NODE_ENV==="production"&&user.password.length<16)throw new Error(`A senha do usuário ${user.username} precisa ter pelo menos 16 caracteres.`);
  }
  return users;
}
async function initializeWorkspace(workspace) {
  await fs.mkdir(path.dirname(workspace.storeFile),{recursive:true});
  let loaded=false,migrated=false;
  try {
    workspace.store=JSON.parse(await fs.readFile(workspace.storeFile,"utf8"));
    loaded=true;
  } catch(error) {
    if(error.code!=="ENOENT")throw new Error(`Não foi possível ler ${workspace.storeFile}: ${error.message}`);
  }
  if(!loaded&&workspace.id==="primary") {
    try {
      workspace.store=JSON.parse(await fs.readFile(STORE_FILE,"utf8"));
      loaded=true;migrated=true;
    } catch(error) {
      if(error.code!=="ENOENT")throw new Error(`Não foi possível migrar os dados atuais: ${error.message}`);
    }
  }
  if(!loaded)workspace.store=process.env.NODE_ENV==="production"||workspace.id!=="primary"?emptyStore():seedStore();
  await workspaceContext.run(workspace,async()=>{
    if(!loaded||migrated)await persist();
    for(const key of ["patients","appointments","templates"])if(!Array.isArray(store[key]))throw new Error(`Dados inválidos: ${key} precisa ser uma lista.`);
    const hasSettings=Boolean(store.settings&&store.settings.clinicName&&store.settings.professionalName&&store.settings.professionalRole&&typeof store.settings.contactEmail==="string"&&Array.isArray(store.settings.whatsappNumbers)&&typeof store.settings.selectedWhatsappNumberId==="string");
    store.settings={...DEFAULT_SETTINGS,...(store.settings||{})};
    if(!store.settings.whatsappNumbers.length)store.settings.selectedWhatsappNumberId="";
    else if(!store.settings.whatsappNumbers.some(number=>number.id===store.settings.selectedWhatsappNumberId))store.settings.selectedWhatsappNumberId=store.settings.whatsappNumbers[0].id;
    if(!hasSettings){store.settingsUpdatedAt=new Date().toISOString();await persist();}
  });
}
async function initialize() {
  if(process.env.NODE_ENV==="production") {
    if((process.env.APP_PASSWORD||"").length<16)throw new Error("APP_PASSWORD precisa ter pelo menos 16 caracteres em produção.");
    if((process.env.SESSION_SECRET||"").length<32)throw new Error("SESSION_SECRET precisa ter pelo menos 32 caracteres em produção.");
    if(!process.env.DATA_DIR)throw new Error("DATA_DIR precisa apontar para um armazenamento persistente em produção.");
  }
  await fs.mkdir(DATA_DIR,{recursive:true});
  appUsers=configuredUsers();
  for(const user of appUsers) {
    const workspace={id:user.id,username:user.username,storeFile:path.join(WORKSPACES_DIR,user.id,"clinic.json"),store:null,writes:Promise.resolve()};
    workspaces.set(workspace.id,workspace);
    await initializeWorkspace(workspace);
  }
}
function persist() {
  const workspace=currentWorkspace();
  if(!workspace?.store)throw new Error("O espaço de trabalho não está inicializado.");
  const snapshot=JSON.stringify(workspace.store,null,2);
  workspace.writes=workspace.writes.then(async()=>{const temporary=`${workspace.storeFile}.tmp`;await fs.writeFile(temporary,snapshot,"utf8");await fs.rename(temporary,workspace.storeFile);});
  return workspace.writes;
}
const json=(response,status,value)=>{response.writeHead(status,{"Content-Type":MIME_TYPES[".json"],"Cache-Control":"no-store"});response.end(JSON.stringify(value));};
const loginAttempts = new Map();
function sessionSigningKey() {
  return crypto.createHmac("sha256",process.env.SESSION_SECRET).update("clareza-session-v1").digest();
}
function createSessionToken(userId) {
  const expiresAt=Date.now()+SESSION_TTL_SECONDS*1000;
  for(const [token,session] of activeSessions)if(session.expiresAt<=Date.now())activeSessions.delete(token);
  const payload=Buffer.from(JSON.stringify({expiresAt,userId})).toString("base64url");
  const signature=crypto.createHmac("sha256",sessionSigningKey()).update(payload).digest("base64url");
  const token=`${payload}.${signature}`;
  activeSessions.set(token,{expiresAt,userId});
  return token;
}
function sessionTokenFrom(request) {
  return String(request.headers.cookie||"").split(";").map(item=>item.trim()).find(item=>item.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length+1);
}
function validSession(request) {
  const token=sessionTokenFrom(request);
  if(!token)return null;
  const [payload,signature,...extra]=token.split(".");
  if(!payload||!signature||extra.length)return null;
  const expected=crypto.createHmac("sha256",sessionSigningKey()).update(payload).digest();
  let actual;
  try { actual=Buffer.from(signature,"base64url"); } catch { return null; }
  if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))return null;
  try {
    const session=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
    const active=activeSessions.get(token);
    if(!Number.isFinite(session.expiresAt)||session.expiresAt<=Date.now()||active?.expiresAt!==session.expiresAt||active.userId!==session.userId||!workspaces.has(session.userId))return null;
    return session;
  } catch { return null; }
}
const hasValidSession=request=>Boolean(validSession(request));
function setSessionCookie(response,token,maxAge=SESSION_TTL_SECONDS) {
  const secure=process.env.NODE_ENV==="production" ? "; Secure" : "";
  response.setHeader("Set-Cookie",`${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`);
}
function isSameOrigin(request) {
  const origin=request.headers.origin;
  if(!origin||!request.headers.host)return false;
  try {
    const parsed=new URL(origin);
    const expectedProtocol=process.env.NODE_ENV==="production"?"https:":"http:";
    return parsed.host===request.headers.host&&parsed.protocol===expectedProtocol;
  } catch { return false; }
}
function requestAddress(request) {
  const forwarded=request.headers["x-forwarded-for"];
  return typeof forwarded==="string"?(forwarded.split(",")[0].trim()||"unknown"):request.socket.remoteAddress||"unknown";
}
function loginIsLimited(request) {
  const entry=loginAttempts.get(requestAddress(request));
  if(!entry)return false;
  if(entry.resetAt<=Date.now()){loginAttempts.delete(requestAddress(request));return false;}
  return entry.count>=LOGIN_MAX_ATTEMPTS;
}
function recordLoginFailure(request) {
  const address=requestAddress(request),now=Date.now(),entry=loginAttempts.get(address);
  for(const [key,value] of loginAttempts)if(value.resetAt<=now)loginAttempts.delete(key);
  if(loginAttempts.size>=10_000&&!entry)return;
  if(!entry||entry.resetAt<=now)loginAttempts.set(address,{count:1,resetAt:now+LOGIN_WINDOW_MS});
  else entry.count++;
}
function passwordMatches(password,expectedPassword) {
  const actual=crypto.scryptSync(password,process.env.SESSION_SECRET,64);
  const expected=crypto.scryptSync(expectedPassword,process.env.SESSION_SECRET,64);
  return crypto.timingSafeEqual(actual,expected);
}
function readBody(request,maxBytes=1_000_000) {
  return new Promise((resolve,reject)=>{
    let body="",size=0;
    request.on("data",chunk=>{size+=chunk.length;if(size>maxBytes){reject(Object.assign(new Error("Requisição muito grande."),{status:413}));request.destroy();return;}body+=chunk;});
    request.on("end",()=>{try{resolve(body?JSON.parse(body):{});}catch{reject(Object.assign(new Error("JSON inválido."),{status:400}));}});
    request.on("error",reject);
  });
}
const duration=type=>String(type||"").includes("adaptação")?15:String(type||"").includes("rápida")?30:40;
function validatePatient(data) {
  const name=String(data.name||"").trim(),phone=String(data.phone||"").trim();
  const digits=phone.replace(/\D/g,"");
  if(name.length<2||name.length>120)throw Object.assign(new Error("Informe o nome completo do paciente."),{status:400});
  if(digits.length<10||digits.length>13)throw Object.assign(new Error("Informe um WhatsApp válido com DDD."),{status:400});
  const months=Number(data.returnMonths||12);
  if(![6,12].includes(months))throw Object.assign(new Error("O prazo de retorno deve ser de 6 ou 12 meses."),{status:400});
  const correction=data.correction||"Monofocal";
  if(!["Monofocal","Bifocal","Lentes de contato","Multifocal","Nenhum","Óculos de grau"].includes(correction))throw Object.assign(new Error("Tipo de correção inválido."),{status:400});
  const validDate=value=>!value||isValidDate(value);
  if(!validDate(data.birthDate)||!validDate(data.lastExamDate))throw Object.assign(new Error("Informe datas válidas para nascimento e último exame."),{status:400});
  const examHistory=Array.isArray(data.examHistory)?data.examHistory.slice(0,50).map(entry=>{
    if(!entry||!validDate(entry.date)||!entry.date)throw Object.assign(new Error("O histórico contém uma data de exame inválida."),{status:400});
    const examCorrection=entry.correction||"Nenhum";
    if(!["Monofocal","Bifocal","Lentes de contato","Multifocal","Nenhum","Óculos de grau"].includes(examCorrection))throw Object.assign(new Error("O histórico contém um tipo de correção inválido."),{status:400});
    return {date:entry.date,correction:examCorrection,notes:String(entry.notes||"").slice(0,4000)};
  }):[];
  if(data.optometryRecords!==undefined&&!Array.isArray(data.optometryRecords))throw Object.assign(new Error("O histórico do prontuário precisa ser uma lista."),{status:400});
  const records=data.optometryRecords||[];
  if(records.length>100)throw Object.assign(new Error("O prontuário pode conter até 100 registros por paciente."),{status:400});
  const recordIds=new Set();
  const optometryRecords=records.map((record,index)=>{
    const recordId=String(record?.id||"").trim(),clinicalDate=String(record?.clinicalDate||"");
    if(!recordId||recordId.length>60||recordIds.has(recordId))throw Object.assign(new Error(`Confira o identificador do exame ${index+1}.`),{status:400});
    if(!isValidDate(clinicalDate))throw Object.assign(new Error(`Informe uma data válida para o exame ${index+1}.`),{status:400});
    recordIds.add(recordId);
    const clean={id:recordId,clinicalDate};
    for(const [field,limit] of Object.entries(OPTOMETRY_RECORD_FIELD_LIMITS))clean[field]=String(record[field]??"").slice(0,limit);
    if(clean.hirschberg&&!["Centrado","Descentrado"].includes(clean.hirschberg))throw Object.assign(new Error(`Seleção de Hirschberg inválida no exame ${index+1}.`),{status:400});
    clean.patientAcknowledged=Boolean(record.patientAcknowledged);
    return clean;
  });
  const latestExamDate=[String(data.lastExamDate||""),...optometryRecords.map(record=>record.clinicalDate)].filter(Boolean).sort().at(-1)||"";
  return {
    name,phone,birthDate:String(data.birthDate||""),lastExamDate:latestExamDate,
    correction,returnMonths:months,whatsappConsent:Boolean(data.whatsappConsent),examHistory,
    responsible:String(data.responsible||"").slice(0,120),address:String(data.address||"").slice(0,300),documentNumber:String(data.documentNumber||"").slice(0,40),
    optometryRecords,notes:String(data.notes||"").slice(0,4000),observations:String(data.observations||"").slice(0,4000)
  };
}
function validateSettings(data) {
  const settings={
    clinicName:String(data.clinicName||"").trim(),
    professionalName:String(data.professionalName||"").trim(),
    professionalRole:String(data.professionalRole||"").trim(),
    contactEmail:String(data.contactEmail||"").trim()
  };
  if(settings.clinicName.length<2||settings.clinicName.length>60)throw Object.assign(new Error("O nome da clínica deve ter entre 2 e 60 caracteres."),{status:400});
  if(settings.professionalName.length<2||settings.professionalName.length>80)throw Object.assign(new Error("O nome deve ter entre 2 e 80 caracteres."),{status:400});
  if(settings.professionalRole.length<2||settings.professionalRole.length>60)throw Object.assign(new Error("A profissão deve ter entre 2 e 60 caracteres."),{status:400});
  if(settings.contactEmail.length>254||(settings.contactEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(settings.contactEmail)))throw Object.assign(new Error("Informe um e-mail de contato válido."),{status:400});
  if(!Array.isArray(data.whatsappNumbers)||data.whatsappNumbers.length>10)throw Object.assign(new Error("Cadastre no máximo 10 números de WhatsApp."),{status:400});
  const seenNumbers=new Set();
  const seenIds=new Set();
  settings.whatsappNumbers=data.whatsappNumbers.map((entry,index)=>{
    const number={id:String(entry?.id||"").trim(),label:String(entry?.label||"").trim(),number:String(entry?.number||"").trim(),phoneNumberId:String(entry?.phoneNumberId||"").trim()};
    const digits=number.number.replace(/\D/g,"");
    if(!number.id||number.id.length>60||seenIds.has(number.id)||number.label.length<1||number.label.length>40)throw Object.assign(new Error(`Confira a identificação do número ${index+1}.`),{status:400});
    seenIds.add(number.id);
    if(digits.length<10||digits.length>15)throw Object.assign(new Error(`Informe um telefone internacional válido para o número ${index+1}.`),{status:400});
    if(seenNumbers.has(digits))throw Object.assign(new Error("Não repita o mesmo número de WhatsApp."),{status:400});
    seenNumbers.add(digits);
    if(number.phoneNumberId&&!/^\d{5,30}$/.test(number.phoneNumberId))throw Object.assign(new Error(`O ID Meta do número ${index+1} deve conter apenas dígitos.`),{status:400});
    return number;
  });
  settings.selectedWhatsappNumberId=String(data.selectedWhatsappNumberId||"");
  if(settings.whatsappNumbers.length&&!settings.whatsappNumbers.some(number=>number.id===settings.selectedWhatsappNumberId))throw Object.assign(new Error("Escolha qual número será usado como principal."),{status:400});
  if(!settings.whatsappNumbers.length)settings.selectedWhatsappNumberId="";
  return settings;
}
function validateAppointment(data,existingId) {
  if(!store.patients.some(patient=>patient.id===data.patientId))throw Object.assign(new Error("Selecione um paciente cadastrado."),{status:400});
  if(!isValidDate(data.date))throw Object.assign(new Error("Informe uma data válida."),{status:400});
  if(!/^([01]\d|2[0-3]):(00|15|30|45)$/.test(data.time))throw Object.assign(new Error("Escolha um horário válido em intervalos de 15 minutos."),{status:400});
  if(!["Consulta optométrica","Retorno / adaptação","Consulta rápida"].includes(data.type))throw Object.assign(new Error("Tipo de atendimento inválido."),{status:400});
  if(!["pending","confirmed","no-show","cancelled"].includes(data.status||"pending"))throw Object.assign(new Error("Status inválido."),{status:400});
  const [hours,minutes]=data.time.split(":").map(Number),start=hours*60+minutes,end=start+duration(data.type);
  if(start<8*60||end>18*60)throw Object.assign(new Error("A clínica atende das 08:00 às 18:00."),{status:400});
  if(data.status!=="cancelled") {
    const collision=store.appointments.find(item=>item.id!==existingId&&item.date===data.date&&item.status!=="cancelled"&&(()=>{const [h,m]=item.time.split(":").map(Number),otherStart=h*60+m,otherEnd=otherStart+duration(item.type);return start<otherEnd&&end>otherStart;})());
    if(collision)throw Object.assign(new Error(`Horário ocupado: já existe um atendimento às ${collision.time}.`),{status:409});
  }
  return {patientId:data.patientId,date:data.date,time:data.time,type:data.type,status:data.status||"pending",notes:String(data.notes||"").slice(0,2000)};
}
function validateBackup(data) {
  if(!data||typeof data!=="object"||Array.isArray(data))throw Object.assign(new Error("Arquivo de backup inválido."),{status:400});
  if(data.format&&data.format!=="clareza-backup-v1")throw Object.assign(new Error("Formato de backup não reconhecido."),{status:400});
  if(!Array.isArray(data.patients)||!Array.isArray(data.appointments)||!Array.isArray(data.templates)||!data.settings||typeof data.settings!=="object")throw Object.assign(new Error("O backup precisa conter pacientes, agenda, modelos e configurações."),{status:400});
  if(data.patients.length>5000||data.appointments.length>50000||data.templates.length>100)throw Object.assign(new Error("O backup excede os limites deste sistema."),{status:400});
  const patientIds=new Set();
  const patients=data.patients.map((patient,index)=>{
    const patientId=String(patient?.id||"").trim();
    if(!patientId||patientId.length>80||patientIds.has(patientId))throw Object.assign(new Error(`Confira o identificador do paciente ${index+1}.`),{status:400});
    patientIds.add(patientId);
    const restored={id:patientId,...validatePatient(patient)};
    for(const key of ["createdAt","updatedAt"])if(typeof patient[key]==="string"&&patient[key].length<=40&&!Number.isNaN(Date.parse(patient[key])))restored[key]=patient[key];
    return restored;
  });
  const previousPatients=store.patients,previousAppointments=store.appointments;
  let appointments;
  try {
    store.patients=patients;
    store.appointments=[];
    const appointmentIds=new Set();
    appointments=data.appointments.map((appointment,index)=>{
      const appointmentId=String(appointment?.id||"").trim();
      if(!appointmentId||appointmentId.length>80||appointmentIds.has(appointmentId))throw Object.assign(new Error(`Confira o identificador do agendamento ${index+1}.`),{status:400});
      appointmentIds.add(appointmentId);
      const restored={id:appointmentId,...validateAppointment(appointment)};
      for(const key of ["createdAt","reminderSentAt","reminderAttemptedAt"])if(typeof appointment[key]==="string"&&appointment[key].length<=40&&!Number.isNaN(Date.parse(appointment[key])))restored[key]=appointment[key];
      store.appointments.push(restored);
      return restored;
    });
  } finally {
    store.patients=previousPatients;
    store.appointments=previousAppointments;
  }
  const templateIds=new Set();
  const templates=data.templates.map((template,index)=>{
    const templateId=String(template?.id||"").trim(),name=String(template?.name||"").trim(),body=String(template?.body||"").trim();
    if(!templateId||templateId.length>80||templateIds.has(templateId)||!["reminder","return"].includes(template.type)||!name||name.length>60||!body||body.length>2000)throw Object.assign(new Error(`Confira o modelo de mensagem ${index+1}.`),{status:400});
    templateIds.add(templateId);
    const restored={id:templateId,type:template.type,name,body};
    if(typeof template.updatedAt==="string"&&template.updatedAt.length<=40&&!Number.isNaN(Date.parse(template.updatedAt)))restored.updatedAt=template.updatedAt;
    return restored;
  });
  return {patients,appointments,templates,settings:validateSettings(data.settings)};
}
function whatsappConfigured() {
  const numbers=store?.settings?.whatsappNumbers||[];
  const selected=numbers.find(number=>number.id===store.settings.selectedWhatsappNumberId);
  const phoneNumberId=selected?.phoneNumberId||(!selected||numbers.length<=1?process.env.WHATSAPP_PHONE_NUMBER_ID:"");
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN&&phoneNumberId);
}
function whatsappNumber(phone) {
  const digits=String(phone||"").replace(/\D/g,"");
  return digits.length<=11?`55${digits}`:digits;
}
async function sendCloudTemplate(patient,templateName,parameters) {
  if(!whatsappConfigured())throw Object.assign(new Error("API do WhatsApp não configurada. Inicie a conversa pelo WhatsApp Web."),{status:503});
  if(!templateName)throw Object.assign(new Error("Defina o nome do modelo aprovado no .env."),{status:503});
  const phone=whatsappNumber(patient.phone);
  const numbers=store.settings.whatsappNumbers||[];
  const selected=numbers.find(number=>number.id===store.settings.selectedWhatsappNumberId);
  const phoneNumberId=selected?.phoneNumberId||(!selected||numbers.length<=1?process.env.WHATSAPP_PHONE_NUMBER_ID:"");
  const response=await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION||"v23.0"}/${phoneNumberId}/messages`,{
    method:"POST",headers:{Authorization:`Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,"Content-Type":"application/json"},
    body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"template",template:{name:templateName,language:{code:process.env.WHATSAPP_TEMPLATE_LANGUAGE||"pt_BR"},components:[{type:"body",parameters:parameters.map(text=>({type:"text",text:String(text)}))}]}})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(result.error?.message||"Falha ao enviar mensagem pela API do WhatsApp."),{status:502});
  return result;
}
function templateBody(type) { return store.templates.find(template=>template.type===type)?.body||""; }
function renderMessage(body,patient,appointment) {
  const replacements={nome:patient.name,data_ultimo_exame:patient.lastExamDate||"não informado",data_consulta:appointment?.date||"",horario_consulta:appointment?.time||""};
  return body.replace(/\{([^}]+)\}/g,(_,key)=>replacements[key]??"");
}
async function sendReminder(appointment) {
  if(appointment.status==="no-show")throw Object.assign(new Error("Não é possível enviar lembrete para uma consulta marcada como falta."),{status:400});
  const patient=store.patients.find(item=>item.id===appointment.patientId);
  if(!patient?.whatsappConsent)throw Object.assign(new Error("O paciente não autorizou mensagens pelo WhatsApp."),{status:403});
  if(whatsappConfigured()) {
    await sendCloudTemplate(patient,process.env.WHATSAPP_REMINDER_TEMPLATE,[patient.name,appointment.date,appointment.time]);
    appointment.reminderSentAt=new Date().toISOString();await persist();
    return {sent:true,mode:"cloud"};
  }
  return {sent:false,url:`https://wa.me/${whatsappNumber(patient.phone)}?text=${encodeURIComponent(renderMessage(templateBody("reminder"),patient,appointment))}`,mode:"manual"};
}
async function sendReturn(patient) {
  if(!patient.whatsappConsent)throw Object.assign(new Error("Este paciente não autorizou mensagens pelo WhatsApp."),{status:403});
  if(whatsappConfigured()) {
    await sendCloudTemplate(patient,process.env.WHATSAPP_RETURN_TEMPLATE,[patient.name,patient.lastExamDate||"não informado"]);
    return {sent:true,mode:"cloud"};
  }
  return {sent:false,url:`https://wa.me/${whatsappNumber(patient.phone)}?text=${encodeURIComponent(renderMessage(templateBody("return"),patient))}`,mode:"manual"};
}
function isReturnDue(patient) {
  if(!patient.lastExamDate)return false;
  const due=addMonthsClamped(patient.lastExamDate,Number(patient.returnMonths||12));
  const days=daysBetweenDateKeys(dateKey(new Date()),due);
  return days<=30;
}
async function dispatchAutomaticReminders() {
  const workspace=workspaceContext.getStore();
  if(!workspace||!whatsappConfigured()||!process.env.WHATSAPP_REMINDER_TEMPLATE||remindersRunning.has(workspace.id))return;
  remindersRunning.add(workspace.id);
  try {
    const now=new Date();
    for(const appointment of store.appointments) {
      if(["cancelled","no-show"].includes(appointment.status)||appointment.reminderSentAt)continue;
      if(appointment.reminderAttemptedAt&&now-Date.parse(appointment.reminderAttemptedAt)<15*60*1000)continue;
      const patient=store.patients.find(item=>item.id===appointment.patientId);
      if(!patient?.whatsappConsent)continue;
      const at=new Date(`${appointment.date}T${appointment.time}:00`);
      const milliseconds=at-now;
      if(milliseconds>0&&milliseconds<=24*60*60*1000) {
        appointment.reminderAttemptedAt=now.toISOString();await persist();
        try { await sendReminder(appointment); }
        catch(error) { console.error(`Falha no lembrete de ${appointment.id}: ${error.message}`); }
      }
    }
  } finally { remindersRunning.delete(workspace.id); }
}
async function handleApi(request,response,url) {
  const method=request.method,pathName=url.pathname;
  if(pathName==="/api/auth/session"&&method==="GET") {
    const authRequired=process.env.NODE_ENV==="production",session=authRequired?validSession(request):null;
    return json(response,200,{authenticated:!authRequired||Boolean(session),authRequired,...(session?{accountId:session.userId}:{})});
  }
  if(pathName==="/api/auth/login"&&method==="POST") {
    if(process.env.NODE_ENV!=="production")return json(response,404,{error:"Endpoint não encontrado."});
    if(loginIsLimited(request))return json(response,429,{error:"Muitas tentativas. Aguarde 15 minutos e tente novamente."});
    const data=await readBody(request),username=typeof data.username==="string"?data.username.trim().toLocaleLowerCase("pt-BR"):"",password=typeof data.password==="string"?data.password:"";
    const user=appUsers.find(item=>item.username.toLocaleLowerCase("pt-BR")===username);
    if(password.length>256||!user||!passwordMatches(password,user.password)){recordLoginFailure(request);return json(response,401,{error:"Usuário ou senha inválidos."});}
    loginAttempts.delete(requestAddress(request));
    setSessionCookie(response,createSessionToken(user.id));
    return json(response,200,{authenticated:true});
  }
  if(pathName==="/api/auth/logout"&&method==="POST") {
    if(process.env.NODE_ENV!=="production")return json(response,404,{error:"Endpoint não encontrado."});
    if(!hasValidSession(request))return json(response,401,{error:"Sessão encerrada."});
    activeSessions.delete(sessionTokenFrom(request));
    setSessionCookie(response,"",0);
    return json(response,200,{authenticated:false});
  }
  if(pathName==="/api/health"&&method==="GET")return json(response,200,{ok:true});
  if(process.env.NODE_ENV==="production"&&!hasValidSession(request))return json(response,401,{error:"Autenticação necessária."});
  if(pathName==="/api/state"&&method==="GET")return json(response,200,{patients:store.patients,appointments:store.appointments,templates:store.templates,settings:store.settings,whatsappConfigured:whatsappConfigured()});
  if(pathName==="/api/state/restore"&&method==="POST") {
    const backup=validateBackup(await readBody(request,25_000_000));
    const previous={patients:store.patients,appointments:store.appointments,templates:store.templates,settings:store.settings,settingsUpdatedAt:store.settingsUpdatedAt};
    store.patients=backup.patients;store.appointments=backup.appointments;store.templates=backup.templates;store.settings=backup.settings;store.settingsUpdatedAt=new Date().toISOString();
    try { await persist(); }
    catch(error) { Object.assign(store,previous);throw error; }
    return json(response,200,{restored:true,patients:backup.patients.length,appointments:backup.appointments.length,templates:backup.templates.length});
  }
  if(pathName==="/api/settings"&&method==="PUT") {
    store.settings=validateSettings(await readBody(request));
    store.settingsUpdatedAt=new Date().toISOString();
    await persist();
    return json(response,200,store.settings);
  }
  if(pathName==="/api/patients"&&method==="POST") {
    const patient={id:id(),...(validatePatient(await readBody(request))),createdAt:new Date().toISOString()};
    store.patients.push(patient);await persist();return json(response,201,patient);
  }
  const patientMatch=pathName.match(/^\/api\/patients\/([^/]+)$/);
  if(patientMatch&&method==="DELETE") {
    const patientId=decodeURIComponent(patientMatch[1]),patientIndex=store.patients.findIndex(item=>item.id===patientId);
    if(patientIndex<0)return json(response,404,{error:"Paciente não encontrado."});
    const deletedAppointments=store.appointments.filter(item=>item.patientId===patientId).length;
    store.patients.splice(patientIndex,1);
    store.appointments=store.appointments.filter(item=>item.patientId!==patientId);
    await persist();
    return json(response,200,{deletedPatientId:patientId,deletedAppointments});
  }
  if(patientMatch&&method==="PUT") {
    const patient=store.patients.find(item=>item.id===decodeURIComponent(patientMatch[1]));
    if(!patient)return json(response,404,{error:"Paciente não encontrado."});
    Object.assign(patient,validatePatient(await readBody(request)),{updatedAt:new Date().toISOString()});await persist();return json(response,200,patient);
  }
  if(pathName==="/api/appointments"&&method==="POST") {
    const appointment={id:id(),...(validateAppointment(await readBody(request))),createdAt:new Date().toISOString()};
    store.appointments.push(appointment);await persist();return json(response,201,appointment);
  }
  const appointmentMatch=pathName.match(/^\/api\/appointments\/([^/]+)$/);
  if(appointmentMatch&&method==="DELETE") {
    const appointmentId=decodeURIComponent(appointmentMatch[1]),appointmentIndex=store.appointments.findIndex(item=>item.id===appointmentId);
    if(appointmentIndex<0)return json(response,404,{error:"Agendamento não encontrado."});
    store.appointments.splice(appointmentIndex,1);
    await persist();
    return json(response,200,{deletedAppointmentId:appointmentId});
  }
  if(appointmentMatch&&method==="PUT") {
    const appointment=store.appointments.find(item=>item.id===decodeURIComponent(appointmentMatch[1]));
    if(!appointment)return json(response,404,{error:"Agendamento não encontrado."});
    const data=validateAppointment(await readBody(request),appointment.id);
    const rescheduled=appointment.date!==data.date||appointment.time!==data.time;
    const reactivated=appointment.status==="cancelled"&&data.status!=="cancelled";
    Object.assign(appointment,data);if(rescheduled||reactivated){delete appointment.reminderSentAt;delete appointment.reminderAttemptedAt;}
    await persist();return json(response,200,appointment);
  }
  const returnMatch=pathName.match(/^\/api\/messages\/return\/([^/]+)$/);
  if(returnMatch&&method==="POST") {
    const patient=store.patients.find(item=>item.id===decodeURIComponent(returnMatch[1]));
    if(!patient)return json(response,404,{error:"Paciente não encontrado."});
    if(!isReturnDue(patient))return json(response,400,{error:"O prazo recomendado para retorno ainda não foi atingido."});
    const result=await sendReturn(patient);
    return json(response,200,{...result,message:result.mode==="manual"?"Revise e envie a mensagem aberta no WhatsApp.":"Mensagem enviada pelo WhatsApp."});
  }
  const reminderMatch=pathName.match(/^\/api\/messages\/reminder\/([^/]+)$/);
  if(reminderMatch&&method==="POST") {
    const appointment=store.appointments.find(item=>item.id===decodeURIComponent(reminderMatch[1]));
    if(!appointment)return json(response,404,{error:"Agendamento não encontrado."});
    if(appointment.status==="cancelled")return json(response,400,{error:"Não é possível enviar lembrete para um horário cancelado."});
    if(appointment.status==="no-show")return json(response,400,{error:"Não é possível enviar lembrete para uma consulta marcada como falta."});
    const result=await sendReminder(appointment);
    return json(response,200,{...result,message:result.mode==="manual"?"Revise e envie a mensagem aberta no WhatsApp.":"Lembrete enviado pelo WhatsApp."});
  }
  if(pathName==="/api/messages/send"&&method==="POST") {
    const data=await readBody(request);
    const patient=store.patients.find(item=>item.id===data.patientId);
    if(!patient)return json(response,404,{error:"Paciente não encontrado."});
    if(!patient.whatsappConsent)return json(response,403,{error:"O paciente não autorizou mensagens pelo WhatsApp."});
    const template=store.templates.find(item=>item.id===data.templateId);
    if(!template)return json(response,404,{error:"Modelo de mensagem não encontrado."});
    let appointment=null;
    if(template.type==="reminder") {
      appointment=store.appointments.find(item=>item.id===data.appointmentId&&item.patientId===patient.id);
      if(!appointment)return json(response,400,{error:"Selecione uma consulta deste paciente."});
      if(appointment.status==="cancelled")return json(response,400,{error:"Não é possível enviar lembrete para uma consulta cancelada."});
      if(appointment.status==="no-show")return json(response,400,{error:"Não é possível enviar lembrete para uma consulta marcada como falta."});
    } else if(template.type==="return") {
      if(!isReturnDue(patient))return json(response,400,{error:"O prazo recomendado para retorno ainda não foi atingido."});
    } else {
      return json(response,400,{error:"Este modelo não pode ser enviado por esta tela."});
    }
    if(whatsappConfigured()) {
      const templateName=template.type==="reminder"?process.env.WHATSAPP_REMINDER_TEMPLATE:process.env.WHATSAPP_RETURN_TEMPLATE;
      const parameters=template.type==="reminder"?[patient.name,appointment.date,appointment.time]:[patient.name,patient.lastExamDate||"não informado"];
      await sendCloudTemplate(patient,templateName,parameters);
      if(template.type==="reminder"){appointment.reminderSentAt=new Date().toISOString();await persist();}
      return json(response,200,{sent:true,mode:"cloud",message:"Modelo aprovado enviado pelo WhatsApp."});
    }
    const text=renderMessage(template.body,patient,appointment);
    return json(response,200,{sent:false,mode:"manual",url:`https://wa.me/${whatsappNumber(patient.phone)}?text=${encodeURIComponent(text)}`,message:"Revise e envie a mensagem no WhatsApp."});
  }
  const templateMatch=pathName.match(/^\/api\/templates\/([^/]+)$/);
  if(templateMatch&&method==="PUT") {
    const template=store.templates.find(item=>item.id===decodeURIComponent(templateMatch[1]));
    if(!template)return json(response,404,{error:"Modelo não encontrado."});
    const data=await readBody(request),name=String(data.name||"").trim(),body=String(data.body||"").trim();
    if(!name||name.length>60||!body||body.length>2000)return json(response,400,{error:"Informe um nome e uma mensagem de até 2.000 caracteres."});
    Object.assign(template,{name,body,updatedAt:new Date().toISOString()});await persist();return json(response,200,template);
  }
  return json(response,404,{error:"Endpoint não encontrado."});
}
async function handle(request,response) {
  const url=new URL(request.url,"http://localhost");
  try {
    response.setHeader("X-Content-Type-Options","nosniff");
    response.setHeader("X-Frame-Options","DENY");
    response.setHeader("Referrer-Policy","no-referrer");
    response.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'");
    if(request.headers["x-forwarded-proto"]==="https")response.setHeader("Strict-Transport-Security","max-age=31536000");
    if(!["GET","HEAD","OPTIONS"].includes(request.method)&&!isSameOrigin(request))return json(response,403,{error:"Origem da requisição não autorizada."});
    if(url.pathname.startsWith("/api/"))return await handleApi(request,response,url);
    if(request.method!=="GET"&&request.method!=="HEAD")return json(response,405,{error:"Método não permitido."});
    const pathname=decodeURIComponent(url.pathname==="/" ? "/index.html" : url.pathname);
    const filename=path.resolve(ROOT,`.${pathname}`);
    const relative=path.relative(ROOT,filename);
    if(path.isAbsolute(relative)||relative.startsWith(`..${path.sep}`)||!PUBLIC_FILES.has(relative))return json(response,404,{error:"Arquivo não encontrado."});
    let content;try{content=await fs.readFile(filename);}catch(error){if(error.code==="ENOENT")return json(response,404,{error:"Arquivo não encontrado."});throw error;}
    response.writeHead(200,{"Content-Type":MIME_TYPES[path.extname(filename)]||"application/octet-stream","Cache-Control":"no-cache"});
    if(request.method==="HEAD")return response.end();response.end(content);
  } catch(error) {
    const status=error.status||500;
    if(status>=500)console.error(`Erro ${status} em ${request.method} ${url.pathname}: ${error.message}`);
    if(!response.headersSent)json(response,status,{error:error.message||"Erro interno do servidor."});
    else response.destroy();
  }
}
initialize().then(()=>{
  const server=http.createServer((request,response)=>{
    const userId=validSession(request)?.userId;
    const workspace=workspaces.get(userId)||workspaces.get("primary");
    void workspaceContext.run(workspace,()=>handle(request,response));
  });
  const host=process.env.NODE_ENV==="production"?"0.0.0.0":"127.0.0.1";
  server.listen(PORT,host,()=>console.log(`Clareza disponível em http://${host}:${PORT}`));
  setInterval(()=>{for(const workspace of workspaces.values())void workspaceContext.run(workspace,()=>dispatchAutomaticReminders());},60_000);
}).catch(error=>{console.error(`Falha ao iniciar a aplicação: ${error.message}`);process.exitCode=1;});
