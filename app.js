const state = { patients: [], appointments: [], templates: [], settings: { clinicName:"Clareza", professionalName:"Renato", professionalRole:"Optometrista", contactEmail:"", whatsappNumbers:[{id:"whatsapp-main",label:"Principal",number:"+55 77 988031344",phoneNumberId:""}], selectedWhatsappNumberId:"whatsapp-main" }, whatsappConfigured: false, selectedTemplate: 0, agendaDate: new Date(), agendaMode: "day" };
let backupAccountId = "local";
const BACKUP_REMINDER_MS = 7 * 24 * 60 * 60 * 1000;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const parseDate = value => value ? new Date(`${value}T12:00:00`) : null;
const todayKey = () => dateKey(new Date());
const fmtDate = value => { const date = parseDate(value); return date ? new Intl.DateTimeFormat("pt-BR",{day:"2-digit",month:"short",year:"numeric"}).format(date).replace(".","") : "—"; };
const fmtShort = value => { const date = parseDate(value); return date ? new Intl.DateTimeFormat("pt-BR",{day:"2-digit",month:"short"}).format(date).replace(".","") : "—"; };
const esc = value => String(value ?? "").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const initials = name => String(name || "?").trim().split(/\s+/).slice(0,2).map(part=>part[0]||"").join("").toUpperCase();
const palette = ["avatar-teal","avatar-peach","avatar-lav","avatar-sage","avatar-blue"];
const avatar = (name,index=0) => `<span class="avatar ${palette[index%palette.length]}">${esc(initials(name))}</span>`;
const patientFor = id => state.patients.find(patient=>patient.id===id);
const durationFor = type => type.includes("adaptação") ? 15 : type.includes("rápida") ? 30 : 40;
const normalizePatientSearch = value => String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR");
const appointmentStatusLabel = status => ({pending:"Aguardando",confirmed:"Confirmado","no-show":"Faltou",cancelled:"Cancelado"})[status]||"Aguardando";
function appointmentHasStarted(appointment) {
  const now=new Date(),time=`${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`;
  return appointment.date<todayKey()||(appointment.date===todayKey()&&appointment.time<=time);
}
const CLINICAL_FIELDS = [
  "clinicalDate","anamnesis","personalHistory","familyHistory",
  "avFarOdSc","avFarOdCc","avFarOdPh","avFarOeSc","avFarOeCc","avFarOePh",
  "avNearOdSc","avNearOdCc","avNearOeSc","avNearOeCc",
  "lensOd","lensOe","lensAdd","lensType","hirschberg","hirschbergOd","hirschbergOe","kappa",
  "versionsOd","versionsOe","ductionsOd","ductionsOe","phoriaFar","phoriaNear","phoriaTest","ppc","lightTest","lightFilter",
  "pupilDirectOd","pupilDirectOe","pupilConsensualOd","pupilConsensualOe","accOd","accOe",
  "biomicroscopyOd","biomicroscopyOe","fundoscopyOd","fundoscopyOe",
  "rxOdSphere","rxOdCylinder","rxOdAxis","rxOdVa","rxOeSphere","rxOeCylinder","rxOeAxis","rxOeVa","rxAdd","rxPd",
  "conduct","professionalSignature"
];
const toast = (message,error=false) => { const element=document.createElement("div");element.className=`toast${error?" error":""}`;element.textContent=message;$("#toast-region").append(element);setTimeout(()=>element.remove(),3600); };
async function request(path,options={}) {
  const response=await fetch(path,{headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
  const body=await response.json().catch(()=>({error:"Resposta inválida do servidor"}));
  if(response.status===401&&path!=="/api/auth/login")window.location.reload();
  if(!response.ok) throw new Error(body.error||`Erro ${response.status}`);
  return body;
}
async function loadState() {
  try { const data=await request("/api/state");state.patients=data.patients;state.appointments=data.appointments;state.templates=data.templates;state.settings={...state.settings,...(data.settings||{})};state.whatsappConfigured=data.whatsappConfigured;renderAll(); }
  catch(error) { toast(`Não foi possível carregar os dados: ${error.message}`,true); }
}
const activeAppointments = () => state.appointments.filter(item=>item.status!=="cancelled");
const todayAppointments = () => activeAppointments().filter(item=>item.date===todayKey()).sort((a,b)=>a.time.localeCompare(b.time));
const returnInfo = patient => {
  if(!patient.lastExamDate) return {due:null,days:null,status:"Sem exame"};
  const due=addMonthsClamped(patient.lastExamDate,Number(patient.returnMonths||12));
  const days=daysBetweenDateKeys(todayKey(),due);
  return {due,days,status:days<0?"Vencido":days<=30?"Próximo":"Em dia"};
};
const returnPatients = () => state.patients.map(patient=>({patient,...returnInfo(patient)})).filter(item=>item.days!==null&&item.days<=30).sort((a,b)=>a.days-b.days);

function renderAll() {
  const firstName=state.settings.professionalName.trim().split(/\s+/)[0]||"Renato";
  const professionalInitials=initials(state.settings.professionalName);
  $("#welcome-name").textContent=firstName;
  $("#profile-name").textContent=state.settings.professionalName;
  $("#profile-role").textContent=state.settings.professionalRole;
  $("#profile-email").textContent=state.settings.contactEmail||"";
  $("#profile-email").classList.toggle("hidden",!state.settings.contactEmail);
  $("#profile-avatar").textContent=professionalInitials;
  $("#top-avatar").textContent=professionalInitials;
  $("#workspace-label").textContent=`CLÍNICA ${state.settings.clinicName}`.toLocaleUpperCase("pt-BR");
  $("#setting-clinic-name").value=state.settings.clinicName;
  $("#setting-professional-name").value=state.settings.professionalName;
  $("#setting-professional-role").value=state.settings.professionalRole;
  $("#setting-contact-email").value=state.settings.contactEmail||"";
  renderWhatsappNumbers(state.settings.whatsappNumbers||[],state.settings.selectedWhatsappNumberId||"");
  $("#welcome-eyebrow").innerHTML=`<span class="eyebrow-dot"></span> ${new Intl.DateTimeFormat("pt-BR",{weekday:"long"}).format(new Date()).toLocaleUpperCase("pt-BR")}, SUA CLÍNICA EM FOCO`;
  $("#today-label").textContent=new Intl.DateTimeFormat("pt-BR",{weekday:"short",day:"numeric",month:"short"}).format(new Date()).replace(".","");
  $("#agenda-date-subtitle").textContent=new Intl.DateTimeFormat("pt-BR",{weekday:"long",day:"numeric",month:"long"}).format(new Date());
  $("#nav-today-count").textContent=todayAppointments().length;
  renderDashboard();renderPatients();renderReturns();renderAgenda();renderTemplates();
}
function renderWhatsappNumbers(numbers,selectedId) {
  $("#whatsapp-number-list").innerHTML=numbers.length?numbers.map((entry,index)=>`<div class="whatsapp-number-row" data-number-id="${esc(entry.id)}"><div class="whatsapp-number-heading"><label><input type="radio" name="primaryWhatsappNumber" value="${esc(entry.id)}" ${entry.id===selectedId?"checked":""}> Usar como principal</label><button class="remove-number" type="button" data-remove-whatsapp="${esc(entry.id)}" aria-label="Remover número ${index+1}">Remover</button></div><div class="whatsapp-number-fields"><label class="form-field"><span>Identificação</span><input class="input-control" data-number-label maxlength="40" value="${esc(entry.label||"")}"></label><label class="form-field"><span>Número com código do país</span><input class="input-control" data-number-phone type="tel" inputmode="tel" maxlength="24" placeholder="+55 77 988031344" value="${esc(entry.number||"")}"></label><label class="form-field"><span>ID do número na Meta (opcional)</span><input class="input-control" data-number-meta-id inputmode="numeric" maxlength="30" placeholder="Obrigatório para usar esta linha na Cloud API" value="${esc(entry.phoneNumberId||"")}"></label></div></div>`).join(""):`<div class="whatsapp-empty">Nenhum número cadastrado. Adicione uma linha para usar como referência de envio.</div>`;
}
function readWhatsappNumbers() {
  return $$(".whatsapp-number-row").map(row=>({
    id:row.dataset.numberId,
    label:$("[data-number-label]",row).value.trim(),
    number:$("[data-number-phone]",row).value.trim(),
    phoneNumberId:$("[data-number-meta-id]",row).value.trim()
  }));
}
function renderDashboard() {
  const today=todayAppointments(), pending=today.filter(item=>item.status==="pending");
  $("#stat-appointments").textContent=today.length;
  $("#stat-pending").textContent=pending.length;
  const occupied=today.map(item=>{const [hour,minute]=item.time.split(":").map(Number);return [hour*60+minute,hour*60+minute+durationFor(item.type)];});
  let freeSlots=0;for(let start=8*60;start<18*60;start+=30)if(!occupied.some(([from,to])=>start<to&&start+30>from))freeSlots++;
  $("#stat-free").textContent=freeSlots;
  $("#stat-returns").textContent=returnPatients().length;
  $("#dashboard-empty").classList.toggle("hidden",today.length>0);
  $("#dashboard-appointments").innerHTML=today.slice(0,5).map((item,index)=>{
    const patient=patientFor(item.patientId);if(!patient)return "";
    const quickAction=appointmentHasStarted(item)&&item.status!=="no-show"?`<button type="button" class="appointment-quick-action appointment-quick-no-show" data-set-appointment-status="${esc(item.id)}" data-status="no-show">Registrar falta</button>`:item.status==="pending"?`<button type="button" class="appointment-quick-action" data-set-appointment-status="${esc(item.id)}" data-status="confirmed">Confirmar</button>`:"";
    return `<div class="appointment-item"><div class="appointment-time">${esc(item.time)}</div><span class="appointment-track"></span><div class="appointment-person">${avatar(patient.name,index)}<span class="person-copy"><b>${esc(patient.name)}</b><small>${esc(item.type)} · ${durationFor(item.type)} min</small></span></div><div class="appointment-actions"><button type="button" class="status-badge status-${esc(item.status)}" data-edit-appointment="${esc(item.id)}" title="Editar ou reagendar consulta">${appointmentStatusLabel(item.status)}</button>${quickAction}</div></div>`;
  }).join("");
  const returns=returnPatients();
  $("#return-count-pill").textContent=`${returns.length} ${returns.length===1?"pendente":"pendentes"}`;
  $("#dashboard-returns").innerHTML=returns.slice(0,4).map(({patient,days},index)=>`<div class="return-item">${avatar(patient.name,index)}<span class="return-copy"><b>${esc(patient.name)}</b><small>Último exame ${fmtShort(patient.lastExamDate)}</small></span><span class="return-due">${days<0?`${Math.abs(days)}d atrasado`:days===0?"Hoje":`em ${days}d`}</span><button class="return-action" data-send-return="${esc(patient.id)}" title="Convidar para retorno">Convidar</button></div>`).join("")||`<div class="empty-state"><span class="empty-icon">♡</span><b>Sem retornos pendentes</b><span>Todos os pacientes estão em dia.</span></div>`;
  renderWeekChart();
}
function renderWeekChart() {
  const base=new Date();const monday=new Date(base);monday.setDate(base.getDate()-((base.getDay()+6)%7));
  const days=["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"];
  $("#week-chart").innerHTML=days.map((label,index)=>{const date=new Date(monday);date.setDate(monday.getDate()+index);const key=dateKey(date);const count=activeAppointments().filter(item=>item.date===key).length;const height=count?Math.max(14,Math.min(100,count*24)):4;return `<div class="day-bar ${key===todayKey()?"today":""}"><span class="bar-value">${count||""}</span><span class="bar-track"><i class="bar-fill" style="height:${height}%"></i></span><span class="day-label">${label}</span></div>`;}).join("");
}
function renderPatients() {
  const rawSearch=$("#patient-search")?.value||"",search=normalizePatientSearch(rawSearch.trim()),phoneSearch=rawSearch.replace(/\D/g,""),filter=$("#patient-filter")?.value||"all";
  const dueIds=new Set(returnPatients().map(item=>item.patient.id));
  const patients=state.patients.filter(patient=>{
    const nameMatches=normalizePatientSearch(patient.name).includes(search);
    const phoneMatches=phoneSearch&&String(patient.phone||"").replace(/\D/g,"").includes(phoneSearch);
    return (filter==="all"||dueIds.has(patient.id))&&(nameMatches||phoneMatches);
  }).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  $("#patient-result-count").textContent=`${patients.length} ${patients.length===1?"paciente":"pacientes"}`;
  $("#patients-empty").classList.toggle("hidden",patients.length>0);
  $("#patients-table").innerHTML=patients.map((patient,index)=>{const info=returnInfo(patient);return `<tr><td><span class="patient-cell">${avatar(patient.name,index)}<span><b>${esc(patient.name)}</b><small>${patient.birthDate?`Nasc. ${fmtShort(patient.birthDate)}`:"Cadastro ativo"}</small><span class="patient-quick-actions"><button type="button" class="patient-quick-action" data-open-clinical="${esc(patient.id)}" aria-label="Abrir prontuário de ${esc(patient.name)}">Prontuário</button><button type="button" class="patient-quick-action" data-new-appointment-for="${esc(patient.id)}" aria-label="Agendar para ${esc(patient.name)}">Agendar</button></span></span></span></td><td>${esc(patient.phone)}</td><td>${fmtDate(patient.lastExamDate)}</td><td>${esc(patient.correction||"—")}</td><td>${info.due?`<span class="${info.days<0?"due-over":info.days<=30?"due-soon":""}">${fmtDate(info.due)}</span>`:"—"}</td><td><div class="row-actions"><button type="button" class="row-action-button" data-edit-patient="${esc(patient.id)}" aria-label="Editar paciente">Editar</button><button type="button" class="row-action-button row-action-delete" data-delete-patient="${esc(patient.id)}" aria-label="Excluir paciente">Excluir</button></div></td></tr>`;}).join("");
}
function renderReturns() {
  const items=returnPatients();$("#returns-empty").classList.toggle("hidden",items.length>0);
  $("#returns-table").innerHTML=items.map(({patient,days},index)=>`<tr><td><span class="patient-cell">${avatar(patient.name,index)}<span><b>${esc(patient.name)}</b><small>${patient.whatsappConsent?"Consentiu com mensagens":"Sem consentimento WhatsApp"}</small></span></span></td><td>${fmtDate(patient.lastExamDate)}</td><td>${Number(patient.returnMonths||12)} meses</td><td><span class="${days<0?"due-over":"due-soon"}">${days<0?`Vencido há ${Math.abs(days)} dias`:days===0?"Vence hoje":`Em ${days} dias`}</span></td><td>${esc(patient.phone)}</td><td><button class="inline-action" data-send-return="${esc(patient.id)}">Convidar ↗</button></td></tr>`).join("");
}
function mondayOf(date) { const result=new Date(date);result.setDate(result.getDate()-((result.getDay()+6)%7));return result; }
function renderAgenda() {
  const selected=new Date(state.agendaDate),week=state.agendaMode==="week",start=week?mondayOf(selected):new Date(selected),days=week?7:1;
  const end=new Date(start);end.setDate(end.getDate()+days-1);
  const monthOpts={day:"numeric",month:"long",year:"numeric"};
  $("#date-range").textContent=week?`${new Intl.DateTimeFormat("pt-BR",{day:"numeric",month:"short"}).format(start)} – ${new Intl.DateTimeFormat("pt-BR",{day:"numeric",month:"short",year:"numeric"}).format(end)}`:new Intl.DateTimeFormat("pt-BR",monthOpts).format(start);
  const shown=Array.from({length:days},(_,index)=>{const d=new Date(start);d.setDate(start.getDate()+index);return d;});
  const columns=`72px repeat(${days}, minmax(100px, 1fr))`;
  $("#calendar-header").style.gridTemplateColumns=columns;
  $("#calendar-header").innerHTML=`<div></div>${shown.map(day=>`<div class="calendar-day-heading ${dateKey(day)===todayKey()?"selected":""}">${new Intl.DateTimeFormat("pt-BR",{weekday:"short"}).format(day).replace(".","")}<b>${day.getDate()}</b></div>`).join("")}`;
  const periodStart=dateKey(start),periodEnd=dateKey(end),missedCount=state.appointments.filter(item=>item.status==="no-show"&&item.date>=periodStart&&item.date<=periodEnd).length;
  const missedIndicator=$("#agenda-missed-count");missedIndicator.textContent=`${missedCount} ${missedCount===1?"falta":"faltas"} no período`;missedIndicator.classList.toggle("hidden",missedCount===0);
  const hours=Array.from({length:10},(_,i)=>8+i);
  $("#calendar-body").innerHTML=`<div class="calendar-grid"><div class="time-column">${hours.map(hour=>`<div class="time-label">${String(hour).padStart(2,"0")}:00</div>`).join("")}</div>${shown.map(day=>{const key=dateKey(day);return `<div class="day-column ${key===todayKey()?"selected":""}">${hours.map(()=>`<div class="hour-slot"></div>`).join("")}${activeAppointments().filter(item=>item.date===key).map(item=>{const patient=patientFor(item.patientId);if(!patient)return "";const [h,m]=item.time.split(":").map(Number);const top=((h-8)*60+m)/60*64;const height=durationFor(item.type)/60*64;const statusClass=item.status==="pending"?"event-pending":item.status==="no-show"?"event-no-show":"";return `<button class="calendar-event ${statusClass}" style="--event-top:${top}px;--event-height:${height}px" data-edit-appointment="${esc(item.id)}" title="Editar ou reagendar consulta"><b>${esc(item.time)} · ${esc(patient.name)}</b><span>${esc(item.type)} · ${appointmentStatusLabel(item.status)}</span></button>`;}).join("")}</div>`;}).join("")}</div>`;
  $("#calendar-body .calendar-grid").style.gridTemplateColumns=columns;
}
function renderTemplates() {
  const templates=state.templates;
  $("#template-list").innerHTML=templates.map((template,index)=>`<button class="template-choice ${index===state.selectedTemplate?"active":""}" data-template-index="${index}"><span>${index===0?"◷":"♡"}</span><span><b>${esc(template.name)}</b><small>${esc(template.type==="reminder"?"Lembrete de consulta":"Convite de retorno")}</small></span></button>`).join("");
  const selected=templates[state.selectedTemplate];if(!selected)return;
  $("#template-title").textContent=selected.name;$("#template-name").value=selected.name;$("#template-body").value=selected.body;
  renderMessagePanel();
}
function eligibleMessagePatients(template) {
  const consented=state.patients.filter(patient=>patient.whatsappConsent);
  if(template.type==="return")return consented.filter(patient=>returnInfo(patient).days!==null&&returnInfo(patient).days<=30).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  if(template.type==="reminder"){
    const appointmentPatientIds=new Set(activeAppointments().filter(appointment=>appointment.status!=="no-show").map(appointment=>appointment.patientId));
    return consented.filter(patient=>appointmentPatientIds.has(patient.id)).sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
  }
  return [];
}
function renderMessageRecipients() {
  const template=state.templates[state.selectedTemplate],select=$("#message-patient"),current=select.value;
  const patients=template?eligibleMessagePatients(template):[];
  select.innerHTML=`<option value="">Selecione um paciente</option>${patients.map(patient=>`<option value="${esc(patient.id)}">${esc(patient.name)} · ${esc(patient.phone)}</option>`).join("")}`;
  select.disabled=!patients.length;
  if(patients.some(patient=>patient.id===current))select.value=current;
  const hint=$("#message-audience-hint");
  if(!patients.length)hint.textContent=template?.type==="return"?"Não há pacientes com retorno próximo ou vencido e consentimento registrado.":"Não há pacientes autorizados com consulta ativa.";
  else hint.textContent=template?.type==="return"?"Lista limitada a pacientes autorizados com retorno próximo ou vencido.":"Lista limitada a pacientes autorizados com consulta ativa.";
}
function renderMessageAppointments() {
  const template=state.templates[state.selectedTemplate],field=$("#message-appointment-field"),select=$("#message-appointment");
  const isReminder=template?.type==="reminder";
  field.classList.toggle("hidden",!isReminder);
  const patient=patientFor($("#message-patient").value);
  const appointments=isReminder&&patient?activeAppointments().filter(item=>item.patientId===patient.id&&item.status!=="no-show").sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time)):[];
  const current=select.value;
  select.innerHTML=`<option value="">Selecione uma consulta</option>${appointments.map(item=>`<option value="${esc(item.id)}">${fmtDate(item.date)} · ${esc(item.time)} · ${esc(item.type)}</option>`).join("")}`;
  select.disabled=!appointments.length;
  if(appointments.some(item=>item.id===current))select.value=current;
  else if(appointments.length)select.value=appointments[0].id;
}
function messageTemplateDirty() {
  const template=state.templates[state.selectedTemplate];
  return Boolean(template&&($("#template-name").value.trim()!==template.name||$("#template-body").value!==template.body));
}
function updateMessageEditorState() {
  const template=state.templates[state.selectedTemplate],dirty=messageTemplateDirty(),patient=patientFor($("#message-patient").value);
  const appointment=state.appointments.find(item=>item.id===$("#message-appointment").value&&item.patientId===patient?.id&&!["cancelled","no-show"].includes(item.status));
  $("#save-message").textContent=dirty?"Alterações não salvas":"Modelo salvo";
  $("#save-template").disabled=!dirty;
  $("#message-mode").textContent=state.whatsappConfigured?"API oficial":"Revisão manual";
  $("#message-send-hint").textContent=state.whatsappConfigured
    ?"O envio é direto e usa o modelo aprovado na Meta para este tipo de mensagem; a prévia pode diferir do texto aprovado."
    :"O WhatsApp abrirá com o texto salvo para você revisar antes de enviar.";
  $("#send-message").textContent=state.whatsappConfigured?"Enviar pela API oficial":"Abrir WhatsApp para revisar";
  $("#send-message").disabled=dirty||!template||!patient||!patient.whatsappConsent||(template.type==="reminder"&&!appointment);
}
function renderMessagePreview() {
  const template=state.templates[state.selectedTemplate];if(!template)return;
  $("#message-manual-fallback").classList.add("hidden");
  const patient=patientFor($("#message-patient").value);
  const appointment=state.appointments.find(item=>item.id===$("#message-appointment").value&&item.patientId===patient?.id);
  const exampleAppointmentDate=new Date();exampleAppointmentDate.setDate(exampleAppointmentDate.getDate()+7);
  const previewPatient=patient||{name:"Mariana Exemplo",lastExamDate:"2025-06-15"};
  const previewAppointment=appointment||(!patient?{date:dateKey(exampleAppointmentDate),time:"09:00"}:null);
  const replacements={nome:previewPatient.name,data_ultimo_exame:previewPatient.lastExamDate||"não informado",data_consulta:previewAppointment?.date||"",horario_consulta:previewAppointment?.time||""};
  $("#message-preview").textContent=$("#template-body").value.replace(/\{([^}]+)\}/g,(_,key)=>replacements[key]??"");
  $("#message-preview-caption").textContent=patient?`Prévia para ${patient.name}; ainda não enviada.`:"Exemplo fictício — não será enviado.";
  updateMessageEditorState();
}
function renderMessagePanel() {
  renderMessageRecipients();
  renderMessageAppointments();
  $("#message-manual-fallback").classList.add("hidden");
  renderMessagePreview();
}

function setMobileMenu(open) {
  $("#sidebar").classList.toggle("open",open);
  $("#sidebar-backdrop").classList.toggle("open",open);
  document.body.classList.toggle("menu-open",open);
  $("#mobile-menu").setAttribute("aria-expanded",String(open));
  $("#mobile-nav-menu").setAttribute("aria-expanded",String(open));
}
function toggleMobileMenu() { setMobileMenu(!$("#sidebar").classList.contains("open")); }
function showView(name) {
  $$(".view").forEach(view=>view.classList.toggle("active",view.id===`view-${name}`));
  $$(".nav-link").forEach(link=>link.classList.toggle("active",link.dataset.view===name));
  $("#breadcrumb-current").textContent=({dashboard:"Visão geral",patients:"Pacientes",agenda:"Agenda",returns:"Retornos",messages:"Mensagens",settings:"Configurações"})[name]||"Visão geral";
  setMobileMenu(false);
  if(name==="agenda")renderAgenda();if(name==="patients")renderPatients();if(name==="returns")renderReturns();
}
function showPatientTab(name) {
  $$(".patient-tab").forEach(tab=>{const active=tab.dataset.patientTab===name;tab.classList.toggle("active",active);tab.setAttribute("aria-selected",String(active));});
  $$(".patient-tab-panel").forEach(panel=>panel.classList.toggle("active",panel.id===`patient-tab-${name}`));
}
function patientAge(value) {
  const birth=parseDate(value);if(!birth)return "Não informado";
  const today=new Date();let age=today.getFullYear()-birth.getFullYear();
  if(today.getMonth()<birth.getMonth()||(today.getMonth()===birth.getMonth()&&today.getDate()<birth.getDate()))age--;
  return age>=0?`${age} anos`:"Data inválida";
}
function updateClinicalPatientSummary(patient=null) {
  const form=$("#patient-form"),name=form.elements.name.value.trim()||"Paciente novo",birth=form.elements.birthDate.value,phone=form.elements.phone.value;
  const records=patient?.optometryRecords||[];
  $("#clinical-patient-summary").innerHTML=`<div><span>Paciente</span><b>${esc(name)}</b></div><div><span>Nascimento / idade</span><b>${birth?`${fmtDate(birth)} · ${patientAge(birth)}`:"Não informado"}</b></div><div><span>WhatsApp</span><b>${esc(phone||"Não informado")}</b></div><div><span>Prontuários</span><b>${records.length} ${records.length===1?"exame registrado":"exames registrados"}</b></div>`;
  $("#clinical-last-control").value=form.elements.lastExamDate.value?fmtDate(form.elements.lastExamDate.value):"—";
}
function setClinicalRecord(record=null,patient=null) {
  const form=$("#patient-form");
  form.elements.clinicalRecordId.value=record?.id||"";
  for(const field of CLINICAL_FIELDS)form.elements[field].value=record?.[field]??(field==="clinicalDate"?todayKey():"");
  form.elements.patientAcknowledged.checked=Boolean(record?.patientAcknowledged);
  if(!record&&patient?.lastExamDate)form.elements.clinicalDate.value=todayKey();
}
function printClinicalRecord() {
  const form=$("#patient-form"),panel=$("#patient-tab-clinical").cloneNode(true);
  panel.removeAttribute("id");
  panel.querySelector(".clinical-toolbar")?.remove();
  panel.querySelector(".clinical-record-picker")?.remove();
  panel.querySelectorAll("input,textarea,select").forEach(control=>{
    const value=document.createElement("span");
    value.className="clinical-print-value";
    const text=control.type==="checkbox"?(control.checked?"Sim":"Não"):control.tagName==="SELECT"?(control.value?control.selectedOptions[0]?.textContent:""):control.type==="date"&&control.value?fmtDate(control.value):control.value;
    value.textContent=String(text||"—");
    control.replaceWith(value);
  });
  panel.querySelectorAll("[id]").forEach(element=>element.removeAttribute("id"));
  const header=document.createElement("header");
  header.className="clinical-print-header";
  const clinic=document.createElement("p");clinic.textContent=state.settings.clinicName||"Clareza";
  const title=document.createElement("h1");title.textContent="Prontuário optométrico";
  const patient=document.createElement("p");patient.textContent=`Paciente: ${form.elements.name.value.trim()||"Não informado"}`;
  const date=document.createElement("p");date.textContent=`Data do exame: ${form.elements.clinicalDate.value?fmtDate(form.elements.clinicalDate.value):"Não informada"}`;
  header.append(clinic,title,patient,date);
  panel.prepend(header);
  const sheet=$("#clinical-print-sheet");
  sheet.replaceChildren(panel);
  document.body.classList.add("printing-clinical");
  const cleanup=()=>{document.body.classList.remove("printing-clinical");sheet.replaceChildren();};
  window.addEventListener("afterprint",cleanup,{once:true});
  requestAnimationFrame(()=>window.print());
}
function selectClinicalRecord(patient=null,recordId="") {
  const records=(patient?.optometryRecords||[]).slice().sort((a,b)=>b.clinicalDate.localeCompare(a.clinicalDate));
  const select=$("#clinical-record-select");
  select.innerHTML=`<option value="">Novo exame</option>${records.map((record,index)=>`<option value="${esc(record.id)}">Exame ${records.length-index} · ${fmtDate(record.clinicalDate)}</option>`).join("")}`;
  const selectedId=recordId||records[0]?.id||"";
  select.value=selectedId;
  setClinicalRecord(records.find(record=>record.id===selectedId)||null,patient);
}
function openPatient(patient=null,tab="details") {
  const form=$("#patient-form"),correctionSelect=form.elements.correction;
  correctionSelect.querySelectorAll("[data-legacy-correction]").forEach(option=>option.remove());
  form.reset();
  if(patient?.correction==="Óculos de grau"){
    const option=document.createElement("option");
    option.value="Óculos de grau";option.textContent="Óculos de grau (cadastro existente)";option.dataset.legacyCorrection="true";
    correctionSelect.append(option);
  }
  form.elements.id.value=patient?.id||"";
  $("#patient-modal-title").textContent=patient?"Editar paciente":"Novo paciente";
  showPatientTab(tab);
  if(patient)for(const key of ["name","phone","birthDate","lastExamDate","correction","returnMonths","notes","observations","responsible","documentNumber","address"])if(form.elements[key])form.elements[key].value=patient[key]??"";
  form.elements.whatsappConsent.checked=Boolean(patient?.whatsappConsent);
  const history=patient?.examHistory?.length?patient.examHistory:patient?.lastExamDate?[{date:patient.lastExamDate,correction:patient.correction,notes:patient.notes}]:[];
  $("#patient-history").innerHTML=history.length?history.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(entry=>`<div class="history-entry"><b>${fmtDate(entry.date)} · ${esc(entry.correction||"Sem correção")}</b><span>${esc(entry.notes||"Sem anotações clínicas.")}</span></div>`).join(""):`<span class="history-empty">Os exames registrados aparecerão aqui.</span>`;
  selectClinicalRecord(patient);
  updateClinicalPatientSummary(patient);
  $("#patient-modal").showModal();
}
function fillTimeOptions(date,appointmentId="") {
  const select=$("#appointment-form").elements.time, current=select.value;
  const slots=[];for(let minutes=8*60;minutes<18*60;minutes+=15){slots.push(`${String(Math.floor(minutes/60)).padStart(2,"0")}:${String(minutes%60).padStart(2,"0")}`);}
  const type=$("#appointment-form").elements.type.value, duration=durationFor(type);
  const occupied=activeAppointments().filter(item=>item.date===date&&item.id!==appointmentId);
  const available=slots.filter(time=>{const [hour,minute]=time.split(":").map(Number),start=hour*60+minute,end=start+duration;if(end>18*60)return false;return !occupied.some(item=>{const [h,m]=item.time.split(":").map(Number),otherStart=h*60+m,otherEnd=otherStart+durationFor(item.type);return start<otherEnd&&end>otherStart;});});
  select.innerHTML=available.map(time=>`<option value="${time}">${time}</option>`).join("");
  if(current&&available.includes(current))select.value=current;
}
function openAppointment(appointment=null,preselectedPatientId="") {
  const form=$("#appointment-form");form.reset();form.elements.id.value=appointment?.id||"";
  $("#appointment-modal-title").textContent=appointment?"Editar agendamento":"Novo agendamento";
  $("#delete-appointment").classList.toggle("hidden",!appointment);
  form.elements.patientId.innerHTML=state.patients.slice().sort((a,b)=>a.name.localeCompare(b.name,"pt-BR")).map(patient=>`<option value="${esc(patient.id)}">${esc(patient.name)}</option>`).join("");
  form.elements.date.value=appointment?.date||(preselectedPatientId?todayKey():dateKey(state.agendaDate));
  form.elements.type.value=appointment?.type||"Consulta optométrica";
  form.elements.status.value=appointment?.status||"pending";form.elements.notes.value=appointment?.notes||"";
  fillTimeOptions(form.elements.date.value,appointment?.id);
  if(appointment){form.elements.time.innerHTML+=`<option value="${esc(appointment.time)}">${esc(appointment.time)}</option>`;form.elements.time.value=appointment.time;form.elements.patientId.value=appointment.patientId;}
  else if(preselectedPatientId)form.elements.patientId.value=preselectedPatientId;
  $("#appointment-modal").showModal();
}
async function savePatient(event) {
  event.preventDefault();const form=event.currentTarget,data=Object.fromEntries(new FormData(form).entries());
  data.whatsappConsent=form.elements.whatsappConsent.checked;
  data.returnMonths=Number(data.returnMonths||12);
  try{
    const id=data.id,previous=patientFor(id),clinicalRecordId=data.clinicalRecordId;
    const clinicalRecord=Object.fromEntries(CLINICAL_FIELDS.map(field=>[field,form.elements[field].value.trim()]));
    clinicalRecord.patientAcknowledged=form.elements.patientAcknowledged.checked;
    const hasClinicalDetails=CLINICAL_FIELDS.some(field=>field!=="clinicalDate"&&clinicalRecord[field])||clinicalRecord.patientAcknowledged;
    const optometryRecords=[...(previous?.optometryRecords||[])];
    if(clinicalRecordId){
      const recordIndex=optometryRecords.findIndex(record=>record.id===clinicalRecordId);
      if(recordIndex<0)throw new Error("Este exame não está mais no histórico. Reabra o cadastro e tente novamente.");
      clinicalRecord.id=clinicalRecordId;optometryRecords[recordIndex]=clinicalRecord;
    }else if(hasClinicalDetails){
      clinicalRecord.id=crypto.randomUUID();optometryRecords.push(clinicalRecord);
    }
    data.optometryRecords=optometryRecords;
    const examDates=[data.lastExamDate,...optometryRecords.map(record=>record.clinicalDate)].filter(Boolean).sort();
    if(examDates.length)data.lastExamDate=examDates.at(-1);
    data.examHistory=previous?.examHistory?[...previous.examHistory]:[];
    for(const record of optometryRecords){
      const notes=[record.anamnesis,record.conduct].filter(Boolean).join(" · ");
      const entry={date:record.clinicalDate,correction:data.correction,notes};
      const existing=data.examHistory.findIndex(item=>item.date===entry.date);
      if(existing>=0)data.examHistory[existing]=entry;else data.examHistory.push(entry);
    }
    if(data.lastExamDate&&!data.examHistory.some(item=>item.date===data.lastExamDate)){
      data.examHistory.push({date:data.lastExamDate,correction:data.correction,notes:data.notes||""});
    }
    data.examHistory.sort((a,b)=>b.date.localeCompare(a.date));data.examHistory=data.examHistory.slice(0,50);
    delete data.id;delete data.clinicalRecordId;delete data.patientAcknowledged;
    for(const field of CLINICAL_FIELDS)delete data[field];
    await request(id?`/api/patients/${encodeURIComponent(id)}`:"/api/patients",{method:id?"PUT":"POST",body:JSON.stringify(data)});
    await loadState();$("#patient-modal").close();toast(id?"Cadastro atualizado.":"Paciente cadastrado.");
  }
  catch(error){toast(error.message,true);}
}
async function deletePatient(patientId) {
  const patient=patientFor(patientId);if(!patient)return;
  const appointmentCount=state.appointments.filter(item=>item.patientId===patientId).length;
  const related=appointmentCount?` Isso também excluirá ${appointmentCount} agendamento(s) vinculado(s).`:"";
  if(!window.confirm(`Excluir o cadastro de ${patient.name}? O prontuário e o histórico de exames serão removidos.${related} Esta ação não pode ser desfeita.`))return;
  try{
    const result=await request(`/api/patients/${encodeURIComponent(patientId)}`,{method:"DELETE"});
    await loadState();toast(`Paciente excluído.${result.deletedAppointments?` ${result.deletedAppointments} agendamento(s) removido(s).`:""}`);
  }catch(error){toast(error.message,true);}
}
async function saveAppointment(event) {
  event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget).entries());
  try{const id=data.id;delete data.id;const result=await request(id?`/api/appointments/${encodeURIComponent(id)}`:"/api/appointments",{method:id?"PUT":"POST",body:JSON.stringify(data)});await loadState();$("#appointment-modal").close();toast(id?"Agendamento atualizado.":"Horário reservado com sucesso.");}
  catch(error){toast(error.message,true);if(error.message.includes("ocupado"))fillTimeOptions($("#appointment-form").elements.date.value,$("#appointment-form").elements.id.value);}
}
async function setAppointmentStatus(appointmentId,status) {
  const appointment=state.appointments.find(item=>item.id===appointmentId);
  if(!appointment){toast("Agendamento não encontrado. Atualize a agenda.",true);return;}
  if(!["confirmed","no-show"].includes(status)){toast("Status de agendamento inválido.",true);return;}
  try{
    const {id,...data}=appointment;
    await request(`/api/appointments/${encodeURIComponent(id)}`,{method:"PUT",body:JSON.stringify({...data,status})});
    await loadState();
    toast(status==="confirmed"?"Consulta confirmada.":"Falta registrada.");
  }catch(error){toast(error.message,true);}
}
async function deleteAppointment(appointmentId) {
  const appointment=state.appointments.find(item=>item.id===appointmentId);if(!appointment)return;
  const patient=patientFor(appointment.patientId);
  const patientName=patient?.name||"paciente removido";
  if(!window.confirm(`Excluir o agendamento de ${patientName} em ${fmtDate(appointment.date)} às ${appointment.time}? Esta ação não pode ser desfeita.`))return;
  try{
    await request(`/api/appointments/${encodeURIComponent(appointmentId)}`,{method:"DELETE"});
    await loadState();$("#appointment-modal").close();toast("Agendamento excluído.");
  }catch(error){toast(error.message,true);}
}
async function saveSettings(event) {
  event.preventDefault();
  const form=event.currentTarget,settings=Object.fromEntries(new FormData(form).entries());
  settings.whatsappNumbers=readWhatsappNumbers();
  settings.selectedWhatsappNumberId=$('input[name="primaryWhatsappNumber"]:checked',form)?.value||"";
  try {
    const saved=await request("/api/settings",{method:"PUT",body:JSON.stringify(settings)});
    state.settings=saved;renderAll();toast("Configurações salvas.");
  } catch(error) { toast(error.message,true); }
}
function backupStatusKey() { return `clareza.backupLastRequested:${backupAccountId}`; }
function renderBackupStatus() {
  const status=$("#backup-status");
  try{
    const value=localStorage.getItem(backupStatusKey());
    if(!value){
      status.textContent="Nenhum backup foi solicitado neste navegador para esta conta. Baixe um antes de atualizar.";
      status.classList.add("backup-status-warning");status.classList.remove("backup-status-ok");
      return;
    }
    const timestamp=Date.parse(value);
    if(!Number.isFinite(timestamp)){
      status.textContent="Não foi possível verificar a data do último backup. Confira os Downloads e gere outro antes de atualizar.";
      status.classList.add("backup-status-warning");status.classList.remove("backup-status-ok");
      return;
    }
    const formatted=new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short"}).format(timestamp);
    const overdue=Date.now()-timestamp>=BACKUP_REMINDER_MS;
    status.textContent=overdue?`Último backup solicitado em ${formatted}. Baixe um novo antes de atualizar.`:`Último backup solicitado em ${formatted}.`;
    status.classList.toggle("backup-status-warning",overdue);status.classList.toggle("backup-status-ok",!overdue);
  }catch{
    status.textContent="Não foi possível verificar o backup neste navegador. Confira a pasta Downloads antes de atualizar.";
    status.classList.add("backup-status-warning");status.classList.remove("backup-status-ok");
  }
}
async function downloadBackup() {
  try {
    const data=await request("/api/state");
    const backup={format:"clareza-backup-v1",exportedAt:new Date().toISOString(),...data};
    const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:"application/json"}));
    const link=document.createElement("a");
    link.href=url;link.download=`clareza-backup-${todayKey()}.json`;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    try{
      localStorage.setItem(backupStatusKey(),new Date().toISOString());
      renderBackupStatus();
      toast("Download do backup iniciado. Confira se o arquivo foi salvo.");
    }catch{
      const status=$("#backup-status");
      status.textContent="O backup foi gerado, mas não foi possível salvar o lembrete neste navegador. Confira a pasta Downloads.";
      status.classList.add("backup-status-warning");status.classList.remove("backup-status-ok");
      toast("Backup gerado; confira os Downloads. O lembrete não pôde ser salvo.",true);
    }
  } catch(error) { toast(error.message,true); }
}
async function restoreBackup(event) {
  const input=event.currentTarget,file=input.files?.[0];
  if(!file)return;
  try {
    if(file.size>25_000_000)throw new Error("O arquivo de backup deve ter até 25 MB.");
    const backup=JSON.parse(await file.text());
    if(!Array.isArray(backup?.patients)||!Array.isArray(backup?.appointments)||!Array.isArray(backup?.templates))throw new Error("Este arquivo não parece ser um backup Clareza válido.");
    const confirmed=window.confirm(`Restaurar ${backup.patients.length} paciente(s) e ${backup.appointments.length} agendamento(s)? Isso substituirá todos os dados da conta atual.`);
    if(!confirmed)return;
    const result=await request("/api/state/restore",{method:"POST",body:JSON.stringify(backup)});
    await loadState();
    toast(`Backup restaurado: ${result.patients} paciente(s) e ${result.appointments} agendamento(s).`);
  } catch(error) { toast(error.message,true); }
  finally { input.value=""; }
}
async function sendReturn(patientId) {
  const patient=patientFor(patientId);if(!patient)return;
  const popup=window.open("about:blank","_blank");
  try{const result=await request(`/api/messages/return/${encodeURIComponent(patientId)}`,{method:"POST"});if(result.url){if(popup)popup.location.href=result.url;toast("Conversa aberta no WhatsApp. Revise e envie a mensagem.");}else{popup?.close();toast(result.message||"Convite enviado.");}}
  catch(error){popup?.close();toast(error.message,true);}
}
async function sendSelectedMessage() {
  const template=state.templates[state.selectedTemplate],patient=patientFor($("#message-patient").value);
  const appointment=state.appointments.find(item=>item.id===$("#message-appointment").value&&item.patientId===patient?.id&&!["cancelled","no-show"].includes(item.status));
  if(!template||!patient?.whatsappConsent){toast("Selecione um paciente com consentimento para mensagens.",true);return;}
  if(template.type==="reminder"&&!appointment){toast("Selecione uma consulta válida para o lembrete.",true);return;}
  if(state.whatsappConfigured&&!window.confirm(`Enviar o modelo aprovado para ${patient.name} agora?`))return;
  const popup=state.whatsappConfigured?null:window.open("about:blank","_blank");
  const fallback=$("#message-manual-fallback");
  fallback.classList.add("hidden");
  $("#send-message").disabled=true;
  try{
    const result=await request("/api/messages/send",{method:"POST",body:JSON.stringify({patientId:patient.id,templateId:template.id,appointmentId:appointment?.id})});
    if(result.url){
      fallback.href=result.url;fallback.classList.remove("hidden");
      if(popup){popup.location.href=result.url;fallback.classList.add("hidden");toast("WhatsApp aberto. Revise o texto e envie a mensagem.");}
      else toast("O navegador bloqueou a nova janela. Use o link para abrir o WhatsApp.",true);
    }else{popup?.close();toast(result.message||"Mensagem enviada pelo WhatsApp.");}
  }catch(error){popup?.close();toast(error.message,true);}
  finally{updateMessageEditorState();}
}
function contactWa(phone,text) { const number=String(phone||"").replace(/\D/g,"");window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`,"_blank","noopener,noreferrer"); }

document.addEventListener("click",async event=>{
  const target=event.target.closest("button");if(!target)return;
  if(target.dataset.patientTab)showPatientTab(target.dataset.patientTab);
  if(target.id==="new-clinical-record"){const patient=patientFor($("#patient-form").elements.id.value);$("#clinical-record-select").value="";setClinicalRecord(null,patient);}
  if(target.dataset.view)showView(target.dataset.view);
  if(target.dataset.viewTarget)showView(target.dataset.viewTarget);
  if(target.dataset.action==="new-patient")openPatient();
  if(target.dataset.action==="new-appointment"){if(!state.patients.length){toast("Cadastre um paciente antes de agendar.",true);showView("patients");}else openAppointment();}
  if(target.dataset.editPatient){const patient=patientFor(target.dataset.editPatient);if(patient)openPatient(patient);}
  if(target.dataset.openClinical){const patient=patientFor(target.dataset.openClinical);if(patient)openPatient(patient,"clinical");}
  if(target.dataset.newAppointmentFor){const patient=patientFor(target.dataset.newAppointmentFor);if(patient){showView("agenda");openAppointment(null,patient.id);}}
  if(target.dataset.deletePatient)deletePatient(target.dataset.deletePatient);
  if(target.dataset.editAppointment){const appointment=state.appointments.find(item=>item.id===target.dataset.editAppointment);if(appointment)openAppointment(appointment);}
  if(target.dataset.setAppointmentStatus)setAppointmentStatus(target.dataset.setAppointmentStatus,target.dataset.status);
  if(target.id==="delete-appointment")deleteAppointment($("#appointment-form").elements.id.value);
  if(target.dataset.sendReturn)sendReturn(target.dataset.sendReturn);
  if(target.dataset.templateIndex!==undefined){state.selectedTemplate=Number(target.dataset.templateIndex);renderTemplates();}
  if(target.id==="send-message")sendSelectedMessage();
  if(target.dataset.agendaMode){state.agendaMode=target.dataset.agendaMode;$$("[data-agenda-mode]").forEach(button=>button.classList.toggle("active",button===target));renderAgenda();}
  if(target.hasAttribute("data-close"))target.closest("dialog").close();
  if(target.id==="date-today"){state.agendaDate=new Date();renderAgenda();}
  if(target.id==="date-prev"||target.id==="date-next"){const amount=state.agendaMode==="week"?7:1;state.agendaDate.setDate(state.agendaDate.getDate()+(target.id==="date-prev"?-amount:amount));renderAgenda();}
  if(target.id==="send-all-returns"){const eligible=returnPatients().filter(item=>item.patient.whatsappConsent);if(!eligible.length){toast("Nenhum paciente elegível com consentimento para receber mensagens.");return;}if(!state.whatsappConfigured){toast("Sem API conectada: convide cada paciente individualmente e revise a mensagem no WhatsApp.");return;}for(const item of eligible){try{await request(`/api/messages/return/${encodeURIComponent(item.patient.id)}`,{method:"POST"});}catch(error){toast(`Falha ao enviar para ${item.patient.name}: ${error.message}`,true);return;}}await loadState();toast(`Convite enviado para ${eligible.length} paciente(s).`);}
  if(target.id==="save-template"){const template=state.templates[state.selectedTemplate];if(!template)return;try{await request(`/api/templates/${encodeURIComponent(template.id)}`,{method:"PUT",body:JSON.stringify({name:$("#template-name").value,body:$("#template-body").value})});await loadState();toast("Modelo atualizado.");}catch(error){toast(error.message,true);}}
  if(target.id==="add-whatsapp-number"){const numbers=readWhatsappNumbers();if(numbers.length>=10){toast("Você pode cadastrar até 10 números.",true);return;}const selected=$('input[name="primaryWhatsappNumber"]:checked')?.value||numbers[0]?.id||"";const newId=`whatsapp-${Date.now()}-${Math.floor(Math.random()*1_000_000)}`;numbers.push({id:newId,label:`WhatsApp ${numbers.length+1}`,number:"",phoneNumberId:""});renderWhatsappNumbers(numbers,selected||newId);}
  if(target.dataset.removeWhatsapp){const numbers=readWhatsappNumbers().filter(number=>number.id!==target.dataset.removeWhatsapp);const selected=$('input[name="primaryWhatsappNumber"]:checked')?.value;renderWhatsappNumbers(numbers,numbers.some(number=>number.id===selected)?selected:numbers[0]?.id||"");}
  if(target.classList.contains("variable-chip")){const field=$("#template-body"),variable=target.dataset.insert,start=field.selectionStart,end=field.selectionEnd;field.setRangeText(variable,start,end,"end");field.focus();renderMessagePreview();}
});
$("#settings-form").addEventListener("submit",saveSettings);
$("#download-backup").addEventListener("click",downloadBackup);
$("#restore-backup-trigger").addEventListener("click",()=>$("#restore-backup-file").click());
$("#restore-backup-file").addEventListener("change",restoreBackup);
$("#print-clinical-record").addEventListener("click",printClinicalRecord);
$("#patient-form").addEventListener("submit",savePatient);
$("#clinical-record-select").addEventListener("change",event=>{const patient=patientFor($("#patient-form").elements.id.value);setClinicalRecord((patient?.optometryRecords||[]).find(record=>record.id===event.target.value)||null,patient);});
$("#patient-form").addEventListener("input",event=>{if(["name","birthDate","phone","lastExamDate"].includes(event.target.name))updateClinicalPatientSummary(patientFor($("#patient-form").elements.id.value));});
$("#appointment-form").addEventListener("submit",saveAppointment);
$("#patient-search").addEventListener("input",renderPatients);
$("#patient-filter").addEventListener("change",renderPatients);
$("#template-name").addEventListener("input",updateMessageEditorState);
$("#template-body").addEventListener("input",renderMessagePreview);
$("#message-patient").addEventListener("change",()=>{renderMessageAppointments();renderMessagePreview();});
$("#message-appointment").addEventListener("change",renderMessagePreview);
$("#appointment-form").elements.date.addEventListener("change",event=>fillTimeOptions(event.target.value,$("#appointment-form").elements.id.value));
$("#appointment-form").elements.type.addEventListener("change",()=>fillTimeOptions($("#appointment-form").elements.date.value,$("#appointment-form").elements.id.value));
$("#patient-form").elements.phone.addEventListener("input",event=>{const digits=event.target.value.replace(/\D/g,"").slice(0,11);event.target.value=digits.length>10?`(${digits.slice(0,2)}) ${digits.slice(2,7)}-${digits.slice(7)}`:digits.length>6?`(${digits.slice(0,2)}) ${digits.slice(2,6)}-${digits.slice(6)}`:digits.length>2?`(${digits.slice(0,2)}) ${digits.slice(2)}`:digits;});
$("#mobile-menu").addEventListener("click",toggleMobileMenu);
$("#mobile-nav-menu").addEventListener("click",toggleMobileMenu);
$("#sidebar-backdrop").addEventListener("click",()=>setMobileMenu(false));
document.addEventListener("keydown",event=>{if(event.key==="Escape")setMobileMenu(false);});
async function initializeApp() {
  try {
    const session=await request("/api/auth/session");
    if(session.authRequired&&!session.authenticated){$("#auth-screen").classList.remove("hidden");return;}
    backupAccountId=session.accountId||"local";
    renderBackupStatus();
    $("#app-shell").classList.remove("hidden");
    $("#logout-button").classList.toggle("hidden",!session.authRequired);
    await loadState();
  } catch(error) {
    $("#auth-screen").classList.remove("hidden");
    $("#login-error").textContent=`Não foi possível verificar o acesso: ${error.message}`;
  }
}
$("#login-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector("button[type=submit]");
  $("#login-error").textContent="";
  button.disabled=true;
  try {
    await request("/api/auth/login",{method:"POST",body:JSON.stringify({username:form.elements.username.value,password:form.elements.password.value})});
    const session=await request("/api/auth/session");
    backupAccountId=session.accountId||"local";
    renderBackupStatus();
    form.reset();
    $("#auth-screen").classList.add("hidden");
    $("#app-shell").classList.remove("hidden");
    $("#logout-button").classList.remove("hidden");
    await loadState();
  } catch(error) { $("#login-error").textContent=error.message; }
  finally { button.disabled=false; }
});
$("#logout-button").addEventListener("click",async()=>{
  try { await request("/api/auth/logout",{method:"POST"});window.location.reload(); }
  catch(error) { toast(`Não foi possível encerrar a sessão: ${error.message}`,true); }
});
initializeApp();
