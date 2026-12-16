const APP_VERSION = '1.0.0-rc.3';
const BASE = 'https://planzajec.pjwstk.edu.pl';
const LOGIN = BASE + '/Logowanie.aspx';
const LOGOUT = BASE + '/Wylogowanie.aspx';
const PLAN = BASE + '/TwojPlan.aspx';
const ICS = BASE + '/TwojICal.aspx';
const MAX_HTML_CHARS = 4*1024*1024;
const LECTURER_REFRESH_MS = 24*60*60*1000;
const LECTURER_BUDGET_MS = 10*60*1000;
const LECTURER_NAVIGATION_LIMIT = 1040;
const USERNAME_KEY = 'pjatk.username';
const PASSWORD_KEY = 'pjatk.password';
const REMEMBER_KEY = 'pjatk.password.remember';
const REAUTH_KEY = 'pjatk.reauth.required';
const BLOCKED_KEY = 'pjatk.auth.blocked';
const LOGOUT_PENDING_KEY = 'pjatk.logout.pending';
const APPEARANCE_KEY = 'pjatk.appearance';
const PORTAL_BACKOFF_KEY = 'pjatk.portal.backoff';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  'Accept-Language': 'pl,en-US;q=0.9,en;q=0.8'
};
const fm = FileManager.local();
const directory = fm.joinPath(fm.documentsDirectory(), 'PlanPJATK');
const calendarPath = fm.joinPath(directory, 'plan.ics');
const metadataPath = fm.joinPath(directory, 'metadata.json');
const snapshotPath = fm.joinPath(directory, 'snapshot.json');
const snapshotBackupPath = fm.joinPath(directory, 'snapshot.previous.json');
const snapshotTempPath = fm.joinPath(directory, 'snapshot.pending.json');
if (!fm.fileExists(directory)) fm.createDirectory(directory, true);

// PJATK — icon-only view switching and horizontal week swipes.
let syncCancelled = false;
let demoSessionActive = false;
let portalBackoff;
class PortalPaused extends Error {
  constructor(until) {
    const seconds=Math.max(1,Math.ceil((until-Date.now())/1000));
    const wait=seconds<60?seconds+' s':Math.ceil(seconds/60)+' min';
    super('Portal PJATK jest chwilowo niedostępny. Spróbuj ponownie za '+wait);
  }
}
function portalBackoffState(){
  try{
    const saved=Keychain.contains(PORTAL_BACKOFF_KEY)?JSON.parse(Keychain.get(PORTAL_BACKOFF_KEY)):null;
    if(Number.isSafeInteger(saved?.until)&&Number.isInteger(saved.failures)&&saved.failures>=1&&saved.failures<=5&&
      (!portalBackoff||saved.until>portalBackoff.until))portalBackoff=saved;
  }catch(e){/* An unreadable cooldown is treated as absent. */}
  return portalBackoff??={until:0,failures:0};
}
function checkPortalPause(){
  const {until}=portalBackoffState();
  if(until>Date.now())throw new PortalPaused(until);
}
function pausePortal(headers){
  const now=Date.now(), previous=portalBackoffState();
  const failures=now<previous.until+30*60*1000?Math.min(previous.failures+1,5):1;
  const hint=String(Object.entries(headers||{}).find(([name])=>name.toLowerCase()==='retry-after')?.[1]??'').trim();
  const requested=/^\d+$/.test(hint)?Number(hint)*1000:Date.parse(hint)-now;
  const delay=Math.max(Math.min(15*60*1000,60*1000*2**(failures-1)),Number.isNaN(requested)?0:requested);
  const until=Math.min(Number.MAX_SAFE_INTEGER,now+delay+Math.floor(Math.random()*10001));
  portalBackoff={until,failures};
  try{Keychain.set(PORTAL_BACKOFF_KEY,JSON.stringify(portalBackoff));}
  catch(e){console.log('Nie zapisano przerwy po błędzie portalu');}
  return new PortalPaused(until);
}
function checkCancellation() { if (syncCancelled) throw new Error('Synchronizacja anulowana'); }
async function request(url, method = 'GET', headers = {}, body = null, stopRedirect = false) {
  checkCancellation();
  const result = await sendRequest(url, method, headers, body, stopRedirect);
  checkCancellation();
  return result;
}
// Logout uses the same HTTP session after synchronisation has been cancelled.
function isTrustedURL(url){return /^https:\/\/planzajec\.pjwstk\.edu\.pl(?::443)?(?:[/?#]|$)/i.test(String(url));}
async function sendRequest(url, method = 'GET', headers = {}, body = null, stopRedirect = false) {
  if(demoSessionActive)throw new Error('Tryb demo nie łączy się z uczelnią');
  if(!isTrustedURL(url))throw new Error('Niedozwolony adres żądania');
  checkPortalPause();
  const req = new Request(url);
  req.method = method;
  req.timeoutInterval = 20;
  req.headers = {...HEADERS, ...headers};
  if (body !== null) req.body = body;
  let redirectError='', redirects=0;
  req.onRedirect = next => {
    if(stopRedirect)return null;
    if(!isTrustedURL(next.url)){redirectError='Zablokowano przekierowanie poza portal PJATK';return null;}
    if(++redirects>5){redirectError='Przekroczono limit przekierowań';return null;}
    return next;
  };
  let content;
  try{content=await req.loadString();}
  catch(e){
    if(redirectError)throw new Error(redirectError);
    throw pausePortal(req.response?.headers);
  }
  if(redirectError)throw new Error(redirectError);
  if(!isTrustedURL(req.response.url))throw new Error('Niedozwolony adres odpowiedzi');
  const {statusCode:status,headers:responseHeaders}=req.response;
  if(status===429||status===503)throw pausePortal(responseHeaders);
  // loadString has already received the body; this bounds further HTML/AJAX
  // parsing, not network transfer. ICS keeps its separate parser limit.
  if(!/\/TwojICal\.aspx(?:[?#]|$)/i.test(req.response.url)&&content.length>MAX_HTML_CHARS)throw new Error('Odpowiedź HTML przekracza limit '+MAX_HTML_CHARS+' znaków');
  return {content,status,url:req.response.url,headers:responseHeaders||{},cookies:req.response.cookies||[]};
}
function htmlAttributes(tag){
  const attributes=Object.create(null);
  const source=tag.replace(/^<\/?[\w:-]+\b/,'').replace(/\/?\s*>$/,'');
  for(const match of source.matchAll(/([^\s=<>"'`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g))
    attributes[match[1].toLowerCase()]=decodeSubjectHTML(match[2]??match[3]??match[4]??'');
  return attributes;
}
function getFields(html, hiddenOnly = false) {
  const fields=Object.create(null), has=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
  const add=(name,value)=>{if(has(fields,name))fields[name]=[].concat(fields[name],value);else fields[name]=value;};
  for(const input of html.match(/<input\b(?:[^<>"']|"[^"]*"|'[^']*')*>/gi)||[]){
    const a=htmlAttributes(input), type=(a.type||'text').toLowerCase();
    if(!a.name||has(a,'disabled')||(hiddenOnly&&type!=='hidden')||['submit','button','image','reset','file'].includes(type))continue;
    if(['checkbox','radio'].includes(type)&&!has(a,'checked'))continue;
    add(a.name,a.value??(['checkbox','radio'].includes(type)?'on':''));
  }
  if(!hiddenOnly){
    for(const match of html.matchAll(/(<textarea\b(?:[^<>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)<\/textarea\s*>/gi)){
      const a=htmlAttributes(match[1]);if(a.name&&!has(a,'disabled'))add(a.name,decodeSubjectHTML(match[2]));
    }
    for(const match of html.matchAll(/(<select\b(?:[^<>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)<\/select\s*>/gi)){
      const a=htmlAttributes(match[1]);if(!a.name||has(a,'disabled'))continue;
      const options=[...match[2].matchAll(/(<option\b(?:[^<>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)(?=<option\b|<\/option\s*>|$)/gi)]
        .map(m=>({attributes:htmlAttributes(m[1]),text:decodeSubjectHTML(m[2].replace(/<[^>]*>/g,'')).trim()}))
        .filter(o=>!has(o.attributes,'disabled'));
      let selected=options.filter(o=>has(o.attributes,'selected'));
      if(!has(a,'multiple'))selected=selected.length?selected.slice(-1):options.slice(0,1);
      for(const option of selected)add(a.name,option.attributes.value??option.text);
    }
  }
  return fields;
}
function encodeFields(fields) {
  return Object.entries(fields).flatMap(([k,v]) => [].concat(v).map(value=>encodeURIComponent(k)+'='+encodeURIComponent(value))).join('&');
}
let temporaryCredentials=null;
function hasCredentials() { return !!temporaryCredentials || (Keychain.contains(USERNAME_KEY) && Keychain.contains(PASSWORD_KEY)); }
function requiresLogin(){return !hasCredentials()||Keychain.contains(REAUTH_KEY)||Keychain.contains(BLOCKED_KEY);}
async function credentials(allowPrompt, forcePrompt = false) {
  if(!forcePrompt&&temporaryCredentials)return temporaryCredentials;
  if (!forcePrompt && hasCredentials()) return {username:Keychain.get(USERNAME_KEY),password:Keychain.get(PASSWORD_KEY)};
  if (!allowPrompt) throw new Error('Brak zapisanych danych logowania');
  const a = new Alert();
  a.title = 'Logowanie PJATK';
  a.message = forcePrompt ? 'Hasło zostanie zapisane dopiero po poprawnym zalogowaniu' : 'Dane logowania zapisujemy w Keychain aplikacji Scriptable';
  a.addTextField('Login', hasCredentials() ? Keychain.get(USERNAME_KEY) : ''); a.addSecureTextField('Hasło'); a.addAction('Zaloguj'); a.addCancelAction('Anuluj');
  if (await a.presentAlert() === -1) throw new Error('Anulowano logowanie');
  return {username:a.textFieldValue(0),password:a.textFieldValue(1)};
}
function isPlanPage(html) { return html.includes('CalendarICalExportButton') && !html.includes('Login1$Password'); }
function isLoginPage(r) { return r.content.includes('Login1$Password') || String(r.url).includes('Logowanie.aspx'); }
async function login(allowPrompt, supplied = null, strict = false, initialPage = null, onAccountChange = null) {
  const c = supplied || await credentials(allowPrompt);
  if (!c.username.trim() || !c.password) throw new Error('Uzupełnij login i hasło');
  // Reuse a login form already returned by the server after session expiry.
  const reusable = initialPage?.status === 200 &&
    String(initialPage.url).split('?')[0].toLowerCase() === LOGIN.toLowerCase() &&
    initialPage.content.includes('Login1$Password');
  const page = reusable ? initialPage : await request(LOGIN);
  if (page.status !== 200 || !page.content.includes('Login1$Password')) throw new Error('Nie można pobrać formularza logowania');
  const fields = getFields(page.content,true);
  fields['ctl00$ContentPlaceHolder1$Login1$UserName'] = c.username;
  fields['ctl00$ContentPlaceHolder1$Login1$Password'] = c.password;
  fields['ctl00$ContentPlaceHolder1$Login1$LoginButton'] = 'Zaloguj';
  const result = await request(LOGIN,'POST',{'Content-Type':'application/x-www-form-urlencoded',Origin:BASE,Referer:LOGIN},encodeFields(fields),strict);
  if (result.status===200 && isLoginPage(result)) {
    Keychain.set(BLOCKED_KEY,'1');
    throw new Error('Logowanie nie powiodło się');
  }
  if (strict) {
    const location = Object.entries(result.headers).find(([k])=>k.toLowerCase()==='location');
    const target = location ? String(location[1]) : '';
    if (![302,303].includes(result.status) || !/^(?:https:\/\/planzajec\.pjwstk\.edu\.pl)?\/TwojPlan\.aspx(?:\?|$)/i.test(target) || !result.cookies.some(c=>c.name==='.ASPXAUTH' && c.value)) {
      if (result.status===200 && isLoginPage(result)) Keychain.set(BLOCKED_KEY,'1');
      throw new Error('Nie potwierdzono nowego logowania');
    }
  }
  // A normal login may already have followed the redirect to the plan.
  // Strict login still requires the separate authenticated GET.
  const plan = !strict && result.status === 200 &&
    String(result.url).split('?')[0].toLowerCase() === PLAN.toLowerCase() &&
    isPlanPage(result.content) ? result : await request(PLAN);
  if (plan.status !== 200 || !isPlanPage(plan.content)) {
    if (isLoginPage(plan)) Keychain.set(BLOCKED_KEY,'1');
    throw new Error('Logowanie nie powiodło się');
  }
  checkCancellation();
  // Verify authentication before discarding anything. A same-account retry
  // keeps its complete snapshot until synchronize() commits a valid replacement.
  const previousOwner=Keychain.contains(USERNAME_KEY)?Keychain.get(USERNAME_KEY):null;
  if(previousOwner!==c.username){
    // Hide the previous account before committing another identity, including
    // when deleting an old snapshot or writing credentials fails partway through.
    if(onAccountChange)await onAccountChange();
    checkCancellation();clearCache();
  }
  Keychain.set(USERNAME_KEY,c.username);
  if(c.remember===false){
    Keychain.set(REMEMBER_KEY,'0');
    temporaryCredentials={username:c.username,password:c.password,remember:false};
    if(Keychain.contains(PASSWORD_KEY))Keychain.remove(PASSWORD_KEY);
  }else{Keychain.set(PASSWORD_KEY,c.password);if(Keychain.contains(REMEMBER_KEY))Keychain.remove(REMEMBER_KEY);temporaryCredentials=null;}
  for (const key of [REAUTH_KEY,BLOCKED_KEY]) if(Keychain.contains(key)) Keychain.remove(key);
  return plan.content;
}
async function getAuthenticatedPlan(allowPrompt) {
  if (Keychain.contains(LOGOUT_PENDING_KEY)) throw new Error('Dokończ wylogowanie z serwera w ustawieniach');
  if (Keychain.contains(BLOCKED_KEY)) throw new Error('Zaloguj się ponownie, aby odświeżyć plan');
  if (!hasCredentials() || Keychain.contains(REAUTH_KEY)) {
    if (!allowPrompt && !hasCredentials()) throw new Error('Zaloguj się w ustawieniach');
    return login(allowPrompt,null,true);
  }
  const plan = await request(PLAN);
  if (plan.status === 200 && isPlanPage(plan.content)) return plan.content;
  if (isLoginPage(plan)) return login(allowPrompt,null,false,plan);
  throw new Error('Nie udało się pobrać strony planu');
}
// Read the student-specific subject list from the authenticated plan HTML.
function decodeSubjectHTML(value) {
  const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—'};
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(entity,key)=>{
    if(key[0]==='#') {
      const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
      return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):entity;
    }
    return Object.prototype.hasOwnProperty.call(named,key.toLowerCase())?named[key.toLowerCase()]:entity;
  });
}
function extractSubjectNames(html) {
  const id='ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_PrzedmiotyStudentaListBox';
  const opening=new RegExp('<div\\b[^>]*\\bid\\s*=\\s*["\\\']'+id+'["\\\'][^>]*>','i').exec(html);
  const names=Object.create(null);
  if(!opening)return names;
  const start=opening.index+opening[0].length;
  const tags=/<\/?div\b[^>]*>/gi;tags.lastIndex=start;
  let depth=1, tag, end=-1;
  while((tag=tags.exec(html))){
    depth+=tag[0][1]==='/'?-1:1;
    if(depth===0){end=tag.index;break;}
  }
  if(end<0)return names;
  const ambiguous=new Set();
  for(const item of html.slice(start,end).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi)){
    const text=decodeSubjectHTML(item[1].replace(/<[^>]*>/g,'')).replace(/\s+/g,' ').trim();
    const m=text.match(/^([\p{L}\p{N}_.-]+)\s+-\s+(.+)$/u);
    if(!m)continue;
    const code=m[1], name=m[2].replace(/\s*\((?:wykład|ćwiczenia|laboratorium|seminarium|lektorat|projekt|warsztaty|internet\s*-\s*wykład)\)\s*$/i,'').trim();
    if(!name||ambiguous.has(code))continue;
    if(Object.prototype.hasOwnProperty.call(names,code)&&names[code]!==name){delete names[code];ambiguous.add(code);continue;}
    names[code]=name;
  }
  return names;
}
function applySubjectNames(events,names) {
  if(!names||typeof names!=='object')return events;
  for(const event of events){
    if(Object.prototype.hasOwnProperty.call(names,event.subject)&&typeof names[event.subject]==='string'&&names[event.subject].trim())event.fullName=names[event.subject];
  }
  return events;
}
async function downloadCalendar(allowPrompt, initialHTML = null) {
  let html = initialHTML || await getAuthenticatedPlan(allowPrompt);
  for (let attempt=0;attempt<2;attempt++) {
    const fields = getFields(html);
    const prefix = 'ctl00$ContentPlaceHolder1$';
    const button = prefix+'DedykowanyPlanStudenta$CalendarICalExportButton';
    Object.assign(fields,{'__EVENTTARGET':'','__EVENTARGUMENT':'','__ASYNCPOST':'true',RadAJAXControlID:'ctl00_ContentPlaceHolder1_RadAjaxManager1','ctl00$RadScriptManager1':prefix+prefix+'RodzajPlanuMultiPagePanel|'+button,[button]:'Eksportuj do iCalendar'});
    const result = await request(PLAN,'POST',{
      Accept:'*/*','Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','Cache-Control':'no-cache',Pragma:'no-cache',Origin:BASE,Referer:PLAN,'Sec-Fetch-Dest':'empty','Sec-Fetch-Mode':'cors','Sec-Fetch-Site':'same-origin','X-MicrosoftAjax':'Delta=true','X-Requested-With':'XMLHttpRequest'
    },encodeFields(fields));
    if (attempt===0 && (isLoginPage(result) || /pageRedirect\|\|[^|]*Logowanie\.aspx/i.test(result.content))) { html=await login(allowPrompt,null,false,result); continue; }
    if (result.status!==200 || !result.content.includes('pageRedirect||%2fTwojICal.aspx|')) throw new Error('Nie udało się przygotować eksportu');
    const r=await request(ICS,'GET',{Referer:PLAN});
    if (attempt===0 && isLoginPage(r)) {html=await login(allowPrompt,null,false,r);continue;}
    const calendar=r.content.trim();
    if(r.status!==200 || !calendar.startsWith('BEGIN:VCALENDAR') || !calendar.endsWith('END:VCALENDAR')) throw new Error('Niepoprawny plik kalendarza');
    return {calendar,subjectNames:extractSubjectNames(html),lecturerPlanHTML:html};
  }
  throw new Error('Sesja wygasła podczas eksportu');
}
const zoneFormatters=new Map();
function parseDate(value,zone=null){
  if(typeof value!=='string'||!/^\d{8}T\d{6}Z?$/.test(value))throw new Error('Niepoprawna data ICS');
  const utc=value.endsWith('Z');
  if(utc&&zone)throw new Error('Data UTC nie może mieć TZID');
  if(!utc&&!zone)throw new Error('Data ICS bez określonej strefy czasowej');
  const parts=[+value.slice(0,4),+value.slice(4,6),+value.slice(6,8),+value.slice(9,11),+value.slice(11,13),+value.slice(13,15)];
  const [year,month,day,hour,minute,second]=parts, date=new Date(0);
  date.setUTCFullYear(year,month-1,day);date.setUTCHours(hour,minute,second,0);
  if(year<1||date.getUTCFullYear()!==year||date.getUTCMonth()+1!==month||date.getUTCDate()!==day||date.getUTCHours()!==hour||date.getUTCMinutes()!==minute||date.getUTCSeconds()!==second)throw new Error('Niepoprawna data ICS');
  if(utc)return date;
  if(!zoneFormatters.has(zone)){
    if(zoneFormatters.size>=32)throw new Error('Zbyt wiele stref czasowych ICS');
    try{zoneFormatters.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));}
    catch(e){throw new Error('Nieobsługiwana strefa czasowa ICS');}
  }
  const formatter=zoneFormatters.get(zone);
  const localParts=timestamp=>{
    const p=formatter.formatToParts(new Date(timestamp)), get=type=>Number(p.find(x=>x.type===type).value);
    return [get('year'),get('month'),get('day'),get('hour'),get('minute'),get('second')];
  };
  const matches=[];
  // Sample both sides of a possible daylight-saving transition. Ambiguous
  // wall times select the first occurrence; nonexistent times are rejected.
  for(const hours of [-36,0,36]){
    const sample=date.getTime()+hours*3600000, p=localParts(sample), wall=new Date(0);
    wall.setUTCFullYear(p[0],p[1]-1,p[2]);wall.setUTCHours(p[3],p[4],p[5],0);
    const candidate=date.getTime()-(wall.getTime()-sample);
    if(localParts(candidate).every((n,i)=>n===parts[i]))matches.push(candidate);
  }
  if(!matches.length)throw new Error('Nieistniejąca godzina lokalna ICS');
  return new Date(Math.min(...matches));
}
function calendarProperty(line){
  let quoted=false, colon=-1;
  for(let i=0;i<line.length;i++){if(line[i]==='"')quoted=!quoted;else if(line[i]===':'&&!quoted){colon=i;break;}}
  if(colon<1||quoted)throw new Error('Niepoprawna linia ICS');
  const tokens=line.slice(0,colon).match(/(?:[^;"\s]|"[^"]*")+/g)||[];
  const name=tokens.shift()?.toUpperCase(), params=Object.create(null);
  if(!name||!/^[A-Z0-9-]+$/.test(name))throw new Error('Niepoprawna właściwość ICS');
  for(const token of tokens){
    const index=token.indexOf('=');if(index<1)throw new Error('Niepoprawny parametr ICS');
    const key=token.slice(0,index).toUpperCase();
    if(Object.prototype.hasOwnProperty.call(params,key))throw new Error('Powtórzony parametr ICS');
    params[key]=token.slice(index+1).replace(/^"([\s\S]*)"$/,'$1');
  }
  return {name,params,value:line.slice(colon+1)};
}
function calendarText(value){return value.replace(/\\([\\,;nN])/g,(_,character)=>/[nN]/.test(character)?'\n':character);}
function parseCalendar(ics){
  try{return parseCalendarData(ics);}catch(error){error.code='ICS_IMPORT';throw error;}
}
function parseCalendarData(ics){
  if(typeof ics!=='string'||ics.length>8*1024*1024)throw new Error('Niepoprawny rozmiar kalendarza');
  const lines=ics.trim().replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'').split('\n');
  if(lines[0]!=='BEGIN:VCALENDAR'||lines[lines.length-1]!=='END:VCALENDAR')throw new Error('Niepoprawny kalendarz');
  const events=[], stack=[], ids=new Set();let fields=null, ended=false;
  function finishEvent(){
    if(!fields.UID||!fields.UID.value.trim()||!fields.DTSTART||!fields.DTEND)throw new Error('Niekompletne wydarzenie ICS');
    for(const key of ['RRULE','RDATE','EXDATE','RECURRENCE-ID','EXRULE','DURATION'])if(fields[key])throw new Error('Nieobsługiwana właściwość wydarzenia ICS: '+key);
    for(const key of ['DTSTART','DTEND'])if(fields[key].params.VALUE&&fields[key].params.VALUE.toUpperCase()!=='DATE-TIME')throw new Error('Nieobsługiwane wydarzenie całodniowe ICS');
    const id=calendarText(fields.UID.value), summary=calendarText(fields.SUMMARY?.value||'');
    const start=parseDate(fields.DTSTART.value,fields.DTSTART.params.TZID),end=parseDate(fields.DTEND.value,fields.DTEND.params.TZID);
    if(end<=start||ids.has(id))throw new Error('Niepoprawne lub powtórzone wydarzenie ICS');
    ids.add(id);
    if(fields.STATUS?.value.toUpperCase()==='CANCELLED')return;
    const match=summary.match(/^(\S+)\s+(.+?)\s+s\.\s*(.+)$/);
    events.push({id,subject:match?match[1]:summary,type:match?match[2]:'',room:match?match[3]:'',start,end});
    if(events.length>10000)throw new Error('Zbyt wiele wydarzeń ICS');
  }
  for(const line of lines){
    if(!line)continue;
    if(ended)throw new Error('Dane po końcu kalendarza');
    const property=calendarProperty(line), name=property.name;
    if(name==='BEGIN'){
      const component=property.value.toUpperCase();
      if(!/^[A-Z0-9-]+$/.test(component)||stack.length>=8)throw new Error('Niepoprawna struktura ICS');
      if(!stack.length&&component!=='VCALENDAR'||stack.length&&component==='VCALENDAR')throw new Error('Niepoprawne zagnieżdżenie kalendarza');
      if(component==='VEVENT'){
        if(stack.length!==1||fields)throw new Error('Niepoprawne zagnieżdżenie wydarzenia');
        fields=Object.create(null);
      }
      stack.push(component);continue;
    }
    if(name==='END'){
      if(!stack.length||stack.pop()!==property.value.toUpperCase())throw new Error('Niedomknięta struktura ICS');
      if(property.value.toUpperCase()==='VEVENT'){finishEvent();fields=null;}
      if(!stack.length)ended=true;
      continue;
    }
    if(!stack.length)throw new Error('Dane poza kalendarzem');
    if(stack[stack.length-1]==='VEVENT'){
      if(Object.prototype.hasOwnProperty.call(fields,name)&&['UID','DTSTART','DTEND','SUMMARY','STATUS','RRULE','RDATE','EXDATE','RECURRENCE-ID','EXRULE','DURATION'].includes(name))throw new Error('Powtórzona właściwość wydarzenia ICS: '+name);
      fields[name]=property;
    }
  }
  if(stack.length||!ended||fields)throw new Error('Niedomknięty kalendarz');
  return events.sort((a,b)=>a.start-b.start);
}
function eventFingerprint(event) {
  return JSON.stringify([event.subject,event.type,event.room,new Date(event.start).toISOString(),new Date(event.end).toISOString()]);
}
function isSubjectCode(code){
  return /^\S+$/.test(code);
}
function eventsBySubjectCode(events){
  const groups=new Map();
  for(const event of events){
    if(!isSubjectCode(event.subject))continue;
    if(!groups.has(event.subject))groups.set(event.subject,[]);
    groups.get(event.subject).push(event);
  }
  return groups;
}
function migrateLecturers(events,records){
  const names=Object.create(null), ambiguous=new Set();
  for(const event of events){
    const code=event.subject, record=records?.[event.id];
    if(!isSubjectCode(code)||ambiguous.has(code)||typeof record?.lecturer!=='string'||
      !Number.isFinite(record.fetchedAt)||record.fetchedAt<=0||record.fingerprint!==eventFingerprint(event))continue;
    const name=record.lecturer.trim();
    if(!name)continue;
    if(names[code]&&names[code]!==name){
      delete names[code];ambiguous.add(code);
    }else names[code]=name;
  }
  return names;
}
function applyLecturers(events,names){
  for(const event of events){
    const name=names[event.subject];
    if(typeof name==='string'&&name.trim())event.lecturer=name;
  }
}
function detailLabel(html,suffix){
  const match=new RegExp('<span\\b[^>]*\\bid="[^"]*_'+suffix+'"[^>]*>([\\s\\S]*?)<\\/span>','i').exec(html);
  return match?decodeSubjectHTML(match[1].replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim():null;
}
const warsawDateFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'});
const lecturerTimeFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function parseLecturer(html,event){
  if(!html.includes('|updatePanel|ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_RadToolTipManager1RTMPanel|'))throw new Error('Brak panelu szczegółów');
  const normalize=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
  if(detailLabel(html,'KodPrzedmiotuLabel')!==event.subject || detailLabel(html,'DataZajecLabel')!==warsawDateFormatter.format(new Date(event.start)) || detailLabel(html,'GodzRozpLabel')!==lecturerTimeFormatter.format(new Date(event.start)) || detailLabel(html,'GodzZakonLabel')!==lecturerTimeFormatter.format(new Date(event.end)) || normalize(detailLabel(html,'TypZajecLabel'))!==normalize(event.type) || normalize(detailLabel(html,'SalaLabel'))!==normalize(event.room))throw new Error('Szczegóły nie odpowiadają wydarzeniu');
  const lecturer=detailLabel(html,'DydaktycyLabel');
  if(lecturer===null)throw new Error('Brak pola dydaktyków');
  return lecturer;
}
function lecturerFields(html){
  const fields=getFields(html);
  // Telerik fills this hidden field in the browser from the combined script URL.
  if(!fields.RadScriptManager1_TSM){
    const scripts=[];
    for(const tag of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)){
      const src=decodeSubjectHTML(tag[1]);
      const m=src.match(/[?&]_TSM_CombinedScripts_=([^&#]*)/i);
      if(!m||!/[?&]_TSM_HiddenField_=RadScriptManager1_TSM(?:&|$)/i.test(src))continue;
      try{const value=decodeURIComponent(m[1].replace(/\+/g,' '));if(value&&!scripts.includes(value))scripts.push(value);}catch(e){}
    }
    if(scripts.length===1)fields.RadScriptManager1_TSM=scripts[0];
  }
  // Reconstruct Telerik client state required for server postbacks. Keep the
  // confirmed defaults and adapt date values to the current form.
  const browserStates = {"ctl00_ContentPlaceHolder1_RodzajPlanuTabStrip_ClientState":{"selectedIndexes":["0"],"logEntries":[],"scrollState":{}},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_PlanZajecRadScheduler_ClientState":{"scrollTop":0,"scrollLeft":0,"isDirty":false},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_CurrentSemesterRadButton_ClientState":{"text":"Aktualny semestr","value":"","checked":true,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_SelectedWeekRadButton_ClientState":{"text":"Wybrany tydzień","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_SelectedWeekRadComboBox_ClientState":{"logEntries":null,"value":"2518","text":"[Warszawa] W-wa siatka egzaminacyjna i niedydaktyczna  (tydzien 1)","enabled":false,"checkedIndices":[],"checkedItemsTextOverflows":false},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_SelectedDateRadButton_ClientState":{"text":"Wybrany dzień","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_SelectedDateRadDatePicker_dateInput_ClientState":{"enabled":false,"emptyMessage":"","validationText":"2026-12-06-00-00-00","valueAsString":"2026-12-06-00-00-00","minDateStr":"1980-01-01-00-00-00","maxDateStr":"2099-12-31-00-00-00","lastSetTextBoxValue":"06.12.2026"},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_DateRangeRadButton_ClientState":{"text":"Zakres dat","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_DateRangeFromRadDatePicker_dateInput_ClientState":{"enabled":false,"emptyMessage":"","validationText":"2026-12-06-00-00-00","valueAsString":"2026-12-06-00-00-00","minDateStr":"1980-01-01-00-00-00","maxDateStr":"2099-12-31-00-00-00","lastSetTextBoxValue":"06.12.2026"},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_DateRangeToRadDatePicker_dateInput_ClientState":{"enabled":false,"emptyMessage":"","validationText":"2026-12-06-00-00-00","valueAsString":"2026-12-06-00-00-00","minDateStr":"1980-01-01-00-00-00","maxDateStr":"2099-12-31-00-00-00","lastSetTextBoxValue":"06.12.2026"},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_ZajeteSaleButton_ClientState":{"text":"Zajęte","value":"","checked":true,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_WszystkieSaleButton_ClientState":{"text":"Wszystkie","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_CalendarICalExportButton_ClientState":{"text":"Eksportuj do iCalendar","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_GrupyStudentaListBox_ClientState":{"isEnabled":true,"logEntries":[],"selectedIndices":[],"checkedIndices":[],"scrollPosition":0},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_PrzedmiotyStudentaListBox_ClientState":{"isEnabled":true,"logEntries":[],"selectedIndices":[],"checkedIndices":[],"scrollPosition":0},"ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_RealizacjeNieplanowe_ClientState":{"isEnabled":true,"logEntries":[],"selectedIndices":[],"checkedIndices":[],"scrollPosition":0},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_OdpZaPrzedmiotyCheckBox_ClientState":{"text":"Pokaż plan ze względu na odpowiedzialność za przedmioty","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_CurrentSemesterRadButton_ClientState":{"text":"Aktualny semestr","value":"","checked":true,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_SelectedWeekRadButton_ClientState":{"text":"Wybrany tydzień","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_SelectedWeekRadComboBox_ClientState":{"logEntries":null,"value":"2518","text":"[Warszawa] W-wa siatka egzaminacyjna i niedydaktyczna  (tydzien 1)","enabled":false,"checkedIndices":[],"checkedItemsTextOverflows":false},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_SelectedDateRadButton_ClientState":{"text":"Wybrany dzień","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_SelectedDateRadDatePicker_dateInput_ClientState":{"enabled":false,"emptyMessage":"","validationText":"2026-12-06-00-00-00","valueAsString":"2026-12-06-00-00-00","minDateStr":"1980-01-01-00-00-00","maxDateStr":"2099-12-31-00-00-00","lastSetTextBoxValue":"06.12.2026"},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_DateRangeRadButton_ClientState":{"text":"Zakres dat","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_DateRangeFromRadDatePicker_dateInput_ClientState":{"enabled":false,"emptyMessage":"","validationText":"2026-12-06-00-00-00","valueAsString":"2026-12-06-00-00-00","minDateStr":"1980-01-01-00-00-00","maxDateStr":"2099-12-31-00-00-00","lastSetTextBoxValue":"06.12.2026"},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_DateRangeToRadDatePicker_dateInput_ClientState":{"enabled":false,"emptyMessage":"","validationText":"2026-12-06-00-00-00","valueAsString":"2026-12-06-00-00-00","minDateStr":"1980-01-01-00-00-00","maxDateStr":"2099-12-31-00-00-00","lastSetTextBoxValue":"06.12.2026"},"ctl00_ContentPlaceHolder1_DedykowanyPlanDydaktyk_CalendarICalExportButton_ClientState":{"text":"Eksportuj do iCalendar","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_PlanDydaktyka_PlanZajecRadScheduler_ClientState":{"scrollTop":0,"scrollLeft":0,"isDirty":false},"ctl00_ContentPlaceHolder1_PlanStudenta_Filtr1Button_ClientState":{"text":"Wybierz filtr","value":"","checked":true,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_PlanStudenta_Filtr2Button_ClientState":{"text":"Wybierz filtr","value":"","checked":false,"target":"","navigateUrl":"","commandName":"","commandArgument":"","autoPostBack":true,"selectedToggleStateIndex":0,"validationGroup":null,"readOnly":false,"primary":false,"enabled":true},"ctl00_ContentPlaceHolder1_PlanStudenta_PlanZajecRadScheduler_ClientState":{"scrollTop":0,"scrollLeft":0,"isDirty":false}};
  for(const [key,state] of Object.entries(browserStates)){
    if(!Object.prototype.hasOwnProperty.call(fields,key)||fields[key])continue;
    if(key.endsWith('_dateInput_ClientState')){
      const picker=key.replace(/_dateInput_ClientState$/,'');
      const name=picker.replace(/_/g,'$');
      const iso=fields[name], display=fields[name+'$dateInput'];
      if(!/^\d{4}-\d{2}-\d{2}$/.test(iso||'')||!display)continue;
      state.validationText=state.valueAsString=iso+'-00-00-00';
      state.lastSetTextBoxValue=display;
    }
    if(key.endsWith('SelectedWeekRadComboBox_ClientState')){
      const name=key.replace(/_ClientState$/,'').replace(/_/g,'$');
      // Do not guess a selection ID if the current label differs from the capture.
      if(fields[name]!==state.text)continue;
    }
    fields[key]=JSON.stringify(state);
  }
  const prefix='ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_PlanZajecRadScheduler_';
  const targets=[...html.matchAll(new RegExp('id="('+prefix+'\\d+_\\d+)"','gi'))].map(m=>m[1]);
  const target=targets.find(id=>id===prefix+'3_0')||targets[0]||null;
  if(!fields.__VIEWSTATE||!fields.__EVENTVALIDATION)return null;
  const panel='ctl00$ContentPlaceHolder1$DedykowanyPlanStudenta$RadToolTipManager1RTMPanel';
  Object.assign(fields,{'ctl00$RadScriptManager1':panel+'|'+panel,__EVENTTARGET:panel,__EVENTARGUMENT:'undefined',__ASYNCPOST:'true'});
  return {fields,target};
}
// Telerik scheduler navigation and appointment details.
const STUDENT_PREFIX='ctl00$ContentPlaceHolder1$DedykowanyPlanStudenta$';
const SCHEDULER=STUDENT_PREFIX+'PlanZajecRadScheduler';
const SCHEDULER_ID=SCHEDULER.replace(/\$/g,'_');
const NAV_PANEL='ctl00$ContentPlaceHolder1$'+STUDENT_PREFIX+'AjaxPanel1Panel';
const TOOLTIP_PANEL=STUDENT_PREFIX+'RadToolTipManager1RTMPanel';
const TOOLTIP_STATE=STUDENT_PREFIX.replace(/\$/g,'_')+'RadToolTipManager1_ClientState';
const AJAX_HEADERS={'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8',Origin:BASE,Referer:PLAN,'X-MicrosoftAjax':'Delta=true','X-Requested-With':'XMLHttpRequest'};
function weekKey(iso){
  const d=new Date(iso+'T12:00:00Z');
  if(!Number.isFinite(d.getTime()))throw new Error('Nieprawidłowa data kalendarza');
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,10);
}
function schedulerWeek(fields){
  const date=JSON.parse(fields[SCHEDULER_ID+'_SelectedDateCalendar_SD']||'[]')[0];
  if(!Array.isArray(date)||date.length!==3)throw new Error('Brak daty kalendarza');
  return weekKey(date.map((v,i)=>String(v).padStart(i===0?4:2,'0')).join('-'));
}
function readDelta(text){
  const records=[]; let pos=0;
  while(pos<text.length){
    const end=text.indexOf('|',pos), typeEnd=text.indexOf('|',end+1), idEnd=text.indexOf('|',typeEnd+1);
    if(end<0||typeEnd<0||idEnd<0||!/^\d+$/.test(text.slice(pos,end)))throw new Error('Nieprawidłowa odpowiedź AJAX');
    const length=Number(text.slice(pos,end)), start=idEnd+1, stop=start+length;
    if(text[stop]!=='|')throw new Error('Nieprawidłowa długość odpowiedzi AJAX');
    records.push({type:text.slice(end+1,typeEnd),id:text.slice(typeEnd+1,idEnd),value:text.slice(start,stop)});
    pos=stop+1;
  }
  return records;
}
function applyNavigation(prepared,records){
  const panel=records.find(r=>r.type==='updatePanel'&&r.id===NAV_PANEL.replace(/\$/g,'_'));
  if(!panel)throw new Error('Brak panelu nawigacji');
  for(const key of ['__VIEWSTATE','__EVENTVALIDATION'])if(!records.some(r=>r.type==='hiddenField'&&r.id===key&&r.value))throw new Error('Brak '+key);
  // Keep the initialized browser-equivalent state outside the updated panel.
  for(const r of records)if(r.type==='hiddenField')prepared.fields[r.id]=r.value;
  const inputs=getFields(panel.value);
  for(const suffix of ['_SD','_AD']){
    const key=SCHEDULER_ID+'_SelectedDateCalendar'+suffix;
    if(!Object.prototype.hasOwnProperty.call(inputs,key))throw new Error('Brak daty '+suffix);
    prepared.fields[key]=decodeSubjectHTML(inputs[key]);
  }
  const targets=[...panel.value.matchAll(new RegExp('id="('+SCHEDULER_ID+'_\\d+_\\d+)"','gi'))].map(m=>m[1]);
  prepared.target=targets.find(id=>id===SCHEDULER_ID+'_3_0')||targets[0]||null;
  return schedulerWeek(prepared.fields);
}
async function navigateWeek(prepared,direction,send=request){
  const fields={...prepared.fields};
  Object.assign(fields,{'ctl00$RadScriptManager1':NAV_PANEL+'|'+SCHEDULER,__EVENTTARGET:SCHEDULER,__EVENTARGUMENT:JSON.stringify({Command:direction>0?'NavigateToNextPeriod':'NavigateToPreviousPeriod'}),__ASYNCPOST:'true',[TOOLTIP_STATE]:''});
  delete fields.RadAJAXControlID;
  const body=encodeFields(fields)+'&RadAJAXControlID='+encodeURIComponent('ctl00_ContentPlaceHolder1_RadAjaxManager1')+'&RadAJAXControlID='+encodeURIComponent('ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_AjaxPanel1');
  const r=await send(PLAN,'POST',AJAX_HEADERS,body);
  if(r.status!==200||isLoginPage(r))throw new Error('Nawigacja HTTP '+r.status);
  const records=readDelta(r.content);
  if(records.some(x=>x.type==='pageRedirect'||x.type==='error'))throw new Error('Serwer odrzucił zmianę tygodnia');
  return applyNavigation(prepared,records);
}
async function enrichLecturers(data,onProgress,priorityDay=()=>null,paused=()=>false,stillEnabled=null){
  const verification=data.metadata.lecturerVerification;
  if(!verification?.pendingCodes?.length)return;
  const owner=data.metadata.subjectNamesOwner;
  let stopped=false;
  const running=()=>!stopped&&!paused()&&!syncCancelled&&!requiresLogin()&&!Keychain.contains(LOGOUT_PENDING_KEY)&&
    Keychain.contains(USERNAME_KEY)&&Keychain.get(USERNAME_KEY)===owner;
  if(!running())return;
  async function checkLecturerRequest(){
    if(stillEnabled&&running()&&!(await stillEnabled()))stopped=true;
  }
  async function send(url,method,headers,body){
    await checkLecturerRequest();
    if(!running())throw new Error('Zatrzymano pobieranie prowadzących');
    const response=await request(url,method,headers,body,true);
    await checkLecturerRequest();
    return response;
  }
  const deadline=Date.now()+LECTURER_BUDGET_MS;
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
  const groups=eventsBySubjectCode(data.events);
  const pending=new Set(verification.pendingCodes), weeks=new Map(), weeksByCode=new Map();
  for(const code of pending){
    const candidateWeeks=new Set();
    for(const event of groups.get(code)||[]){
      if(!/^\d+@plan\.pjwstk\.edu\.pl$/.test(event.id))continue;
      const date=day.format(event.start), week=weekKey(date);
      if(!weeks.has(week))weeks.set(week,new Map());
      const candidates=weeks.get(week);
      if(!candidates.has(code))candidates.set(code,[]);
      candidates.get(code).push({event,date});
      candidateWeeks.add(week);
    }
    weeksByCode.set(code,candidateWeeks);
  }
  if(!weeks.size)return;

  let prepared, currentWeek, reusingForm=false;
  if(data.lecturerPlanHTML)try{
    const form=lecturerFields(data.lecturerPlanHTML);
    if(form?.target){
      currentWeek=schedulerWeek(form.fields);
      if(weeks.has(currentWeek)){
        prepared=form;
        reusingForm=true;
      }
    }
  }catch(e){/* Load a fresh form if the export form has no usable scheduler state. */}
  delete data.lecturerPlanHTML;
  async function loadFreshForm(){
    if(!running()||Date.now()>=deadline)return false;
    const freshPlan=await send(PLAN);
    if(!running()||Date.now()>=deadline)return false;
    if(freshPlan.status!==200||!isPlanPage(freshPlan.content))throw new Error('Nie można pobrać formularza szczegółów');
    prepared=lecturerFields(freshPlan.content);
    if(!prepared)throw new Error('Brak formularza szczegółów');
    currentWeek=schedulerWeek(prepared.fields);
    return true;
  }
  try{
    if(!prepared&&!(await loadFreshForm()))return;
  }catch(e){
    if(running())throw e;
    return;
  }
  let consecutiveErrors=0, navigations=0, detailRequests=0;
  let publications=Promise.resolve();
  function publish(updates){
    const remaining=[...pending];
    publications=publications.then(async()=>{
      if(running())await onProgress(data,updates,remaining);
    }).catch(()=>{console.log('Nie można odświeżyć szczegółów w interfejsie');});
  }
  function nextWeek(){
    if(weeks.has(currentWeek))return currentWeek;
    const selected=priorityDay();
    const preferred=selected?weekKey(selected):null;
    const current=Date.parse(currentWeek);
    const distance=week=>Math.abs(Date.parse(week)-current);
    return [...weeks.keys()].sort((a,b)=>distance(a)-distance(b)||
      Number(b===preferred)-Number(a===preferred)||a.localeCompare(b))[0];
  }
  function removeCandidate(code){
    for(const week of weeksByCode.get(code)){
      const candidates=weeks.get(week);
      if(!candidates)continue;
      candidates.delete(code);
      if(!candidates.size)weeks.delete(week);
    }
  }
  try{
    while(weeks.size&&running()&&Date.now()<deadline){
      const targetWeek=nextWeek();
      if(targetWeek!==currentWeek){
        const direction=currentWeek<targetWeek?1:-1;
        if(navigations>=LECTURER_NAVIGATION_LIMIT)throw new Error('Przekroczono limit nawigacji');
        navigations++;
        const next=await navigateWeek(prepared,direction,send);
        if(direction>0?(next<=currentWeek||next>targetWeek):(next>=currentWeek||next<targetWeek))
          throw new Error('Kalendarz nie przesunął się w oczekiwanym kierunku');
        currentWeek=next;
        continue;
      }
      const candidates=weeks.get(currentWeek);
      if(!prepared.target){
        weeks.delete(currentWeek);
        continue;
      }
      const selected=priorityDay();
      const code=[...candidates.keys()].find(key=>selected&&candidates.get(key).some(item=>item.date===selected))||
        candidates.keys().next().value;
      const options=candidates.get(code);
      const {event}=options.find(item=>item.date===selected)||options[0];
      let response, lecturer;
      try{
        const fields={...prepared.fields};
        Object.assign(fields,{'ctl00$RadScriptManager1':TOOLTIP_PANEL+'|'+TOOLTIP_PANEL,__EVENTTARGET:TOOLTIP_PANEL,__EVENTARGUMENT:'undefined',__ASYNCPOST:'true',[TOOLTIP_STATE]:JSON.stringify({AjaxTargetControl:prepared.target,Value:event.id.split('@')[0]})});
        delete fields.RadAJAXControlID;
        detailRequests++;
        response=await send(PLAN,'POST',AJAX_HEADERS,encodeFields(fields));
        if(!running())return;
        if(response.status!==200||isLoginPage(response))throw new Error('HTTP '+response.status);
        if(response.content.includes('|pageRedirect|')||response.content.includes('|error|'))throw new Error('Serwer odrzucił szczegóły AJAX');
        lecturer=parseLecturer(response.content,event);
        reusingForm=false;
        consecutiveErrors=0;
      }catch(e){
        if(!running())return;
        if(e instanceof PortalPaused)throw e;
        if(reusingForm&&response){
          reusingForm=false;
          console.log('Dydaktycy: ponawiam z nowym formularzem');
          if(await loadFreshForm())continue;
          return;
        }
        removeCandidate(code);
        console.log('Dydaktycy: błąd szczegółów: '+e.message);
        if(++consecutiveErrors>=2)return;
        continue;
      }
      removeCandidate(code);
      if(!lecturer)continue;
      pending.delete(code);
      const lecturerByCode=Object.assign(Object.create(null),data.metadata.lecturerByCode,{[code]:lecturer});
      const lecturerVerification=pending.size
        ? {completedAt:verification.completedAt,pendingCodes:[...pending]}
        : {completedAt:Date.now(),pendingCodes:null};
      const metadata={...data.metadata,lecturerByCode,lecturerVerification};
      saveCache({...data,metadata});
      data.metadata=metadata;

      const updates=[];
      for(const lesson of groups.get(code)){
        if(lesson.lecturer===lecturer)continue;
        lesson.lecturer=lecturer;
        updates.push({id:lesson.id,lecturer,start:lesson.start.toISOString(),end:lesson.end.toISOString()});
      }
      publish(updates);
    }
  }catch(e){
    if(running())throw e;
  }finally{
    await publications;
    if(detailRequests||navigations)console.log('Dydaktycy: szczegóły '+detailRequests+', nawigacja '+navigations);
  }
}
function readMetadata(){
  try {return JSON.parse(fm.readString(metadataPath));} catch(e) {return null;}
}
function cachedEvents(record,owner){
  const metadata=record?.metadata;
  if(!metadata||metadata.subjectNamesOwner!==owner)throw new Error('Niepoprawny właściciel lokalnego planu');
  const events=parseCalendar(record.calendar);
  if(metadata.eventCount!==events.length||typeof metadata.lastSync!=='string'||!Number.isFinite(Date.parse(metadata.lastSync)))throw new Error('Niepoprawne metadane planu');
  return events;
}
function loadLecturerNames(data){
  const {events,metadata}=data;
  const legacy=metadata.lecturers;
  metadata.lecturerByCode=metadata.lecturerByCode&&typeof metadata.lecturerByCode==='object'
    ? Object.assign(Object.create(null),metadata.lecturerByCode) : migrateLecturers(events,legacy);
  applyLecturers(events,metadata.lecturerByCode);
  if(legacy&&typeof legacy==='object'){
    delete metadata.lecturers;
    if(Object.keys(legacy).length){
      try{saveCache(data);}catch(e){console.log('Nie zapisano migracji prowadzących: '+e.message);}
    }
  }
}
function loadCache() {
  // Local offline access belongs to the saved owner, not to the portal session.
  // Explicit logout still blocks reads immediately and removes the owner/files.
  if(!Keychain.contains(USERNAME_KEY)||Keychain.contains(LOGOUT_PENDING_KEY))return null;
  const owner=Keychain.get(USERNAME_KEY);
  for(const path of [snapshotPath,snapshotBackupPath,calendarPath]){
    if(!fm.fileExists(path))continue;
    try{
      const record=path===calendarPath?{calendar:fm.readString(path),metadata:readMetadata()}:JSON.parse(fm.readString(path));
      const metadata=record.metadata;
      const events=cachedEvents(record,owner);
      const data={events,metadata,calendar:record.calendar};
      applySubjectNames(events,metadata.subjectNames);
      loadLecturerNames(data);
      return data;
    }catch(e){console.log('Błąd odczytu lokalnego planu; sprawdzam kopię');}
  }
  return null;
}
function saveCache(data){
  if(demoSessionActive)throw new Error('Nie można zapisać przykładowego planu');
  checkCancellation();
  if(Keychain.contains(LOGOUT_PENDING_KEY)||!Keychain.contains(USERNAME_KEY)||
    data.metadata.subjectNamesOwner!==Keychain.get(USERNAME_KEY))throw new Error('Zmieniono właściciela planu');
  const content=JSON.stringify({calendar:data.calendar,metadata:data.metadata});
  if(typeof data.calendar!=='string')throw new Error('Brak kalendarza do zapisu');
  let moved=false;
  try{
    fm.writeString(snapshotTempPath,content);
    if(fm.readString(snapshotTempPath)!==content)throw new Error('Niepełny zapis lokalnego planu');
    // Both files contain the whole snapshot. A restart between these moves
    // recovers the previous complete plan instead of mixing ICS and metadata.
    if(fm.fileExists(snapshotPath)){
      // Do not replace a usable recovery copy with a corrupt primary file.
      let usable=false;
      try{cachedEvents(JSON.parse(fm.readString(snapshotPath)),data.metadata.subjectNamesOwner);usable=true;}catch(e){}
      if(usable){
        // Scriptable on iOS may reject move() when the destination exists.
        // Keep the valid primary until the occupied backup has been removed.
        if(fm.fileExists(snapshotBackupPath))fm.remove(snapshotBackupPath);
        fm.move(snapshotPath,snapshotBackupPath);moved=true;
      }else{
        // The staged snapshot is already verified; preserve any usable backup.
        fm.remove(snapshotPath);
      }
    }
    fm.move(snapshotTempPath,snapshotPath);
  }catch(e){
    if(moved&&!fm.fileExists(snapshotPath)&&fm.fileExists(snapshotBackupPath))try{fm.move(snapshotBackupPath,snapshotPath);}catch(rollback){console.log('Błąd przywracania poprzedniego planu; kopia zapasowa pozostaje');}
    throw e;
  }finally{if(fm.fileExists(snapshotTempPath))fm.remove(snapshotTempPath);}
  // Migration from v3.4.4 happens only after the new complete snapshot exists.
  for(const path of [calendarPath,metadataPath])if(fm.fileExists(path))try{fm.remove(path);}catch(e){console.log('Nie usunięto starej kopii planu');}
}
function planLecturerVerification(events,previousCache,force){
  const now=Date.now();
  const previous=previousCache?.metadata.lecturerVerification;
  const completedAt=Number.isFinite(previous?.completedAt)&&previous.completedAt<=now?previous.completedAt:null;
  const previousPending=Array.isArray(previous?.pendingCodes)?new Set(previous.pendingCodes):null;
  const codes=[...eventsBySubjectCode(events).keys()];
  const known=previousCache?.metadata.lecturerByCode||Object.create(null);
  const oldCodes=previousPending?eventsBySubjectCode(previousCache.events):null;
  if(!force&&!previousPending&&completedAt!==null&&now-completedAt<LECTURER_REFRESH_MS){
    const missing=codes.filter(code=>!known[code]);
    return {completedAt,pendingCodes:missing.length?missing:null};
  }
  const pendingCodes=force||!previousPending?codes:codes.filter(code=>previousPending.has(code)||!oldCodes.has(code)||!known[code]);
  return pendingCodes.length?{completedAt,pendingCodes}:{completedAt:now,pendingCodes:null};
}
async function synchronize(allowPrompt, initialHTML = null, verifyAllLecturers = false) {
  const {calendar,subjectNames,lecturerPlanHTML}=await downloadCalendar(allowPrompt,initialHTML);
  checkCancellation();
  const events=parseCalendar(calendar);
  // Validate the previous snapshot before replacing it or reusing its details.
  const owner=Keychain.get(USERNAME_KEY);
  const previousCache=loadCache(),previous=previousCache?.metadata;
  if(!events.length&&previousCache?.events.length)throw new Error('Pusty eksport ICS. Zachowano poprzedni plan. Jeśli plan ma być pusty, wyloguj się i zaloguj ponownie.');
  const sameOwner=previous?.subjectNamesOwner===owner;
  const names=!Object.keys(subjectNames).length&&sameOwner
    ? previous.subjectNames||subjectNames : subjectNames;
  applySubjectNames(events,names);
  const lecturerByCode=sameOwner?previous.lecturerByCode:Object.create(null);
  const lecturerVerification=planLecturerVerification(events,previousCache,verifyAllLecturers);
  applyLecturers(events,lecturerByCode);
  const metadata={lecturerByCode,lecturerVerification,lastSync:new Date().toISOString(),eventCount:events.length,subjectNames:names,subjectNamesOwner:owner};
  const data={events,metadata,calendar,lecturerPlanHTML};saveCache(data);
  return data;
}
function createDemoPlan(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=type=>parts.find(value=>value.type===type).value;
  const anchor=new Date(part('year')+'-'+part('month')+'-'+part('day')+'T12:00:00Z');
  const subjects={
    ASD:{fullName:'Algorytmy i struktury danych',type:'wykład',lecturer:'Bitamoto Ada'},
    PAM:{fullName:'Programowanie aplikacji mobilnych',type:'ćwiczenia',lecturer:'Ramenowicz Marek'},
    SMG:{fullName:'Silniki i mechanika gier',type:'wykład',lecturer:'Kitsuniewska Iga'},
    TPP:{fullName:'Typografia i projektowanie publikacji',type:'ćwiczenia',lecturer:'Matchała Olek'},
    MA3D:{fullName:'Modelowanie i animacja 3D',type:'ćwiczenia',lecturer:'Origamińska Nina'},
    PI:{fullName:'Projektowanie interfejsów',type:'wykład',lecturer:'Origamińska Nina'},
    JAP5:{fullName:'Język japoński 5',type:'ćwiczenia',lecturer:'Kanjiński Kamil'},
    KWJ:{fullName:'Kultura współczesnej Japonii',type:'wykład',lecturer:'Sakurańska Ewa'},
    HSJ:{fullName:'Historia sztuki japońskiej',type:'wykład',lecturer:'Sakurańska Ewa'},
    PIO:{fullName:'Projektowanie interaktywnej opowieści',type:'ćwiczenia',lecturer:'Matchała Olek'}
  };
  const times=[['081500','094500'],['100000','113000'],['121500','134500'],['140000','153000']];
  const schedules=[
    ['ASD','PAM','SMG'],
    ['ASD','JAP5','PI','MA3D'],
    ['TPP','MA3D','PIO'],
    ['KWJ','JAP5','HSJ','PIO'],
    ['JAP5','TPP']
  ];
  const events=[];
  for(let index=0;index<schedules.length;index++){
    const date=new Date(anchor);date.setUTCDate(date.getUTCDate()+index-1);
    const key=date.toISOString().slice(0,10),stamp=key.replace(/-/g,'');
    for(let slot=0;slot<schedules[index].length;slot++){
      const subject=schedules[index][slot],details=subjects[subject];
      events.push({id:'demo-'+key+'-'+slot,subject,...details,
        room:details.type==='wykład'?'A101':'B204',
        start:parseDate(stamp+'T'+times[slot][0],'Europe/Warsaw'),
        end:parseDate(stamp+'T'+times[slot][1],'Europe/Warsaw')});
    }
  }
  // An in-memory view model only: no owner, session, ICS or synchronisation metadata.
  return {events,metadata:null};
}
function safeJSON(data) {return JSON.stringify(data).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');}
const APPEARANCE_COLOR_KEYS=['lecture','exercise','break','current','interface','background','lectureBackground','exerciseBackground','buttonBackground','calendarBackground'];
const APPEARANCE_SKINS=[
 {id:'papier',name:'Origami',japanese:'折り紙',reading:'おりがみ',surface:'#fffcf5',text:'#272b32',secondary:'#62615b',accentButtons:true,breakBackground:'#f0e5cc',previousColors:{background:'#f5f1e8',interface:'#315f9a',lecture:'#315f9a',exercise:'#387256',break:'#aa6b29',current:'#a66020',lectureBackground:'#e6edf7',exerciseBackground:'#e3efe5',buttonBackground:'#ede7db',calendarBackground:'#fffcf6'},colors:{background:'#f4efe4',interface:'#a83d36',lecture:'#355c7d',exercise:'#456c55',break:'#966b2d',current:'#a83d36',lectureBackground:'#e6edf2',exerciseBackground:'#e8eedf',buttonBackground:'#e9e0d3',calendarBackground:'#fffcf5'}},
 {id:'sakura',name:'Sakura',japanese:'桜',reading:'さくら',surface:'#fffafc',text:'#392c39',secondary:'#76616e',colors:{background:'#f8eef1',interface:'#8d3a64',lecture:'#91476e',exercise:'#566c9a',break:'#a46e31',current:'#7f477b',lectureBackground:'#f4dfe9',exerciseBackground:'#e6eaf6',buttonBackground:'#f0e0e7',calendarBackground:'#fffafc'}},
 {id:'matcha',name:'Matcha',japanese:'抹茶',reading:'まっちゃ',surface:'#fbfdf7',text:'#29372d',secondary:'#5c6b5e',colors:{background:'#eef3e8',interface:'#3b6546',lecture:'#47724a',exercise:'#367779',break:'#a0752c',current:'#866224',lectureBackground:'#e1ecd5',exerciseBackground:'#daece5',buttonBackground:'#e0ead8',calendarBackground:'#fbfdf7'}},
 {id:'zmierzch',name:'Zmierzch',japanese:'黄昏',reading:'たそがれ',surface:'#30283f',text:'#f3ecfa',secondary:'#c2b2ce',colors:{background:'#211c30',interface:'#d1abf4',lecture:'#c9abef',exercise:'#8fcac4',break:'#e5b68f',current:'#e9a3be',lectureBackground:'#382c4c',exerciseBackground:'#273d42',buttonBackground:'#40334f',calendarBackground:'#30283f'}},
 {id:'grafit',name:'Kitsune',japanese:'狐',reading:'きつね',surface:'#202a35',text:'#f0eadf',secondary:'#b9b2a5',accentButtons:true,breakBackground:'#332e24',previousColors:{background:'#151719',interface:'#f1c16d',lecture:'#9db8e4',exercise:'#9bc8af',break:'#c9b38b',current:'#f1c16d',lectureBackground:'#29323d',exerciseBackground:'#27382f',buttonBackground:'#30353b',calendarBackground:'#23262a'},colors:{background:'#141a21',interface:'#e7826d',lecture:'#93b4d3',exercise:'#a6c3a6',break:'#d6b87d',current:'#e7826d',lectureBackground:'#253442',exerciseBackground:'#29382f',buttonBackground:'#303b48',calendarBackground:'#202a35'}},
 {id:'jednorozec',name:'Landrynka',surface:'#ffe3f2',text:'#3d073e',secondary:'#71224f',colors:{background:'#ff5db1',interface:'#6200ea',lecture:'#7100ff',exercise:'#8c004d',break:'#3e00c8',current:'#5300e8',lectureBackground:'#dfff00',exerciseBackground:'#ff8d55',buttonBackground:'#ffd0e9',calendarBackground:'#ffe3f2'}}
];
function skinIcon(id){
 const paths={
  papier:"<g fill=\"currentColor\" stroke=\"none\" fill-rule=\"evenodd\"><path d=\"M2 15.03L2.04 15.03 2.13 14.76 2.22 14.72 2.22 14.63 2.31 14.58 2.36 14.4 2.45 14.36 2.45 14.27 2.54 14.22 2.58 14.04 2.67 14 2.72 13.82 2.9 13.64 2.94 13.46 3.12 13.28 3.12 13.19 3.26 13.06 3.3 12.88 3.39 12.83 3.44 12.65 3.62 12.47 3.66 12.29 3.84 12.11 3.89 11.93 3.98 11.89 4.02 11.71 4.11 11.66 4.16 11.48 4.25 11.44 4.29 11.26 4.47 11.08 4.61 10.76 4.97 10.49 5.6 10.49 5.6 10.54 6.31 10.58 6.31 10.63 6.67 10.63 6.67 10.67 7.03 10.67 7.03 10.72 8.25 10.81 8.25 10.85 8.47 10.9 8.65 11.08 8.65 11.17 8.74 11.21 8.79 11.44 8.83 11.44 8.83 11.53 8.88 11.53 9.06 11.98 9.1 11.98 9.1 12.11 9.24 12.25 9.24 12.38 9.28 12.38 9.87 13.64 9.91 13.64 9.91 13.78 9.96 13.78 9.96 13.87 10 13.87 10.27 14.49 10.31 14.49 10.31 14.63 10.36 14.63 10.54 15.08 10.58 15.08 10.58 15.21 10.81 15.57 10.67 13.64 10.63 13.64 10.49 11.71 10.45 11.71 10.45 11.17 10.4 11.17 10.4 10.67 10.36 10.67 10.36 10.18 10.31 10.18 10.27 9.24 10.22 9.24 10.04 6.9 10 6.9 10 6.4 9.96 6.4 9.96 5.87 10.09 5.73 10.09 5.64 10.18 5.64 10.22 5.55 10.67 5.55 11.62 6.49 11.62 6.58 12.65 7.57 12.65 7.66 13.42 8.38 13.42 8.47 13.96 8.97 13.96 9.06 14.49 9.55 14.49 9.64 15.08 10.18 15.08 10.27 16.29 11.48 16.29 11.57 17.73 13.01 17.73 13.1 17.82 13.1 18.63 12.29 18.72 12.29 19.17 11.8 19.26 11.8 19.66 11.35 19.75 11.35 20.2 10.85 20.29 10.85 20.7 10.4 20.79 10.4 21.15 10 21.24 10 21.69 9.51 21.78 9.51 22.22 9.01 22.31 9.01 22.58 8.7 22.67 8.7 23.08 8.25 23.17 8.25 23.44 7.93 23.53 7.93 23.8 7.62 23.89 7.62 24.2 7.26 24.29 7.26 24.52 6.99 24.61 6.99 25.15 6.45 25.24 6.45 25.42 6.22 25.51 6.22 25.69 6 25.78 6 25.96 5.78 26.04 5.78 26.27 5.55 26.49 5.51 26.49 5.46 26.81 5.46 26.81 5.51 27.03 5.55 27.21 5.73 27.21 5.82 27.3 5.91 27.3 6.27 27.26 6.27 27.21 6.58 27.17 6.58 27.12 6.85 27.08 6.85 26.94 7.48 26.9 7.48 26.85 7.75 26.81 7.75 26.81 7.93 26.76 7.93 26.72 8.25 26.67 8.25 26.63 8.52 26.58 8.52 26.58 8.7 26.54 8.7 26.49 8.97 26.45 8.97 26.45 9.1 26.4 9.1 26.4 9.28 26.36 9.28 26.31 9.55 26.27 9.55 26.27 9.73 26.22 9.73 26.18 10 26.13 10 26.13 10.18 26.09 10.18 26.04 10.49 26 10.49 25.96 10.76 25.91 10.76 25.91 10.94 25.87 10.94 25.82 11.21 25.78 11.21 25.78 11.39 25.73 11.39 25.69 11.66 25.64 11.66 25.64 11.84 25.6 11.84 25.55 12.11 25.51 12.11 25.51 12.29 25.46 12.29 25.42 12.56 25.37 12.56 25.37 12.74 25.33 12.74 25.28 13.01 25.24 13.01 25.24 13.19 25.19 13.19 25.15 13.46 25.1 13.46 25.1 13.64 25.06 13.64 25.01 13.91 24.97 13.91 24.97 14.09 24.92 14.09 24.88 14.4 24.83 14.4 24.79 14.67 24.74 14.67 24.74 14.85 24.7 14.85 24.65 15.12 24.61 15.12 24.61 15.3 24.52 15.44 24.52 15.62 24.47 15.62 24.43 15.93 24.38 15.93 24.34 16.2 24.29 16.2 24.29 16.38 24.2 16.52 24.2 16.7 24.16 16.7 24.11 17.01 24.07 17.01 24.02 17.28 23.98 17.28 23.98 17.46 23.93 17.46 23.93 17.64 23.84 17.78 23.8 18.04 24.2 17.96 24.29 17.87 24.92 17.69 25.01 17.6 25.42 17.51 25.51 17.42 26.13 17.24 26.22 17.15 26.49 17.1 26.58 17.01 26.99 16.92 26.99 16.88 27.35 16.79 27.44 16.7 27.98 16.56 28.07 16.47 28.61 16.34 28.7 16.25 28.97 16.2 28.97 16.16 29.24 16.11 29.33 16.02 29.51 16.02 29.51 15.98 29.82 16.02 29.96 16.16 30 16.61 28.29 18.31 28.2 18.31 27.26 19.3 27.17 19.3 26 20.52 25.91 20.52 24.83 21.64 24.74 21.64 22.67 23.71 22.36 23.8 22.27 23.89 22.13 23.89 22.04 23.98 21.91 23.98 21.82 24.07 21.69 24.07 21.6 24.16 21.46 24.16 21.28 24.29 21.15 24.29 20.97 24.43 20.61 24.52 20.61 24.56 20.29 24.65 20.2 24.74 20.07 24.74 19.89 24.88 19.57 24.97 19.57 25.01 19.21 25.1 19.03 25.24 18.9 25.24 18.72 25.37 18.58 25.37 18.4 25.51 18.27 25.51 18.09 25.64 17.96 25.64 17.78 25.78 17.64 25.78 17.46 25.91 17.33 25.91 17.06 26.09 16.92 26.09 16.74 26.22 16.61 26.22 16.61 26.27 16.29 26.36 16.2 26.45 16.07 26.45 15.98 26.54 15.53 26.54 15.53 26.49 15.39 26.49 15.12 26.31 14.99 26.31 14.99 26.27 14.76 26.22 14.67 26.13 14.54 26.13 14.36 26 14.22 26 14.04 25.87 13.91 25.87 13.73 25.73 13.6 25.73 13.42 25.6 13.28 25.6 13.28 25.55 13.06 25.51 12.88 25.37 12.74 25.37 12.74 25.33 12.52 25.28 12.34 25.15 12.2 25.15 12.02 25.01 11.89 25.01 11.89 24.97 11.66 24.92 11.48 24.79 11.35 24.79 11.35 24.74 11.12 24.7 10.94 24.56 10.81 24.56 10.63 24.43 10.49 24.43 10.31 24.29 10.18 24.29 9.91 24.11 9.55 24.02 9.37 23.89 9.1 23.84 8.79 23.57 8.56 22.81 8.52 22.81 8.47 22.49 8.38 22.36 8.38 22.18 8.34 22.18 8.29 21.91 8.25 21.91 8.25 21.78 8.2 21.78 8.2 21.6 8.16 21.6 8.11 21.33 8.07 21.33 8.02 21.06 7.98 21.06 7.84 20.43 7.8 20.43 7.75 20.16 7.71 20.16 7.66 19.89 7.62 19.89 7.62 19.71 7.57 19.71 7.53 19.44 7.48 19.44 7.44 19.17 7.39 19.17 7.26 18.54 7.21 18.54 7.17 18.27 7.12 18.27 7.12 18.13 7.08 18.13 7.08 17.96 7.03 17.96 6.99 17.69 6.94 17.69 6.9 17.42 6.85 17.42 6.85 17.24 6.81 17.24 6.76 16.97 6.72 16.97 6.72 16.83 6.67 16.83 6.63 16.56 6.58 16.56 6.58 16.38 6.54 16.38 6.31 15.57 6.22 15.44 6.18 15.17 6.13 15.17 6.09 14.9 6.04 14.9 5.96 14.45 5.78 14.45 5.69 14.54 5.42 14.58 5.24 14.72 4.97 14.76 4.79 14.9 4.52 14.94 4.52 14.99 4.29 15.03 4.2 15.12 4.07 15.12 3.98 15.21 3.71 15.26 3.62 15.35 3.48 15.35 3.39 15.44 3.26 15.44 3.17 15.53 2.94 15.57 2.94 15.62 2.81 15.62 2.72 15.71 2.36 15.71 2.36 15.66 2.18 15.62 2 15.35ZM4.02 13.82L4.02 13.91 4.11 13.91 4.2 13.82 4.43 13.78 4.43 13.73 4.56 13.73 4.65 13.64 4.92 13.6 5.01 13.51 5.15 13.51 5.24 13.42 5.37 13.42 5.46 13.33 5.6 13.33 5.69 13.24 5.82 13.24 5.91 13.15 6.04 13.15 6.13 13.06 6.36 13.01 6.72 12.65 6.81 12.65 6.94 12.47 7.03 12.47 7.21 12.25 7.3 12.25 7.44 12.07 7.53 12.07 7.62 11.93 5.46 11.66 5.37 11.89 5.28 11.93 5.28 12.02 5.1 12.2 5.1 12.29 5.01 12.34 4.92 12.56 4.83 12.61 4.83 12.7 4.74 12.74 4.74 12.83 4.56 13.01 4.56 13.1 4.47 13.15 4.38 13.37 4.29 13.42 4.29 13.51 4.2 13.55 4.11 13.78ZM7.03 13.87L7.12 14.18 7.17 14.18 7.17 14.31 7.21 14.31 7.21 14.45 7.26 14.45 7.26 14.63 7.3 14.63 7.35 14.9 7.39 14.9 7.39 15.03 7.44 15.03 7.48 15.3 7.53 15.3 7.53 15.44 7.57 15.44 7.57 15.57 7.62 15.57 7.62 15.71 7.66 15.71 7.66 15.84 7.71 15.84 7.71 15.98 7.75 15.98 7.75 16.11 7.8 16.11 7.89 16.56 7.93 16.56 7.98 16.83 8.02 16.83 8.07 17.1 8.11 17.1 8.11 17.28 8.16 17.28 8.2 17.55 8.29 17.69 8.29 17.87 8.34 17.87 8.38 18.13 8.43 18.13 8.43 18.27 8.47 18.27 8.52 18.54 8.56 18.54 8.56 18.72 8.61 18.72 8.65 18.99 8.74 19.12 8.74 19.3 8.79 19.3 8.83 19.57 8.88 19.57 8.88 19.71 8.92 19.71 8.97 19.98 9.01 19.98 9.01 20.16 9.06 20.16 9.1 20.43 9.15 20.43 9.19 20.7 9.24 20.7 9.24 20.88 9.28 20.88 9.33 21.15 9.37 21.15 9.42 21.42 9.46 21.42 9.46 21.6 9.51 21.6 9.51 21.73 9.6 21.73 9.73 21.6 9.73 21.51 9.96 21.33 9.96 21.24 10.13 21.1 10.13 21.01 10.36 20.83 10.36 20.74 10.58 20.56 10.58 20.47 10.81 20.29 10.81 20.2 11.03 20.02 11.03 19.93 11.26 19.75 11.26 19.66 11.39 19.57 11.39 19.44 11.35 19.44 11.26 19.12 11.21 19.12 10.94 18.49 10.9 18.49 10.9 18.36 10.85 18.36 10.49 17.55 10.45 17.55 10.45 17.42 10.4 17.42 10.4 17.33 10.36 17.33 10.36 17.24 10.31 17.24 10.31 17.15 10.27 17.15 10.27 17.06 10.22 17.06 10.22 16.97 10.18 16.97 10.18 16.88 10.13 16.88 10.13 16.79 10.09 16.79 10.09 16.7 10.04 16.7 10.04 16.61 10 16.61 10 16.52 9.96 16.52 9.96 16.43 9.91 16.43 9.24 14.99 9.19 14.99 9.19 14.9 9.15 14.9 9.15 14.81 9.1 14.81 9.1 14.72 9.06 14.72 9.06 14.63 9.01 14.63 9.01 14.49 8.97 14.49 8.92 14.31 8.83 14.27 8.83 14.18 8.65 13.91 8.65 13.78 8.56 13.73 8.56 13.6 8.52 13.6 8.47 13.42 8.38 13.37 8.38 13.24 8.29 13.19 8.29 13.06 8.16 12.92 8.16 12.79 8.02 12.83ZM9.91 22.81L9.96 22.9 10.18 22.94 10.45 23.12 10.81 23.21 10.81 23.26 10.9 23.26 11.08 23.39 11.21 23.39 11.48 23.57 11.62 23.57 11.8 23.71 12.16 23.8 12.16 23.84 12.47 23.93 12.65 24.07 12.79 24.07 12.97 24.2 13.1 24.2 13.1 24.25 13.33 24.29 13.51 24.43 13.87 24.52 14.04 24.65 14.36 24.74 14.36 24.79 14.49 24.79 14.58 24.88 14.81 24.92 14.81 24.97 14.94 24.97 14.94 25.01 15.03 25.01 15.21 25.15 15.35 25.15 15.44 25.24 15.57 25.24 15.66 25.33 15.89 25.33 16.07 25.19 16.2 25.19 16.2 25.15 16.43 25.1 16.61 24.97 16.74 24.97 16.92 24.83 17.28 24.74 17.55 24.56 17.69 24.56 17.87 24.43 18.22 24.34 18.49 24.16 18.85 24.07 19.03 23.93 19.35 23.84 19.35 23.8 19.48 23.8 19.48 23.75 19.71 23.71 19.89 23.57 20.02 23.57 20.02 23.53 20.25 23.48 20.43 23.35 20.56 23.35 20.65 23.26 20.79 23.26 20.97 23.12 21.1 23.12 21.28 22.99 21.6 22.9 21.6 22.81 21.51 22.81 21.51 22.76 21.24 22.72 21.15 22.63 20.74 22.54 20.65 22.45 20.38 22.4 20.29 22.31 20.07 22.27 20.07 22.22 19.57 22.09 19.48 22 19.21 21.96 19.21 21.91 18.99 21.87 18.9 21.78 18.76 21.78 18.67 21.69 18.4 21.64 18.4 21.6 18.18 21.55 18.09 21.46 17.96 21.46 17.87 21.37 17.73 21.37 17.55 21.24 17.28 21.19 17.28 21.15 17.06 21.1 16.97 21.01 16.83 21.01 16.74 20.92 16.47 20.88 16.47 20.83 16.25 20.79 16.16 20.7 16.02 20.7 16.02 20.65 15.89 20.65 15.8 20.56 15.62 20.61 15.53 20.7 15.26 20.74 15.17 20.83 15.03 20.83 14.94 20.92 14.67 20.97 14.58 21.06 14.31 21.1 14.22 21.19 13.96 21.24 13.96 21.28 13.73 21.33 13.64 21.42 13.51 21.42 13.42 21.51 13.15 21.55 13.06 21.64 12.79 21.69 12.79 21.73 12.56 21.78 12.47 21.87 12.34 21.87 12.25 21.96 11.98 22 11.98 22.04 11.75 22.09 11.66 22.18 11.53 22.18 11.44 22.27 11.17 22.31 11.08 22.4 10.67 22.49 10.58 22.58 10.45 22.58 10.36 22.67 10.22 22.67 10.13 22.76ZM11.39 8.07L11.44 9.19 11.48 9.19 11.48 9.73 11.53 9.73 11.53 10.27 11.57 10.27 11.57 10.81 11.62 10.81 11.62 11.3 11.66 11.3 11.66 11.84 11.71 11.84 11.8 13.33 11.84 13.33 11.84 13.87 11.89 13.87 11.89 14.36 11.93 14.36 12.07 16.34 12.11 16.34 12.25 18.45 12.34 18.54 12.38 18.4 13.33 17.51 13.33 17.42 14.99 15.75 15.08 15.75 16.43 14.36 16.52 14.36 16.92 13.91 15.48 12.47 15.48 12.38 14.72 11.66 14.72 11.57 14.18 11.08 14.18 10.99 13.6 10.45 13.6 10.36 12.92 9.73 12.92 9.64 12.29 9.06 12.29 8.97ZM11.8 20.83L11.8 20.88 11.98 20.83 12.07 20.74 12.2 20.74 12.2 20.7 12.43 20.65 12.43 20.61 12.7 20.56 12.79 20.47 13.06 20.43 13.06 20.38 13.42 20.29 13.51 20.2 13.91 20.11 13.91 20.07 14.27 19.98 14.36 19.89 14.76 19.8 14.76 19.75 15.12 19.66 15.21 19.57 15.48 19.53 15.62 19.44 15.93 19.44 15.93 19.48 16.2 19.53 16.29 19.62 16.43 19.62 16.52 19.71 17.01 19.84 17.1 19.93 17.24 19.93 17.33 20.02 17.82 20.16 17.91 20.25 18.04 20.25 18.13 20.34 18.27 20.34 18.36 20.43 18.63 20.47 18.72 20.56 18.94 20.61 18.94 20.65 19.08 20.65 19.08 20.7 19.21 20.7 19.3 20.79 19.53 20.83 19.53 20.88 19.66 20.88 19.75 20.97 19.98 21.01 19.98 21.06 20.11 21.06 20.2 21.15 20.61 21.24 20.79 21.37 20.92 21.37 20.92 21.42 21.15 21.46 21.15 21.51 21.51 21.6 21.55 21.33 21.64 21.19 21.64 21.01 21.73 20.88 21.82 20.34 21.91 20.2 21.96 19.84 22.04 19.71 22.09 19.39 22.13 19.39 22.18 19.03 22.22 19.03 22.36 18.4 22.45 18.27 22.45 18.09 22.54 17.96 22.58 17.6 22.63 17.6 22.76 16.97 22.85 16.83 22.85 16.65 22.9 16.65 22.94 16.38 22.99 16.38 23.08 15.89 23.12 15.89 23.17 15.62 23.21 15.62 23.21 15.44 23.3 15.3 23.35 14.99 23.39 14.99 23.39 14.81 23.44 14.81 23.48 14.54 23.53 14.54 23.53 14.36 23.62 14.22 23.66 13.91 23.71 13.91 23.71 13.73 23.75 13.73 23.8 13.46 23.84 13.46 23.93 12.97 23.98 12.97 24.02 12.7 24.07 12.7 24.07 12.52 24.11 12.52 24.16 12.25 24.2 12.25 24.29 11.75 24.34 11.75 24.38 11.48 24.43 11.48 24.43 11.35 24.47 11.35 24.47 11.17 24.52 11.17 24.56 10.9 24.61 10.9 24.61 10.72 24.65 10.72 24.7 10.45 24.74 10.45 24.74 10.27 24.79 10.27 24.83 10 24.88 10 24.97 9.55 25.06 9.42 25.06 9.24 25.15 9.1 25.15 8.92 25.19 8.92 25.24 8.65 25.28 8.65 25.28 8.47 25.37 8.34 25.37 8.16 25.42 8.16 25.46 7.89 25.51 7.89 25.51 7.75 25.33 7.93 25.24 7.93 24.97 8.25 24.88 8.25 24.65 8.52 24.56 8.52 23.8 9.28 23.71 9.28 23.35 9.69 23.26 9.69 22.31 10.63 22.22 10.63 21.82 11.08 21.73 11.08 20.79 12.02 20.7 12.02 20.34 12.43 20.25 12.43 19.21 13.46 19.12 13.46 18.63 14 18.54 14 18 14.58 17.91 14.58 17.24 15.3 17.15 15.3 16.11 16.38 16.02 16.38 13.96 18.45 13.96 18.54 13.87 18.54 13.87 18.63 13.06 19.39 13.06 19.48 12.56 19.93 12.56 20.02 12.11 20.43 12.11 20.52ZM22.67 21.96L22.67 22.04 22.81 22 23.8 20.97 23.89 20.97 24.61 20.2 24.7 20.2 25.6 19.26 25.69 19.26 26.72 18.18 26.4 18.27 26.31 18.36 26.18 18.36 26.09 18.45 25.96 18.45 25.87 18.54 25.6 18.58 25.51 18.67 25.24 18.72 25.15 18.81 24.92 18.85 24.92 18.9 24.65 18.94 24.65 18.99 24.43 19.03 24.34 19.12 24.2 19.12 24.11 19.21 23.98 19.21 23.98 19.26 23.75 19.3 23.75 19.35 23.39 19.44 23.3 19.8 23.26 19.8 23.21 20.16 23.12 20.29 23.12 20.47 23.03 20.61 22.99 20.97 22.9 21.1 22.85 21.46 22.76 21.6 22.72 21.96Z\"/></g>",
  sakura:"<g fill=\"currentColor\" stroke=\"none\" fill-rule=\"evenodd\"><path d=\"M2 13.48L2.17 13.4 2.17 13.23 2.34 13.23 2.51 13.05 3.79 12.71 3.62 12.2 3.45 12.12 3.45 11.95 3.2 11.6 3.11 10.66 3.62 10.15 3.96 10.07 4.05 9.9 4.22 9.9 4.22 9.81 5.07 9.47 5.07 9.38 5.59 9.3 5.59 9.21 6.1 9.13 6.1 9.04 7.12 8.96 7.12 8.87 8.91 8.87 8.91 8.96 9.34 8.96 9.34 9.04 10.02 9.13 10.02 9.21 10.62 9.38 10.71 7.76 10.79 7.76 10.79 7.34 10.88 7.34 10.96 6.74 11.13 6.57 11.13 6.31 11.22 6.31 11.56 5.46 11.99 5.03 11.99 4.86 12.33 4.6 12.33 4.43 12.84 3.92 13.01 3.92 13.27 3.58 13.44 3.58 13.52 3.41 13.7 3.41 14.21 3.07 14.55 3.07 14.55 2.98 14.98 3.07 15.06 3.24 15.32 3.32 15.32 3.49 16 4.18 16 4.35 16.26 4.35 16.26 4.18 16.6 3.92 16.6 3.75 17.2 3.15 17.79 2.98 17.79 3.07 18.05 3.07 18.05 3.15 18.56 3.32 19.07 3.84 19.24 3.84 19.84 4.43 19.84 4.6 20.18 4.86 20.18 5.03 20.52 5.37 20.61 5.71 20.78 5.8 20.95 6.4 21.12 6.57 21.12 6.82 21.21 6.82 21.29 7.42 21.38 7.42 21.46 9.38 22.06 9.21 22.06 9.13 22.32 9.13 22.32 9.04 23.17 8.96 23.17 8.87 25.05 8.87 25.05 8.96 26.16 9.13 26.16 9.21 26.67 9.3 26.67 9.38 26.93 9.38 27.1 9.55 27.7 9.73 27.78 9.9 28.12 9.98 28.55 10.41 28.72 10.41 28.89 10.66 28.89 10.92 28.98 10.92 28.98 11.18 28.89 11.18 28.89 11.35 28.8 11.35 28.21 12.63 29.74 13.14 30 13.48 30 14.25 29.91 14.25 29.91 14.68 29.83 14.68 29.74 15.19 29.66 15.19 29.66 15.45 29.57 15.45 29.23 16.3 28.8 16.73 28.8 16.9 28.46 17.15 28.46 17.32 27.87 17.92 27.7 17.92 27.35 18.35 26.93 18.52 26.84 18.69 26.67 18.69 26.67 18.77 25.82 19.12 25.82 19.2 24.88 19.46 24.88 19.63 25.22 19.88 25.22 20.05 25.48 20.23 25.56 20.57 25.73 20.65 25.73 20.82 26.07 21.34 26.24 22.1 26.33 22.1 26.41 22.87 26.5 22.87 26.5 23.55 26.59 23.55 26.5 25.18 26.41 25.18 26.41 25.69 26.33 25.69 26.33 26.03 26.24 26.03 26.24 26.29 26.16 26.29 25.99 26.88 25.82 26.88 25.65 27.05 25.05 27.05 25.05 26.97 24.11 26.8 24.11 26.71 23.77 26.71 23.68 28.42 23.6 28.42 23.51 28.76 23.34 28.76 23.17 28.93 22.57 28.93 22.57 29.02 21.63 29.02 21.63 28.93 21.04 28.93 21.04 28.85 20.61 28.85 20.61 28.76 20.18 28.76 20.18 28.68 19.67 28.59 19.33 28.34 18.73 28.16 18.65 27.99 18.3 27.91 18.13 27.65 17.71 27.48 16.68 26.46 16.68 26.29 16.17 25.77 16.17 25.6 16 25.6 15.83 26.03 15.49 26.29 15.49 26.46 14.55 27.4 14.38 27.4 14.21 27.65 14.04 27.65 13.7 27.99 13.35 28.08 13.27 28.25 12.84 28.34 12.5 28.59 11.22 28.85 11.22 28.93 9.43 29.02 9.43 28.93 8.83 28.93 8.49 28.68 8.4 27.99 8.32 27.99 8.23 26.71 7.38 26.88 7.38 26.97 6.95 26.97 6.95 27.05 6.44 27.05 6.44 26.97 6.1 26.88 6.1 26.71 5.93 26.54 5.84 25.95 5.76 25.95 5.76 25.6 5.67 25.6 5.59 24.24 5.5 24.24 5.67 22.53 5.76 22.53 5.76 22.19 5.84 22.19 5.93 21.68 6.01 21.68 6.01 21.42 6.1 21.42 6.44 20.57 6.61 20.48 6.61 20.31 7.21 19.63 7.21 19.46 6.87 19.46 6.87 19.37 6.35 19.29 6.35 19.2 6.1 19.2 6.1 19.12 5.24 18.77 4.9 18.43 4.73 18.43 4.56 18.18 4.39 18.18 3.37 17.15 3.37 16.98 2.94 16.55 2.85 16.21 2.68 16.13 2.68 15.96 2.34 15.45 2.26 14.93 2.09 14.68 2.09 14.25 2 14.25ZM3.79 14.34L3.96 14.93 4.05 14.93 4.3 15.62 4.56 15.79 4.56 15.96 4.99 16.3 4.99 16.47 5.24 16.73 5.41 16.73 5.76 17.15 6.1 17.24 6.18 17.41 6.78 17.58 6.95 17.75 7.46 17.84 7.46 17.92 7.89 17.92 7.89 18.01 9.77 18.01 9.77 17.92 10.2 17.92 10.2 17.84 10.88 17.84 11.22 18.26 11.22 18.6 10.88 19.03 10.62 19.03 10.62 19.12 9.94 19.37 9.6 19.71 9.43 19.71 8.15 20.99 8.15 21.16 7.98 21.25 7.98 21.42 7.55 22.1 7.38 22.96 7.29 22.96 7.29 23.38 7.21 23.38 7.21 24.66 7.29 24.66 7.38 25.26 8.23 25.09 8.23 25.01 8.66 25.01 8.66 24.92 9.34 24.92 9.77 25.26 9.85 26.37 9.94 26.37 9.94 27.31 10.79 27.31 10.79 27.23 11.65 27.14 11.82 26.97 12.07 26.97 12.07 26.88 12.76 26.63 13.1 26.29 13.27 26.29 14.29 25.26 14.29 25.09 14.55 24.92 14.63 24.58 14.8 24.49 14.98 23.9 15.15 23.73 15.23 23.04 15.32 23.04 15.4 21.93 15.74 21.51 16.34 21.51 16.6 21.76 17.02 23.81 17.11 23.81 17.54 24.84 17.71 24.92 17.71 25.09 18.13 25.43 18.13 25.6 18.48 25.95 18.65 25.95 18.9 26.29 19.33 26.46 19.41 26.63 19.59 26.63 20.1 26.97 20.35 26.97 20.52 27.14 21.38 27.23 21.38 27.31 22.06 27.31 22.15 27.23 22.23 25.43 22.57 25.01 23.51 24.92 23.51 25.01 23.94 25.01 23.94 25.09 24.79 25.26 24.88 23.13 24.79 23.13 24.79 22.7 24.71 22.7 24.62 22.19 24.54 22.19 24.54 21.93 24.45 21.93 24.28 21.42 24.11 21.34 24.11 21.16 23.94 21.08 23.94 20.91 23.68 20.74 23.68 20.57 23.09 19.97 22.91 19.97 22.74 19.71 22.32 19.54 22.23 19.37 22.06 19.37 21.72 19.12 21.21 19.03 20.95 18.77 20.87 18.26 20.95 18.26 21.04 17.92 21.46 17.84 21.46 17.75 22.06 17.84 22.06 17.92 22.66 17.92 22.66 18.01 23.68 18.01 23.68 17.92 24.62 17.84 24.62 17.75 24.88 17.75 24.88 17.66 25.13 17.66 25.13 17.58 25.73 17.41 25.82 17.24 25.99 17.24 26.33 16.9 26.5 16.9 27.44 15.96 27.44 15.79 27.7 15.62 27.7 15.45 28.12 14.76 28.12 14.51 28.21 14.51 28.12 14.25 27.87 14.25 27.87 14.16 27.44 14.08 27.44 13.99 26.5 13.74 26.16 13.23 26.24 12.71 26.33 12.71 26.59 12.03 26.76 11.95 26.84 11.6 27.01 11.52 27.01 11.26 26.67 11.18 26.33 10.92 25.82 10.84 25.82 10.75 25.22 10.66 25.22 10.58 23.51 10.49 23.51 10.58 23 10.58 23 10.66 22.15 10.84 22.15 10.92 21.29 11.26 21.21 11.43 21.04 11.43 20.87 11.69 20.7 11.69 19.93 12.63 19.16 12.71 18.9 12.46 18.9 11.86 18.99 11.86 18.99 11.69 19.41 11.01 19.41 10.75 19.59 10.58 19.59 10.32 19.67 10.32 19.76 9.55 19.84 9.55 19.84 8.1 19.76 8.1 19.76 7.59 19.67 7.59 19.59 7.08 19.5 7.08 19.24 6.4 18.9 6.05 18.9 5.88 18.56 5.63 18.56 5.46 18.39 5.46 17.96 4.95 17.79 4.95 17.37 5.37 17.37 5.54 16.68 6.23 16.51 6.23 16.34 6.4 15.74 6.4 15.66 6.23 15.49 6.23 15.32 6.05 15.32 5.88 14.72 5.37 14.72 5.2 14.46 4.95 14.21 4.95 13.87 5.37 13.7 5.37 13.61 5.63 13.01 6.23 13.01 6.4 12.76 6.65 12.76 6.91 12.59 7.08 12.41 7.93 12.33 7.93 12.33 8.53 12.24 8.53 12.41 10.15 12.5 10.15 12.59 10.66 12.67 10.66 12.67 10.92 12.76 10.92 13.1 11.77 13.18 11.77 13.18 12.46 13.01 12.63 12.84 12.63 12.84 12.71 12.16 12.63 11.9 12.37 11.9 12.2 11.73 12.03 11.56 12.03 11.22 11.6 11.05 11.6 10.88 11.35 10.37 11.18 10.28 11.01 9.6 10.84 9.6 10.75 9 10.66 9 10.58 8.49 10.58 8.49 10.49 6.87 10.58 6.87 10.66 6.44 10.66 6.44 10.75 5.93 10.84 5.93 10.92 5.67 10.92 5.67 11.01 4.99 11.26 5.24 11.95 5.41 12.03 5.5 12.37 5.76 12.63 5.84 13.4 5.41 13.82 5.16 13.82 4.99 13.99 4.56 14.08 4.56 14.16ZM14.38 16.21L14.46 16.21 14.63 15.62 15.15 15.1 15.66 15.02 15.66 14.93 16.43 14.93 16.43 15.02 17.02 15.19 17.37 15.53 17.37 15.7 17.62 16.04 17.62 16.98 17.54 16.98 17.37 17.58 17.11 17.84 16.94 17.84 16.85 18.01 16.34 18.09 16.34 18.18 15.66 18.18 15.66 18.09 15.06 17.92 14.46 17.24Z\"/></g>",
  matcha:"<g fill=\"currentColor\" stroke=\"none\" fill-rule=\"evenodd\"><path d=\"M2.93 14.31L3.01 14.31 3.01 13.81 3.1 13.81 3.1 13.55 3.18 13.55 3.35 12.96 3.52 12.88 3.52 12.71 3.77 12.54 3.77 12.37 4.28 11.87 4.45 11.87 4.7 11.53 4.87 11.53 5.2 11.19 5.37 11.19 5.46 11.02 5.63 11.02 5.63 10.94 5.8 10.94 5.8 10.86 6.64 10.52 6.64 10.43 6.89 10.43 7.06 10.27 7.57 10.18 7.73 10.01 8.07 10.01 8.24 9.84 8.58 9.84 8.83 9.67 9.51 9.59 9.51 9.51 11.28 9.25 11.28 9.17 11.78 9.17 11.78 9.08 13.39 9 13.39 8.92 14.65 8.92 14.65 8.83 16.84 8.83 16.93 9 16.67 9.08 16.25 9.59 16.08 9.59 15.33 10.35 13.22 10.43 13.22 10.52 12.46 10.52 12.46 10.6 11.78 10.6 11.78 10.69 10.27 10.86 10.27 10.94 9.93 10.94 9.93 11.02 9.59 11.02 9.59 11.11 9.25 11.11 9 11.28 8.66 11.28 8.66 11.36 8.16 11.45 8.16 11.53 7.9 11.53 7.73 11.7 7.48 11.7 7.14 11.95 6.55 12.12 6.47 12.29 6.3 12.29 6.3 12.37 5.96 12.46 5.8 12.71 5.63 12.71 5.46 12.96 5.29 12.96 4.95 13.3 4.95 13.47 4.7 13.64 4.7 13.81 4.53 13.98 4.53 14.82 4.61 14.82 4.7 15.16 5.54 16 5.71 16 5.8 16.17 6.13 16.25 6.22 16.42 6.39 16.42 6.89 16.76 7.14 16.76 7.31 16.93 8.58 17.27 8.58 17.35 9.59 17.52 9.76 16.93 9.93 16.84 9.93 16.67 10.01 16.67 10.1 16.34 10.27 16.25 10.27 16.08 10.43 16 10.43 15.83 12.12 14.06 12.29 14.06 12.8 13.47 12.96 13.47 13.3 13.05 13.47 13.05 13.89 12.54 14.06 12.54 14.48 12.04 14.65 12.04 15.66 11.02 15.83 11.02 16.51 10.27 16.67 10.27 17.43 9.51 18.02 9.51 18.19 9.67 18.11 10.35 15.83 12.63 15.66 12.63 14.65 13.72 14.48 13.72 13.64 14.65 13.47 14.65 12.46 15.66 12.46 15.83 11.87 16.34 11.87 16.51 11.61 16.67 11.45 17.1 11.28 17.18 11.02 17.86 13.3 18.11 13.81 17.01 14.14 16.67 14.14 16.51 14.4 16.34 14.57 15.92 15.24 15.24 15.24 15.07 15.75 14.65 15.75 14.48 16.25 14.06 16.25 13.89 16.76 13.47 16.76 13.3 17.35 12.8 17.35 12.63 17.86 12.2 17.86 12.04 18.28 11.7 18.28 11.53 18.61 11.28 18.61 11.11 19.29 10.52 19.46 10.52 19.8 10.77 19.71 11.45 19.37 11.78 19.37 11.95 19.04 12.29 19.04 12.46 18.78 12.63 18.78 12.8 18.53 12.96 18.53 13.13 18.28 13.3 18.28 13.47 18.02 13.64 18.02 13.81 17.77 13.98 17.77 14.14 17.43 14.4 17.43 14.57 17.18 14.73 17.18 14.9 16.84 15.16 16.67 15.58 16.42 15.75 16.42 15.92 15.92 16.42 15.92 16.59 15.66 16.76 15.66 16.93 15.33 17.27 15.24 17.6 15.07 17.69 14.9 18.19 18.02 18.19 18.02 18.11 18.45 18.11 18.53 17.6 18.7 17.43 18.78 17.01 18.87 17.01 19.2 15.83 19.37 15.66 19.37 15.41 19.54 15.24 19.54 14.99 19.71 14.82 19.8 14.4 19.88 14.4 19.88 14.14 20.3 13.47 20.3 13.22 20.47 13.05 20.55 12.63 20.64 12.63 20.72 12.12 20.98 11.78 21.57 11.78 21.82 12.04 21.82 12.46 21.73 12.46 21.65 12.96 21.48 13.22 21.48 13.55 21.4 13.55 21.31 14.06 21.23 14.06 21.23 14.31 21.14 14.31 21.06 14.82 20.98 14.82 20.98 15.16 20.89 15.16 20.47 16.67 20.39 16.67 20.22 17.43 20.13 17.43 20.13 17.69 19.96 17.94 21.23 17.86 21.23 17.77 21.65 17.77 21.65 17.69 22.07 17.69 22.07 17.6 22.41 17.6 22.41 17.52 23.42 17.35 23.42 17.27 23.93 17.18 23.93 17.1 24.18 17.1 24.18 17.01 24.69 16.93 24.86 16.76 25.11 16.76 25.11 16.67 25.78 16.42 25.87 16.25 26.2 16.17 26.29 16 26.46 16 26.71 15.66 26.88 15.66 27.05 15.49 27.05 15.33 27.3 15.16 27.39 14.73 27.47 14.73 27.47 14.14 27.39 14.14 27.3 13.72 26.71 13.05 26.54 13.05 26.37 12.8 25.95 12.63 25.87 12.46 25.7 12.46 25.7 12.37 25.53 12.37 25.53 12.29 24.69 11.95 24.69 11.87 24.43 11.87 24.43 11.78 24.01 11.7 24.01 11.61 23.34 11.45 23.34 11.19 23.42 11.19 23.51 10.86 23.67 10.77 23.67 10.6 23.84 10.52 23.93 10.18 24.35 10.18 24.35 10.27 24.86 10.35 24.86 10.43 25.11 10.43 25.78 10.86 26.04 10.86 26.29 11.11 26.63 11.19 26.71 11.36 26.88 11.36 26.96 11.53 27.13 11.53 27.22 11.7 27.39 11.7 27.64 12.04 27.81 12.04 28.23 12.46 28.23 12.63 28.48 12.8 28.48 12.96 28.65 13.05 28.65 13.22 28.82 13.39 28.9 13.89 28.99 13.89 28.99 14.4 29.07 14.4 29.07 14.99 28.99 14.99 29.07 15.33 28.99 15.33 28.99 16.42 28.9 16.42 28.9 17.01 28.82 17.01 28.82 17.6 28.73 17.6 28.73 17.94 28.65 17.94 28.48 19.04 28.31 19.29 28.31 19.63 28.23 19.63 28.14 20.13 28.06 20.13 28.06 20.39 27.89 20.55 27.89 20.81 27.64 21.14 27.64 21.4 27.55 21.4 27.3 22.07 27.13 22.16 27.05 22.49 26.88 22.58 26.88 22.75 26.63 23 26.63 23.17 26.46 23.25 26.46 23.42 26.12 23.67 26.12 23.84 24.52 25.45 24.35 25.45 23.93 25.87 23.59 25.95 23.51 26.12 23.34 26.12 22.66 26.54 21.65 26.88 21.65 28.23 21.57 28.23 21.4 28.9 21.23 28.99 21.23 29.16 20.89 29.49 20.72 29.49 20.47 29.75 19.88 29.83 19.88 29.92 18.78 29.92 18.78 30 13.05 30 13.05 29.92 11.78 29.83 11.78 29.75 11.45 29.66 11.36 29.49 11.19 29.49 10.86 29.16 10.86 28.99 10.69 28.9 10.6 28.48 10.52 28.48 10.52 28.06 10.43 28.06 10.52 26.96 9.93 26.8 9.93 26.71 9.67 26.71 9.34 26.46 9.08 26.46 9 26.29 8.33 26.04 7.99 25.7 7.82 25.7 7.65 25.45 7.48 25.45 5.96 24.01 5.96 23.84 5.71 23.67 5.71 23.51 5.46 23.34 5.29 22.92 5.12 22.83 5.04 22.49 4.87 22.41 4.87 22.24 4.78 22.24 4.78 22.07 4.7 22.07 4.36 21.23 4.28 21.23 4.28 20.98 4.11 20.81 4.02 20.39 3.94 20.39 3.86 19.88 3.77 19.88 3.69 19.37 3.6 19.37 3.6 19.04 3.43 18.78 3.27 17.6 3.18 17.6 3.18 17.01 3.1 17.01 3.1 16.34 3.01 16.34ZM4.61 17.18L4.95 18.87 5.04 18.87 5.12 19.37 5.2 19.37 5.2 19.63 5.29 19.63 5.37 20.13 5.71 20.64 5.71 20.89 5.8 20.89 5.96 21.4 6.13 21.48 6.3 21.99 6.47 22.07 6.55 22.41 6.81 22.58 6.81 22.75 7.14 23 7.14 23.17 8.07 24.1 8.24 24.1 8.41 24.35 8.58 24.35 8.92 24.69 9.08 24.69 9.17 24.86 9.34 24.86 9.84 25.19 10.1 25.19 10.43 25.45 10.94 25.53 10.94 25.61 12.2 25.78 12.2 25.87 12.96 25.87 12.96 25.95 15.66 26.04 15.66 26.12 18.28 26.04 18.28 25.95 20.39 25.78 20.39 25.7 20.72 25.7 20.72 25.61 21.23 25.53 21.23 25.45 21.73 25.36 22.24 25.02 22.49 25.02 22.58 24.86 22.92 24.77 23 24.6 23.17 24.6 23.51 24.27 23.67 24.27 25.02 22.92 25.02 22.75 25.28 22.58 25.28 22.41 25.61 22.07 25.7 21.73 25.87 21.65 25.87 21.48 26.29 20.81 26.29 20.55 26.54 20.22 26.54 19.96 26.71 19.8 26.8 19.29 26.88 19.29 26.96 18.78 27.05 18.78 27.13 18.11 27.22 18.11 27.22 17.69 27.3 17.69 27.3 17.18 27.22 17.18 26.88 17.52 26.71 17.52 26.71 17.6 25.53 18.11 25.53 18.19 24.6 18.45 24.43 18.61 24.1 18.61 23.84 18.78 23.25 18.87 23.25 18.95 22.83 18.95 22.83 19.04 22.49 19.04 22.49 19.12 21.73 19.2 21.73 19.29 21.23 19.29 21.23 19.37 19.12 19.54 19.12 19.63 17.77 19.63 17.77 19.71 14.14 19.71 14.14 19.63 12.88 19.63 12.88 19.54 10.77 19.37 10.77 19.29 10.27 19.29 10.27 19.2 9.84 19.2 9.84 19.12 9.51 19.12 9.51 19.04 8.41 18.87 8.16 18.7 7.31 18.53 7.14 18.36 6.89 18.36 6.89 18.28 6.64 18.28 6.64 18.19 5.29 17.6 4.95 17.27ZM11.87 27.3L11.87 28.06 12.37 28.57 16.17 28.57 16.17 28.65 19.63 28.57 19.63 28.48 19.88 28.48 19.96 28.31 20.13 28.31 20.13 28.14 20.22 28.14 20.22 27.22 19.37 27.3 19.37 27.39 18.45 27.39 18.45 27.47 16.93 27.47 16.93 27.55 14.99 27.55 14.99 27.47 13.55 27.47 13.55 27.39ZM18.19 8.33L18.53 7.99 18.53 7.82 18.7 7.73 18.7 7.57 18.87 7.48 18.87 7.31 19.04 7.23 19.04 7.06 19.2 6.89 19.71 6.89 19.88 7.14 20.05 7.14 20.3 7.4 21.23 7.82 21.57 8.16 21.9 8.24 21.99 8.41 22.16 8.41 22.41 8.66 22.58 8.66 22.66 8.83 22.83 8.83 22.92 9 23.42 9.17 23.51 9.76 23.34 9.84 23.34 10.01 23.08 10.27 23 10.6 22.83 10.69 22.75 11.02 22.58 11.19 22.24 11.19 21.99 10.94 21.82 10.94 21.73 10.77 21.57 10.77 21.48 10.6 21.31 10.6 21.23 10.43 21.06 10.43 20.98 10.27 20.81 10.27 20.72 10.1 20.39 10.01 20.3 9.84 20.13 9.84 19.8 9.51 19.63 9.51 19.54 9.34 18.45 8.83 18.19 8.58ZM19.88 5.88L20.13 5.63 20.13 5.46 20.3 5.37 20.3 5.2 20.47 5.12 20.47 4.95 20.64 4.87 20.64 4.7 20.89 4.53 20.89 4.36 21.23 4.02 21.23 3.86 21.65 3.43 21.65 3.27 21.82 3.18 22.07 2.59 22.75 2.08 23.59 2 23.59 2.08 23.93 2.08 23.93 2.17 24.35 2.25 24.43 2.42 24.94 2.59 25.02 2.76 25.36 2.84 25.45 3.01 25.61 3.01 25.95 3.35 26.12 3.35 26.37 3.6 26.46 4.02 26.54 4.02 26.46 5.2 26.12 5.54 26.12 5.71 25.95 5.8 25.87 6.13 25.53 6.47 25.53 6.64 25.36 6.72 25.28 7.06 25.11 7.14 25.11 7.31 24.77 7.65 24.77 7.82 24.6 7.9 24.43 8.41 24.1 8.66 23.84 8.58 23.67 8.33 23.51 8.33 23.42 8.16 22.83 7.9 22.75 7.73 22.41 7.65 22.07 7.31 21.9 7.31 21.57 6.98 20.81 6.64 20.72 6.47 19.96 6.22Z\"/></g>",
  zmierzch:"<g fill=\"currentColor\" stroke=\"none\" fill-rule=\"evenodd\"><path d=\"M2 19.34L2.07 19.34 2.13 18.94 2.39 18.68 2.72 18.62 2.72 18.55 5.93 18.55 5.93 17.83 5.99 17.83 6.06 16.92 6.12 16.92 6.12 16.65 6.19 16.65 6.19 16.39 6.25 16.39 6.45 15.48 6.51 15.48 6.58 15.15 6.71 15.02 6.71 14.82 7.04 14.3 7.04 14.1 7.17 14.04 7.3 13.64 7.43 13.58 7.5 13.32 7.63 13.25 7.63 13.12 7.89 12.86 7.89 12.73 8.35 12.27 8.35 12.14 9.85 10.7 9.98 10.7 10.11 10.5 10.44 10.37 10.7 10.11 10.83 10.11 10.9 9.98 11.42 9.79 11.49 9.65 11.94 9.52 12.21 9.33 12.4 9.33 12.53 9.2 13.32 9 13.32 8.93 13.58 8.93 13.58 8.87 13.84 8.87 13.84 8.8 14.1 8.8 14.1 8.74 14.43 8.74 14.43 8.67 14.89 8.67 14.89 8.61 16.39 8.54 16.39 8.61 17.24 8.61 17.24 8.67 18.29 8.8 18.29 8.87 18.55 8.87 18.55 8.93 18.94 9 18.94 9.07 19.14 9.07 19.14 9.13 19.53 9.2 19.66 9.33 19.86 9.33 19.86 9.39 21.04 9.92 21.1 10.05 21.23 10.05 21.43 10.24 21.56 10.24 21.63 10.37 21.76 10.37 21.89 10.57 22.02 10.57 22.15 10.77 22.28 10.77 23.92 12.4 23.92 12.53 24.11 12.66 24.24 12.99 24.5 13.25 24.5 13.38 24.64 13.45 24.7 13.71 24.83 13.78 24.83 13.91 24.9 13.91 24.9 14.04 24.96 14.04 25.22 14.69 25.29 14.69 25.29 14.89 25.42 15.02 25.49 15.35 25.55 15.35 25.62 15.74 25.75 15.93 25.75 16.2 25.88 16.39 26.01 17.5 26.07 17.5 26.07 18.42 26.14 18.42 26.07 18.55 29.28 18.55 29.28 18.62 29.54 18.62 29.93 19.01 30 19.6 29.93 19.6 29.87 19.93 29.41 20.25 2.59 20.25 2.2 19.99ZM7.63 17.7L7.63 18.55 24.44 18.55 24.37 17.31 24.31 17.31 24.31 16.98 24.24 16.98 24.24 16.72 24.18 16.72 24.18 16.46 24.11 16.46 24.05 16.07 23.98 16.07 23.98 15.87 23.85 15.74 23.85 15.54 23.72 15.41 23.72 15.21 23.65 15.21 23.46 14.69 23.33 14.63 23.2 14.23 22.87 13.91 22.74 13.58 22.54 13.45 22.54 13.32 21.43 12.21 21.3 12.21 21.1 11.94 20.78 11.81 20.45 11.49 19.93 11.29 19.86 11.16 19.4 11.03 19.14 10.83 18.75 10.77 18.62 10.64 18.42 10.64 18.42 10.57 17.57 10.44 17.57 10.37 17.18 10.37 17.18 10.31 16.52 10.31 16.52 10.24 14.89 10.31 14.89 10.37 14.5 10.37 14.5 10.44 14.17 10.44 14.17 10.5 13.71 10.57 13.71 10.64 13.45 10.64 13.32 10.77 12.93 10.83 12.79 10.96 12.6 10.96 12.6 11.03 11.94 11.29 11.88 11.42 11.62 11.49 11.55 11.62 11.42 11.62 11.16 11.88 11.03 11.88 10.83 12.14 10.7 12.14 9.46 13.38 9.46 13.51 9.26 13.64 9.13 13.97 8.87 14.23 8.87 14.36 8.74 14.43 8.74 14.56 8.67 14.56 8.28 15.48 8.21 15.48 8.15 15.87 8.02 16 7.82 16.92 7.76 16.92 7.76 17.24 7.69 17.24 7.69 17.7ZM8.67 22.48L8.74 22.48 8.8 22.15 9.07 21.89 9.26 21.89 9.26 21.82 22.8 21.82 23.2 22.15 23.2 22.28 23.33 22.41 23.33 22.8 23.26 22.8 23.2 23.13 22.74 23.46 9.26 23.46 8.8 23.13 8.74 22.8 8.67 22.8Z\"/></g>",
  grafit:"<g fill=\"currentColor\" stroke=\"none\" fill-rule=\"evenodd\"><path d=\"M2.97 16.18L3.06 16.18 3.06 15.38 3.14 15.38 3.23 14.5 3.32 14.5 3.41 13.97 3.5 13.97 3.58 13.45 3.94 12.92 3.85 11.77 3.76 11.77 3.76 9.04 3.85 9.04 3.85 8.25 3.94 8.25 4.03 7.28 4.11 7.28 4.11 6.75 4.2 6.75 4.2 6.4 4.38 6.14 4.38 5.79 4.47 5.79 4.55 5.26 4.64 5.26 4.73 4.73 4.82 4.73 4.91 4.29 5.17 3.94 5.17 3.67 5.26 3.67 5.43 3.14 5.61 3.06 5.7 2.7 5.87 2.62 5.87 2.44 6.23 2.09 7.19 2 7.19 2.09 7.55 2.18 7.64 2.35 7.99 2.44 8.08 2.62 8.25 2.62 8.34 2.79 8.52 2.79 8.69 3.06 8.87 3.06 9.04 3.32 9.22 3.32 9.57 3.76 9.75 3.76 10.19 4.29 10.36 4.29 11.33 5.26 11.33 5.43 11.95 5.96 11.95 6.14 12.3 6.4 12.3 6.58 12.48 6.75 12.92 6.67 12.92 6.58 13.27 6.58 13.27 6.49 13.62 6.49 13.62 6.4 14.86 6.31 14.86 6.23 17.32 6.23 17.32 6.31 17.94 6.31 17.94 6.4 18.47 6.4 18.47 6.49 19.61 6.67 19.7 6.4 20.05 6.14 20.05 5.96 20.93 5.17 20.93 4.99 21.55 4.38 21.72 4.38 22.87 3.23 23.04 3.23 23.22 2.97 23.4 2.97 23.75 2.62 23.92 2.62 24.01 2.44 24.36 2.35 24.45 2.18 24.89 2.09 24.89 2 25.69 2 25.77 2.18 25.95 2.18 25.95 2.35 26.3 2.7 26.39 3.06 26.57 3.14 26.74 3.76 27.09 4.29 27.45 5.61 27.53 5.61 27.53 5.96 27.71 6.23 27.8 7.02 27.89 7.02 27.89 7.46 27.97 7.46 28.06 8.6 28.15 8.6 28.06 12.92 28.15 12.92 28.15 13.09 28.42 13.45 28.42 13.71 28.59 13.89 28.59 14.15 28.68 14.15 28.86 15.3 28.94 15.3 28.94 16.09 29.03 16.09 28.94 18.03 28.86 18.03 28.68 19.17 28.59 19.17 28.33 20.14 28.24 20.14 28.06 20.75 27.8 21.02 27.62 21.55 27.45 21.64 27.45 21.81 27.09 22.16 27.09 22.34 26.83 22.52 26.83 22.69 26.57 22.87 26.57 23.04 25.86 23.66 25.86 23.84 25.69 23.84 25.69 24.01 25.51 24.01 24.81 24.81 24.63 24.81 24.36 25.16 24.19 25.16 23.66 25.69 23.48 25.69 23.4 25.86 23.22 25.86 22.87 26.21 22.69 26.21 22.6 26.39 22.16 26.57 22.08 26.74 21.9 26.74 21.81 26.92 21.64 26.92 21.28 27.27 21.11 27.27 20.93 27.53 20.75 27.53 20.58 27.8 20.4 27.8 20.23 28.06 20.05 28.06 19.87 28.33 19.7 28.33 19.52 28.59 19.08 28.77 18.73 29.12 18.55 29.12 18.47 29.3 18.29 29.3 17.58 29.74 16.53 29.91 16.53 30 15.3 30 15.3 29.91 14.86 29.91 14.86 29.82 14.33 29.74 14.33 29.65 14.06 29.65 14.06 29.56 13.71 29.47 13.62 29.3 13.27 29.21 13.18 29.03 13.01 29.03 12.92 28.86 12.74 28.86 12.57 28.59 12.39 28.59 11.86 28.06 11.69 28.06 11.51 27.8 11.33 27.8 10.81 27.27 10.63 27.27 10.45 27.01 10.28 27.01 10.19 26.83 10.01 26.83 9.66 26.48 9.48 26.48 9.4 26.3 8.96 26.13 8.87 25.95 8.69 25.95 8.52 25.69 8.34 25.69 7.81 25.16 7.64 25.16 7.28 24.72 7.11 24.72 5.26 22.78 5.26 22.6 4.99 22.43 4.82 21.99 4.47 21.64 4.47 21.46 4.29 21.37 4.29 21.19 4.2 21.19 3.85 20.31 3.76 20.31 3.76 20.05 3.58 19.87 3.5 19.35 3.32 19.08 3.23 18.38 3.14 18.38ZM4.64 15.65L4.64 17.67 4.73 17.67 4.82 18.55 4.91 18.55 5.08 19.35 5.26 19.52 5.26 19.79 5.35 19.79 5.52 20.31 5.7 20.4 5.79 20.75 5.96 20.84 5.96 21.02 6.31 21.37 6.31 21.55 6.58 21.72 6.58 21.9 7.19 22.43 7.19 22.6 7.99 23.4 8.16 23.4 8.52 23.84 8.69 23.84 9.31 24.45 9.48 24.45 9.57 24.63 9.75 24.63 10.1 24.98 10.28 24.98 10.36 25.16 10.81 25.33 10.89 25.51 11.07 25.51 11.25 25.77 11.42 25.77 11.77 26.13 11.95 26.13 12.13 26.39 12.3 26.39 12.48 26.65 12.65 26.65 12.83 26.92 13.01 26.92 13.18 27.18 13.36 27.18 13.53 27.45 13.71 27.45 14.06 27.8 14.24 27.8 14.33 27.97 14.5 27.97 14.86 28.24 15.12 28.24 15.12 28.33 15.47 28.33 15.47 28.42 16.44 28.42 16.44 28.33 16.79 28.33 16.79 28.24 17.06 28.24 17.06 28.15 17.58 27.97 17.94 27.62 18.11 27.62 18.47 27.27 18.64 27.27 18.82 27.01 18.99 27.01 19.17 26.74 19.61 26.57 19.79 26.3 19.96 26.3 20.14 26.04 20.58 25.86 20.67 25.69 20.84 25.69 21.19 25.33 21.37 25.33 21.46 25.16 21.9 24.98 21.99 24.81 22.16 24.81 22.25 24.63 22.43 24.63 22.6 24.36 23.04 24.19 23.31 23.84 23.48 23.84 23.75 23.48 23.92 23.48 25.07 22.34 25.07 22.16 25.77 21.46 26.04 20.84 26.39 20.49 26.39 20.31 26.74 19.79 26.74 19.52 26.92 19.35 27.01 18.82 27.18 18.55 27.18 18.2 27.27 18.2 27.27 17.76 27.36 17.76 27.36 15.74 27.27 15.74 27.27 15.21 27.09 14.94 27.01 14.33 26.92 14.33 26.57 13.45 26.39 13.36 26.39 13.18 25.95 12.83 25.95 12.65 24.89 11.6 24.72 11.6 24.36 11.16 24.19 11.16 23.92 10.81 23.75 10.81 23.57 10.54 23.4 10.54 23.04 10.19 22.87 10.19 22.78 10.01 22.43 9.92 22.34 9.75 21.81 9.57 21.72 9.4 21.55 9.4 21.55 9.31 21.37 9.31 21.37 9.22 20.14 8.69 20.14 8.6 19.61 8.52 19.43 8.34 19.17 8.34 19.17 8.25 18.82 8.25 18.55 8.08 17.67 7.99 17.67 7.9 16.79 7.9 16.79 7.81 15.21 7.81 15.21 7.9 13.89 7.99 13.89 8.08 13.53 8.08 13.53 8.16 12.83 8.25 12.65 8.43 11.86 8.6 11.86 8.69 10.98 9.04 10.98 9.13 10.72 9.13 10.45 9.4 9.92 9.57 9.84 9.75 9.31 9.92 8.96 10.28 8.78 10.28 8.43 10.63 8.25 10.63 7.64 11.25 7.46 11.25 5.79 12.92 5.79 13.09 5.43 13.36 5.43 13.53 4.99 14.24 4.82 15.12 4.73 15.12 4.73 15.65ZM5.52 8.96L5.52 10.98 5.61 10.98 6.4 10.1 6.58 10.1 6.84 9.75 7.02 9.75 7.64 9.13 7.81 9.13 8.16 8.78 8.52 8.69 8.87 8.34 9.57 8.08 9.66 7.9 10.72 7.46 10.81 7.28 8.78 5.17 8.6 5.17 8.25 4.73 8.08 4.73 7.9 4.47 7.72 4.47 7.64 4.29 7.46 4.29 7.37 4.11 7.19 4.11 7.02 3.94 6.75 4.55 6.67 4.55 6.67 4.82 6.49 4.99 6.23 5.96 6.14 5.96 6.14 6.31 5.96 6.58 5.79 7.72 5.7 7.72 5.61 8.96ZM6.67 18.64L6.93 18.64 6.93 18.73 7.55 18.91 7.55 18.99 7.81 18.99 7.81 19.08 9.84 19.35 9.84 19.43 10.1 19.43 10.1 19.52 10.81 19.79 11.86 20.75 12.04 21.37 11.86 21.37 11.51 21.02 11.33 21.02 10.81 20.67 10.45 20.67 10.19 20.49 9.75 20.49 9.75 20.4 8.52 20.31 8.52 20.23 8.16 20.23 8.16 20.14 7.9 20.14 7.9 20.05 7.37 19.87 6.93 19.43 6.93 19.26 6.67 18.91ZM6.93 14.42L7.19 14.33 7.55 14.68 8.25 14.86 8.25 14.94 8.6 14.94 8.6 15.03 9.92 15.12 9.92 15.21 10.72 15.3 10.72 15.38 11.25 15.47 11.25 15.56 11.95 15.82 12.04 16 12.21 16 13.18 16.97 13.18 17.14 13.62 17.85 13.62 18.11 13.71 18.11 13.8 19.08 13.62 19.17 13.36 18.82 13.18 18.82 12.57 18.2 12.39 18.2 11.69 17.76 10.45 17.5 10.45 17.41 9.92 17.41 9.66 17.23 9.31 17.23 9.13 17.06 8.69 16.97 8.34 16.62 8.16 16.62 7.37 15.74 7.37 15.56 7.11 15.21 7.11 14.94 7.02 14.94ZM7.81 21.37L8.16 21.37 8.16 21.46 8.52 21.46 8.52 21.55 9.22 21.55 9.22 21.64 10.01 21.64 10.01 21.72 10.89 21.9 11.16 22.16 11.33 22.16 11.51 22.43 11.77 22.52 11.77 22.69 12.04 22.87 12.21 23.4 11.95 23.4 11.95 23.31 11.6 23.22 11.51 23.04 11.25 23.04 11.07 22.87 10.81 22.87 10.81 22.78 8.87 22.6 8.87 22.52 8.34 22.34 7.99 21.99ZM12.39 11.6L12.48 11.6 12.48 11.33 12.83 11.07 13.27 11.07 13.27 11.16 13.62 11.25 13.97 11.6 13.97 11.77 14.15 11.86 14.15 12.04 14.33 12.21 14.42 12.74 14.59 13.01 14.59 13.71 14.24 13.71 14.15 13.53 13.8 13.45 13.62 13.18 13.18 13.01 12.57 12.39 12.48 11.95 12.39 11.95ZM14.24 24.63L14.59 24.28 14.86 24.28 14.86 24.19 16.7 24.1 16.7 24.19 17.14 24.19 17.14 24.28 17.58 24.36 17.85 24.72 17.85 25.16 17.58 25.42 17.58 25.6 17.32 25.86 17.14 25.86 16.62 26.48 16.44 26.48 16.35 26.65 15.74 26.65 15.74 26.57 15.38 26.48 15.03 26.04 14.86 26.04 14.5 25.69 14.5 25.51 14.24 25.25ZM15.12 10.36L15.21 10.36 15.3 9.84 15.65 9.48 16.26 9.48 16.79 10.01 16.79 10.36 16.88 10.36 16.79 12.21 16.7 12.21 16.53 13.09 16.44 13.09 16.26 13.62 16 13.8 15.65 13.53 15.47 12.92 15.38 12.92 15.21 11.77 15.12 11.77ZM17.32 13.53L17.41 13.53 17.58 12.48 17.67 12.48 17.94 11.77 18.11 11.69 18.11 11.51 18.82 11.07 19.35 11.16 19.61 11.51 19.61 11.95 19.52 11.95 19.52 12.21 19.26 12.48 19.26 12.65 18.99 12.74 18.82 13.01 18.64 13.01 18.47 13.27 17.85 13.53 17.76 13.71 17.41 13.71ZM18.2 18.82L18.29 18.82 18.38 17.94 18.47 17.94 18.55 17.5 18.82 17.23 18.91 16.88 19.7 16.09 20.14 15.91 20.23 15.74 20.84 15.56 21.02 15.38 21.72 15.3 21.72 15.21 23.75 14.94 23.75 14.86 24.01 14.86 24.01 14.77 24.72 14.5 24.81 14.33 25.07 14.42 24.89 15.21 24.81 15.21 24.54 15.91 23.48 16.88 22.87 17.06 22.69 17.23 22.43 17.23 22.43 17.32 21.19 17.5 21.19 17.58 20.67 17.67 20.67 17.76 20.14 17.85 20.14 17.94 19.43 18.2 19.35 18.38 19.17 18.38 18.47 19.08 18.29 19.08ZM19.87 23.13L20.49 22.34 20.67 22.34 20.75 22.16 20.93 22.16 21.19 21.9 22.08 21.72 22.08 21.64 22.96 21.64 22.96 21.55 23.57 21.55 23.57 21.46 24.19 21.37 24.1 21.9 23.4 22.52 22.78 22.6 22.78 22.69 21.9 22.69 21.9 22.78 21.02 22.87 21.02 22.96 20.75 22.96 20.75 23.04 20.05 23.31 20.05 23.4 19.87 23.4ZM19.96 21.19L20.67 20.23 20.84 20.23 21.02 19.96 21.19 19.96 21.28 19.79 21.46 19.79 21.99 19.43 22.6 19.35 22.6 19.26 23.84 19.17 23.84 19.08 24.72 18.91 25.07 18.64 25.33 18.64 25.33 19.08 25.07 19.35 25.07 19.52 24.19 20.14 23.66 20.23 23.66 20.31 23.13 20.31 23.13 20.4 22.34 20.4 22.34 20.49 21.55 20.58 21.55 20.67 21.28 20.67 21.28 20.75 20.58 21.02 20.23 21.37 20.05 21.37ZM21.19 7.28L21.19 7.46 21.46 7.46 21.46 7.55 22.16 7.81 22.25 7.99 22.78 8.16 22.87 8.34 23.22 8.43 23.57 8.78 23.75 8.78 24.1 9.13 24.28 9.13 24.45 9.4 24.63 9.4 24.81 9.66 24.98 9.66 25.33 10.1 25.51 10.1 26.13 10.81 26.3 10.81 26.48 10.98 26.48 9.48 26.39 9.48 26.39 8.6 26.3 8.6 26.21 7.46 26.13 7.46 26.13 7.11 26.04 7.11 26.04 6.75 25.95 6.75 25.95 6.4 25.86 6.4 25.86 6.05 25.77 6.05 25.69 5.52 25.6 5.52 25.6 5.26 25.42 5.08 25.42 4.82 25.33 4.82 25.25 4.38 25.16 4.38 24.98 3.94 24.72 4.03 24.63 4.2 24.28 4.29 24.1 4.55 23.92 4.55 23.75 4.82 23.57 4.82 23.13 5.35 22.96 5.35Z\"/></g>",
  jednorozec:"<g fill=\"currentColor\" stroke=\"none\" fill-rule=\"evenodd\"><path d=\"M2.81 17.16L2.86 17.16 2.91 16.57 2.96 16.57 2.96 16.37 3.01 16.37 3.01 16.17 3.06 16.17 3.06 15.98 3.11 15.98 3.16 15.68 3.21 15.68 3.25 15.38 3.35 15.29 3.35 15.14 3.5 14.94 3.5 14.79 3.55 14.79 3.8 14.2 3.89 14.15 4.19 13.51 4.39 13.32 4.39 13.22 4.53 13.12 4.53 13.02 4.73 12.83 4.73 12.73 5.12 12.33 5.12 12.24 5.47 11.94 5.47 11.84 6.21 11.1 6.31 11.1 6.8 10.61 6.9 10.61 6.99 10.46 7.09 10.46 7.29 10.27 7.39 10.27 7.59 10.07 7.68 10.07 7.73 9.97 7.93 9.92 7.98 9.82 8.08 9.82 8.08 9.78 8.18 9.78 8.18 9.73 8.67 9.53 8.67 9.48 8.82 9.48 9.01 9.33 9.16 9.33 9.26 9.23 9.7 9.14 9.8 9.04 10 9.04 10.14 8.94 10.34 8.94 10.49 8.84 11.13 8.74 11.13 8.69 11.42 8.69 11.42 8.64 11.72 8.64 11.72 8.59 12.16 8.59 12.16 8.54 12.7 8.54 12.65 8.2 12.6 8.2 12.51 7.86 12.41 7.76 12.36 7.46 12.26 7.36 12.01 6.48 11.96 6.48 11.92 6.18 11.87 6.18 11.87 6.04 11.82 6.04 11.62 5.1 11.52 4.95 11.47 4.41 11.42 4.41 11.47 3.97 11.52 3.97 11.62 3.67 11.87 3.43 12.21 3.33 12.21 3.28 13 3.33 13.1 3.43 13.29 3.43 13.29 3.48 14.28 3.92 14.33 4.02 14.43 4.02 14.43 4.07 14.62 4.12 14.67 4.21 14.77 4.21 14.82 4.31 15.02 4.36 15.07 4.46 15.16 4.46 15.36 4.66 15.46 4.66 15.56 4.8 15.8 4.9 15.9 5.05 16 5.05 16.39 5.44 16.49 5.44 16.74 5.74 16.84 5.74 17.67 6.58 17.67 6.67 18.02 6.97 18.02 7.07 18.41 7.46 18.51 7.71 18.71 7.86 18.9 7.66 18.9 7.56 19.2 7.31 19.2 7.22 19.54 6.92 19.54 6.82 19.89 6.53 19.89 6.43 20.63 5.69 20.63 5.59 21.12 5.15 21.12 5.05 21.51 4.71 21.51 4.61 21.95 4.21 21.95 4.12 22.45 3.67 22.45 3.57 23.04 3.03 23.04 2.93 23.73 2.25 23.82 2.25 24.02 2.1 24.17 2.1 24.17 2.05 24.71 2 24.71 2.05 24.91 2.05 24.91 2.1 25.15 2.15 25.2 2.25 25.3 2.25 25.5 2.44 25.5 2.54 25.64 2.74 25.64 2.93 25.69 2.93 25.69 3.38 25.64 3.38 25.55 3.92 25.45 4.07 25.45 4.26 25.35 4.41 25.35 4.61 25.3 4.61 25.25 4.9 25.2 4.9 25.2 5.1 25.1 5.25 25.1 5.44 25.01 5.59 25.01 5.79 24.91 5.94 24.91 6.13 24.81 6.28 24.76 6.63 24.71 6.63 24.71 6.82 24.66 6.82 24.61 7.12 24.56 7.12 24.56 7.27 24.51 7.27 24.51 7.46 24.41 7.61 24.41 7.81 24.32 7.95 24.27 8.3 24.22 8.3 24.22 8.5 24.12 8.64 24.07 8.99 24.02 8.99 24.02 9.18 23.92 9.33 23.87 9.73 23.78 9.87 23.78 10.07 23.68 10.22 23.68 10.41 23.58 10.56 23.53 10.96 23.43 11.1 23.43 11.3 23.33 11.45 23.33 11.64 23.23 11.79 23.23 11.99 23.14 12.14 23.14 12.33 23.04 12.48 23.04 12.68 22.94 12.83 22.94 13.02 22.89 13.02 22.89 13.22 22.79 13.37 22.74 13.66 22.84 13.76 22.94 13.76 23.04 13.91 23.14 13.91 23.18 14.01 23.28 14.01 23.33 14.11 23.43 14.11 23.53 14.25 23.63 14.25 23.82 14.45 23.92 14.45 24.12 14.65 24.22 14.65 24.32 14.79 24.41 14.79 24.46 14.89 24.56 14.89 24.76 15.09 24.86 15.09 24.91 15.19 25.15 15.29 25.2 15.38 25.3 15.38 25.35 15.48 25.45 15.48 25.64 15.68 25.74 15.68 25.84 15.83 25.94 15.83 25.99 15.93 26.09 15.93 26.28 16.12 26.38 16.12 26.48 16.27 26.58 16.27 26.78 16.47 26.88 16.47 26.97 16.62 27.07 16.62 27.12 16.71 27.22 16.71 27.42 16.91 27.51 16.91 27.61 17.06 27.71 17.06 27.81 17.21 27.91 17.21 28.5 17.8 28.5 17.89 28.65 17.99 28.79 18.34 28.89 18.39 28.89 18.53 28.94 18.53 29.04 18.93 29.09 18.93 29.09 19.12 29.14 19.12 29.19 19.96 29.14 19.96 29.09 20.55 29.04 20.55 28.99 20.85 28.94 20.85 28.94 20.99 28.89 20.99 28.75 21.39 28.65 21.44 28.6 21.63 28.45 21.73 28.45 21.83 28.3 21.93 28.3 22.03 27.91 22.42 27.81 22.42 27.66 22.62 27.42 22.72 27.37 22.82 26.73 23.11 26.68 23.21 26.58 23.21 26.58 23.26 26.48 23.26 26.48 23.31 25.5 23.75 25.5 23.8 25.35 23.8 25.15 23.95 25.01 23.95 25.01 24 24.86 24 24.86 24.05 24.37 24.09 24.37 24.05 24.07 24.05 24.07 24 23.78 23.95 23.78 23.9 23.58 23.85 23.53 23.75 23.14 23.6 23.09 23.5 22.79 23.41 22.74 23.31 22.54 23.26 22.5 23.16 22.3 23.11 22.25 23.01 21.71 22.77 21.66 22.67 21.46 22.62 21.36 24.09 21.31 24.09 21.31 24.34 21.27 24.34 21.27 24.59 21.22 24.59 21.22 24.78 21.17 24.78 21.12 25.18 21.07 25.18 21.02 25.47 20.97 25.47 20.97 25.62 20.87 25.72 20.87 25.87 20.72 26.06 20.72 26.21 20.67 26.21 20.18 27.29 20.08 27.34 19.99 27.64 19.89 27.69 19.79 27.98 19.69 28.03 19.69 28.13 19.54 28.28 19.49 28.47 19.4 28.52 19.35 28.72 19.15 28.92 19.15 29.02 19 29.16 19 29.26 18.9 29.31 18.85 29.51 18.41 29.9 18.07 29.95 18.07 30 10.09 30 10.09 29.95 9.9 29.95 9.46 29.66 9.46 29.56 9.31 29.36 9.26 29.02 9.31 29.02 9.36 28.57 9.6 28.18 9.6 28.03 9.65 28.03 10.14 26.95 10 27 9.95 27.1 9.75 27.15 9.7 27.24 9.5 27.29 9.46 27.39 9.26 27.44 9.21 27.54 9.01 27.59 8.96 27.69 8.77 27.74 8.67 27.88 8.47 27.93 8.42 28.03 8.32 28.03 8.27 28.13 8.18 28.13 8.13 28.23 8.03 28.23 7.98 28.33 7.54 28.52 7.39 28.67 7.09 28.72 7.09 28.77 6.55 28.77 6.55 28.72 6.26 28.62 6.06 28.43 6.06 28.33 5.96 28.28 5.91 27.93 5.86 27.93 5.86 27.44 5.91 27.44 5.91 27.05 5.96 27.05 6.01 26.56 6.06 26.56 6.06 26.36 6.11 26.36 6.16 26.06 6.21 26.06 6.26 25.77 6.31 25.77 6.36 25.47 6.45 25.37 6.5 25.13 6.55 25.13 6.55 24.98 6.6 24.98 7.29 23.5 7.39 23.46 7.44 23.26 7.54 23.21 7.59 23.01 7.34 23.06 7.24 23.16 7.09 23.16 6.8 23.36 6.65 23.36 6.45 23.5 6.31 23.5 6.31 23.55 6.21 23.55 6.01 23.7 5.86 23.7 5.76 23.8 5.62 23.8 5.42 23.95 5.12 24 5.12 24.05 4.88 24.05 4.88 24.09 4.39 24 4.34 23.9 4.24 23.9 4.04 23.7 3.94 23.36 3.89 23.36 3.89 22.77 3.94 22.77 4.04 21.93 4.09 21.93 4.14 21.63 4.19 21.63 4.19 21.44 4.24 21.44 4.29 21.14 4.34 21.14 4.34 20.99 4.39 20.99 4.44 20.7 4.49 20.7 4.53 20.45 4.63 20.36 4.63 20.21 4.73 20.11 4.73 19.96 4.78 19.96 4.78 19.86 4.93 19.67 4.93 19.52 4.98 19.52 5.08 19.22 5.17 19.17 5.42 18.58 5.52 18.53 5.67 18.14 5.42 18.19 5.32 18.29 5.17 18.29 5.17 18.34 4.83 18.44 4.73 18.53 4.58 18.53 4.49 18.63 4.04 18.73 4.04 18.78 3.5 18.78 3.4 18.68 3.25 18.68 2.91 18.29 2.86 17.94 2.81 17.94ZM4.73 16.52L4.73 16.66 4.88 16.66 4.88 16.62 5.12 16.57 5.22 16.47 5.37 16.47 5.47 16.37 5.76 16.32 5.96 16.17 6.26 16.12 6.36 16.02 6.65 15.98 6.75 15.88 7.04 15.83 7.04 15.78 7.34 15.73 7.44 15.63 7.63 15.63 7.63 15.58 8.18 15.58 8.18 15.63 8.37 15.68 8.57 15.88 8.62 16.12 8.67 16.12 8.67 16.57 8.62 16.57 8.52 16.86 8.32 17.01 8.22 17.25 8.08 17.35 7.98 17.6 7.78 17.8 7.78 17.89 7.68 17.94 7.63 18.14 7.54 18.19 7.49 18.39 7.39 18.44 7.34 18.63 7.24 18.68 7.24 18.78 7.19 18.78 6.6 20.06 6.55 20.06 6.55 20.21 6.36 20.5 6.36 20.65 6.31 20.65 6.26 20.9 6.21 20.9 6.21 21.04 6.16 21.04 6.16 21.19 6.11 21.19 6.06 21.44 6.01 21.44 6.01 21.63 5.96 21.63 5.91 21.83 6.21 21.78 6.5 21.59 6.65 21.59 6.85 21.44 6.99 21.44 6.99 21.39 7.24 21.34 7.34 21.24 7.49 21.24 7.59 21.14 7.88 21.09 7.98 20.99 8.42 20.9 8.52 20.8 9.26 20.6 9.41 20.5 10 20.5 10 20.55 10.19 20.6 10.49 20.95 10.49 21.14 10.54 21.14 10.49 21.59 10.29 21.78 10.29 21.88 10.14 21.98 10.14 22.08 9.95 22.27 9.95 22.37 9.8 22.47 9.7 22.72 9.5 22.91 9.5 23.01 9.41 23.06 9.36 23.26 9.16 23.46 9.11 23.65 9.01 23.7 8.86 24.09 8.77 24.14 8.77 24.29 8.62 24.44 8.52 24.78 8.27 25.18 8.27 25.33 8.13 25.52 8.08 25.82 8.03 25.82 7.93 26.21 7.88 26.21 7.88 26.36 7.93 26.36 8.08 26.21 8.18 26.21 8.22 26.11 8.32 26.11 8.37 26.01 8.47 26.01 8.52 25.92 8.62 25.92 8.67 25.82 9.01 25.67 9.06 25.57 9.16 25.57 9.31 25.42 9.5 25.37 9.55 25.28 9.75 25.23 9.8 25.13 9.9 25.13 9.9 25.08 10.19 24.98 10.24 24.88 10.93 24.59 10.98 24.49 11.37 24.34 11.52 23.8 11.57 23.8 11.57 23.6 11.62 23.6 11.67 23.01 11.72 23.01 11.72 22.03 11.67 22.03 11.67 21.73 11.62 21.73 11.52 21.14 11.47 21.14 11.37 20.75 11.33 20.75 11.03 20.06 10.93 20.01 10.88 19.81 10.78 19.76 10.78 19.67 10.59 19.47 10.59 19.37 10.49 19.32 10.49 19.22 10.44 19.22 10.39 19.03 10.29 18.98 10.29 18.88 10.09 18.58 10.09 18.44 9.9 18.14 9.8 17.7 9.7 17.6 9.7 17.45 9.65 17.45 9.65 17.25 9.55 17.11 9.46 16.42 9.41 16.42 9.41 16.02 9.36 16.02 9.36 14.6 9.41 14.6 9.41 14.2 9.46 14.2 9.46 13.96 9.5 13.96 9.6 13.37 9.65 13.37 9.75 12.92 9.85 12.83 9.85 12.68 9.95 12.58 9.95 12.43 10 12.43 10.19 11.94 10.29 11.89 10.49 11.45 10.59 11.4 10.69 11.15 10.83 11.05 10.83 10.96 11.03 10.81 11.03 10.71 11.13 10.61 10.54 10.71 10.54 10.76 10.24 10.81 10.24 10.86 9.95 10.91 9.95 10.96 9.65 11.01 9.55 11.1 9.41 11.1 9.11 11.3 8.96 11.3 8.91 11.4 8.77 11.4 8.72 11.5 8.42 11.6 8.37 11.69 8.27 11.69 8.13 11.84 8.03 11.84 7.98 11.94 7.88 11.94 7.54 12.28 7.44 12.28 7.09 12.68 6.99 12.68 6.99 12.78 6.9 12.78 6.9 12.88 6.26 13.51 6.26 13.61 6.11 13.71 6.11 13.81 5.96 13.91 5.96 14.01 5.76 14.2 5.72 14.4 5.62 14.45 5.62 14.55 5.57 14.55 5.52 14.75 5.42 14.79 5.42 14.89 5.22 15.19 5.22 15.34 5.03 15.63 5.03 15.78 4.93 15.88 4.88 16.17 4.78 16.32 4.78 16.52ZM11.13 14.55L11.13 15.98 11.18 15.98 11.18 16.27 11.23 16.27 11.23 16.47 11.28 16.47 11.33 16.86 11.37 16.86 11.42 17.16 11.47 17.16 11.47 17.3 11.57 17.4 11.57 17.55 11.72 17.75 11.72 17.89 11.77 17.89 11.92 18.29 12.01 18.34 12.11 18.63 12.21 18.68 12.31 18.98 12.41 19.03 12.41 19.12 12.46 19.12 12.9 20.11 12.95 20.11 12.95 20.26 13.05 20.36 13.05 20.5 13.1 20.5 13.2 20.9 13.24 20.9 13.34 21.59 13.39 21.59 13.39 21.93 13.44 21.93 13.44 23.41 13.39 23.41 13.39 23.75 13.34 23.75 13.34 24.05 13.29 24.05 13.29 24.24 13.24 24.24 13.2 24.64 13.15 24.64 13.1 24.93 13.05 24.93 13.05 25.08 12.95 25.18 12.95 25.33 12.85 25.42 12.85 25.57 12.8 25.57 12.8 25.67 12.75 25.67 12.56 26.16 12.51 26.16 12.51 26.31 12.46 26.31 12.46 26.41 12.41 26.41 12.11 27.1 12.06 27.1 12.06 27.24 12.01 27.24 12.01 27.34 11.96 27.34 11.96 27.44 11.92 27.44 11.57 28.18 17.48 28.18 17.57 28.08 17.57 27.98 17.67 27.93 17.72 27.74 17.82 27.69 17.82 27.59 17.92 27.54 17.97 27.34 18.07 27.29 18.12 27.1 18.31 26.9 18.51 26.46 18.61 26.41 18.61 26.31 18.66 26.31 19.05 25.42 19.1 25.42 19.1 25.28 19.2 25.18 19.4 24.44 19.44 24.44 19.54 23.8 19.59 23.8 19.59 23.46 19.64 23.46 19.64 22.96 19.69 22.96 19.69 20.8 19.74 20.8 19.79 20.55 20.08 20.26 20.33 20.21 20.33 20.16 20.53 20.16 20.53 20.11 21.02 20.21 21.17 20.36 21.27 20.36 21.31 20.45 21.41 20.45 21.46 20.55 21.66 20.6 21.71 20.7 21.81 20.7 21.95 20.85 22.15 20.9 22.2 20.99 22.3 20.99 22.35 21.09 22.99 21.39 23.04 21.49 23.33 21.59 23.38 21.68 23.68 21.78 23.73 21.88 24.02 21.98 24.07 22.08 24.27 22.13 24.41 22.27 24.66 22.22 24.66 22.18 25.74 21.68 25.79 21.59 26.28 21.39 26.48 21.19 26.58 21.19 27.07 20.7 27.07 20.6 27.17 20.55 27.17 20.45 27.32 20.26 27.42 19.67 27.37 19.67 27.32 19.27 27.27 19.27 27.22 19.08 27.12 19.03 27.12 18.93 26.78 18.58 26.68 18.58 26.58 18.44 26.48 18.44 26.28 18.24 26.19 18.24 25.99 18.04 25.89 18.04 25.79 17.89 25.69 17.89 25.5 17.7 25.4 17.7 25.2 17.5 25.1 17.5 24.91 17.3 24.81 17.3 24.76 17.21 24.66 17.21 24.56 17.06 24.46 17.06 24.27 16.86 24.17 16.86 24.07 16.71 23.73 16.57 23.63 16.42 23.53 16.42 23.48 16.32 23.38 16.32 23.18 16.12 23.09 16.12 22.99 15.98 22.89 15.98 22.84 15.88 22.74 15.88 22.54 15.68 22.45 15.68 22.35 15.53 22.1 15.43 22.05 15.34 21.95 15.34 21.76 15.14 21.66 15.14 21.31 14.79 21.31 14.7 21.17 14.6 21.17 14.5 21.02 14.3 20.97 14.01 20.92 14.01 20.87 13.71 20.77 13.61 20.72 13.37 20.67 13.37 20.67 13.22 20.58 13.12 20.58 12.97 20.53 12.97 20.23 12.28 20.13 12.24 20.13 12.14 19.94 11.94 19.94 11.84 19.84 11.79 19.84 11.69 18.8 10.66 18.71 10.66 18.51 10.46 18.41 10.46 18.36 10.37 18.26 10.37 18.26 10.32 17.77 10.12 17.77 10.07 17.62 10.07 17.53 9.97 17.33 9.97 17.18 9.87 16.74 9.82 16.74 9.78 16.49 9.78 16.49 9.73 15.41 9.73 15.41 9.78 15.11 9.78 15.11 9.82 14.92 9.82 14.77 9.92 14.57 9.92 14.47 10.02 14.33 10.02 14.33 10.07 14.13 10.12 14.08 10.22 13.79 10.32 13.59 10.51 13.49 10.51 12.51 11.45 12.51 11.55 12.36 11.64 12.36 11.74 12.21 11.84 12.21 11.94 12.01 12.14 11.96 12.33 11.87 12.38 11.87 12.48 11.82 12.48 11.62 12.97 11.57 12.97 11.57 13.12 11.47 13.22 11.42 13.51 11.33 13.66 11.33 13.86 11.28 13.86 11.28 14.06 11.23 14.06 11.23 14.25 11.18 14.25 11.18 14.55ZM13.34 5.44L13.39 5.64 13.44 5.64 13.49 5.99 13.54 5.99 13.54 6.18 13.59 6.18 13.64 6.48 13.69 6.48 13.69 6.63 13.74 6.63 13.74 6.77 13.83 6.87 13.88 7.17 14.03 7.36 14.13 7.76 14.18 7.76 14.28 8.05 14.38 8.1 14.38 8.2 14.82 8.15 14.82 8.1 15.02 8.1 15.02 8.05 15.41 8.05 15.41 8 16.49 8 16.49 8.05 16.64 8.05 16.54 7.95 16.54 7.86 16.15 7.51 16.15 7.41 16.05 7.41 15.56 6.87 15.46 6.87 15.02 6.43 14.92 6.43 14.82 6.28 14.72 6.28 14.33 5.94 13.98 5.79 13.93 5.69 13.64 5.59 13.49 5.44ZM18.02 13.81L18.07 13.81 18.12 13.61 18.36 13.37 18.51 13.37 18.51 13.32 19.05 13.37 19.1 13.47 19.2 13.47 19.2 13.56 19.35 13.66 19.35 13.81 19.4 13.81 19.35 14.35 19.25 14.4 19.25 14.5 19.15 14.6 19.05 14.6 18.95 14.7 18.46 14.7 18.12 14.45 18.07 14.2 18.02 14.2ZM19.79 9.23L20.08 9.53 20.18 9.53 20.43 9.82 20.53 9.82 20.53 9.92 21.07 10.41 21.07 10.51 21.31 10.76 21.31 10.86 21.61 11.15 21.76 10.46 21.86 10.32 21.86 10.12 21.95 9.97 22 9.58 22.05 9.58 22.2 8.89 22.3 8.74 22.35 8.35 22.4 8.35 22.45 8.05 22.5 8.05 22.5 7.86 22.59 7.71 22.64 7.36 22.69 7.36 22.69 7.17 22.74 7.17 22.79 6.87 22.84 6.87 22.84 6.67 22.89 6.67 22.94 6.38 22.99 6.38 22.99 6.18 23.04 6.18 23.33 5.15 22.79 5.69 22.79 5.79 22.5 6.04 22.5 6.13 22.1 6.48 22.1 6.58 21.76 6.87 21.76 6.97 21.41 7.27 21.41 7.36 21.17 7.56 21.17 7.66 20.87 7.91 20.87 8 20.63 8.2 20.63 8.3 20.38 8.5 20.38 8.59 20.08 8.84 20.08 8.94Z\"/></g>",
  custom:'<path d="M5 8h7m6 0h9M5 16h14m6 0h2M5 24h3m6 0h13"/><circle cx="15" cy="8" r="3"/><circle cx="22" cy="16" r="3"/><circle cx="11" cy="24" r="3"/>'
 };
 return '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[id]+'</svg>';
}
function normalizeAppearance(value) {
  const result={showBreaks:true,showLecturers:false,theme:'dark',colors:{}};
  if(!value||typeof value!=='object'||Array.isArray(value))value={};
  if(typeof value.showBreaks==='boolean')result.showBreaks=value.showBreaks;
  if(typeof value.showLecturers==='boolean')result.showLecturers=value.showLecturers;
  if(['light','dark','custom'].includes(value.theme))result.theme=value.theme;
  const cleanColors=colors=>{const clean={};if(colors&&typeof colors==='object'&&!Array.isArray(colors))for(const key of APPEARANCE_COLOR_KEYS){const color=colors[key];if(typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color))clean[key]=color.toLowerCase();}return clean;};
  result.colors=cleanColors(value.colors);
  if(result.theme==='custom'&&!result.colors.background)result.theme='dark';
  const known=id=>APPEARANCE_SKINS.some(skin=>skin.id===id);
  if(known(value.skin)||value.skin==='custom')result.skin=value.skin;
  const saved=value.customSkin;
  if(saved&&typeof saved==='object'&&!Array.isArray(saved)){
    const colors=cleanColors(saved.colors),theme=['light','dark','custom'].includes(saved.theme)?saved.theme:'dark';
    result.customSkin={base:known(saved.base)?saved.base:null,theme:theme==='custom'&&!colors.background?'dark':theme,colors};
  }
  // Old preferences become a saved custom skin without changing their colors.
  if(!result.skin&&Object.keys(result.colors).length)result.skin='custom';
  const edit=value.editBase;
  if(edit&&typeof edit==='object'&&!Array.isArray(edit)&&(known(edit.skin)||edit.skin==='custom')){
    const colors=cleanColors(edit.colors),theme=['light','dark','custom'].includes(edit.theme)?edit.theme:'dark';
    const original={skin:edit.skin,theme:theme==='custom'&&!colors.background?'dark':theme,colors};
    if(original.skin===result.skin&&(original.theme!==result.theme||APPEARANCE_COLOR_KEYS.some(key=>original.colors[key]!==result.colors[key])))result.editBase=original;
  }
  // Keep the stored IDs and custom edits; upgrade only untouched old presets.
  const preset=APPEARANCE_SKINS.find(skin=>skin.id===result.skin);
  if(preset?.previousColors&&!result.editBase){
    const empty=!Object.keys(result.colors).length;
    const unchanged=result.theme==='custom'&&APPEARANCE_COLOR_KEYS.every(key=>result.colors[key]===preset.previousColors[key]);
    if(empty||unchanged){result.theme='custom';result.colors={...preset.colors};}
  }
  if(result.skin==='custom'&&!result.customSkin){const original=result.editBase||result;result.customSkin={base:null,theme:original.theme,colors:{...original.colors}};}
  if(!result.skin){const preset=APPEARANCE_SKINS.find(skin=>skin.id===(result.theme==='light'?'papier':'grafit'));result.skin=preset.id;result.theme='custom';result.colors={...preset.colors};}
  return result;
}
function loadAppearance(){
  try{if(Keychain.contains(APPEARANCE_KEY)){const raw=Keychain.get(APPEARANCE_KEY);if(raw.length<=4096)return normalizeAppearance(JSON.parse(raw));}}catch(e){}
  return normalizeAppearance(null);
}
function saveAppearance(value){
  if(demoSessionActive)return;
  if(value&&typeof value==='object'&&!Array.isArray(value))Keychain.set(APPEARANCE_KEY,JSON.stringify(normalizeAppearance(value)));
}
function makeHTML(data, syncing) {
const view={events:data.events,metadata:data.metadata?{lastSync:data.metadata.lastSync}:null};
const skinButtons=APPEARANCE_SKINS.map(skin=>{
 const title=skin.name+(skin.japanese?' — '+skin.japanese+'（'+skin.reading+'）':'');
 return '<button type="button" class="skin-choice" data-skin="'+skin.id+'" title="'+title+'" aria-label="Skórka '+skin.name+'" aria-pressed="false" onclick="selectSkin(\''+skin.id+'\')">'+skinIcon(skin.id)+'</button>';
}).join('');
return `<!DOCTYPE html><html lang="pl"><head><title>PJATK — plan zajęć</title><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
:root{color-scheme:light dark;--background:#f2f2f7;--card:#fff;--text:#171717;--secondary:#68686e;--accent:#3478f6}
:root[data-theme=dark]{--background:#111;--card:#202020;--text:#f5f5f5;--secondary:#a0a0a0;--accent:#5895ff}
*{box-sizing:border-box}html{touch-action:manipulation}body{margin:0;padding:18px;background:var(--background);color:var(--text);font-family:-apple-system,sans-serif}h1{font-size:30px;margin:8px 0 6px}.sync{font-size:12px;color:var(--secondary);margin-bottom:8px}.status{font-size:13px;color:var(--accent);min-height:18px;margin-bottom:12px}.status.warning{color:#e58a00}.navigation{display:flex;align-items:center;justify-content:space-between;gap:12px}button{border:none;border-radius:12px;padding:10px 18px;background:var(--card);color:var(--accent);font-size:20px}button:disabled{opacity:.3}.date{text-align:center;font-size:17px;font-weight:600}.counter{color:var(--secondary);margin:14px 0;font-size:13px}.card{background:var(--card);padding:13px 15px;margin-bottom:9px;border-radius:14px;border-left:4px solid var(--accent)}.exercise{border-left-color:#34c759}.time{color:var(--secondary);font-size:13px;margin-bottom:5px}.subject{font-size:21px;font-weight:700;margin-bottom:4px}.details{font-size:14px;color:var(--secondary)}

.date-tools{display:flex;gap:8px;margin-top:12px}.date-tools button{flex:1;font-size:15px;min-height:44px;padding:8px 10px}.calendar{background:var(--card);border-radius:14px;padding:12px;margin-top:10px}.calendar[hidden]{display:none}.month-nav{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:4px}.month-nav button{min-width:44px;min-height:44px;padding:6px 12px}.month-title{font-size:16px;font-weight:600;text-align:center}.calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;text-align:center}.weekday{font-size:11px;color:var(--secondary);padding:5px 0}.calendar-grid button{position:relative;font-size:15px;padding:4px 0;min-height:44px;border-radius:9px;color:var(--text);background:transparent}.calendar-grid button.has-class{font-weight:700;color:var(--accent)}.calendar-grid button.has-class::after{content:'';position:absolute;bottom:3px;left:calc(50% - 2px);width:4px;height:4px;border-radius:50%;background:currentColor}.calendar-grid button.today{outline:1px solid var(--accent);outline-offset:-2px}.calendar-grid button.selected{background:var(--accent);color:#fff}.empty{padding:24px 12px;text-align:center;color:var(--secondary)}
.settings{background:var(--card);border-radius:14px;padding:14px;margin:10px 0}.settings[hidden],.settings button[hidden]{display:none}.settings button{display:block;width:100%;text-align:left;font-size:15px;min-height:44px;padding:10px 0}.settings button.danger{color:#e5484d}.settings p{font-size:13px;color:var(--secondary);overflow-wrap:anywhere;margin:8px 0}.header-actions{display:flex;gap:6px;align-items:center}.header-actions button{font-size:14px;padding:10px 12px}.header-actions #settingsToggle{font-size:20px;padding:8px 12px}

/* Kolor rodzaju zajęć jest niezależny od ich statusu. */
.card{--lesson-color:var(--accent);border-left-color:var(--lesson-color)}
.card.exercise{--lesson-color:#34c759}
.card.finished{opacity:.64}
.card.current{background:#fff5da;box-shadow:inset 0 0 0 2px #b77900}
.card.upcoming{box-shadow:inset 0 0 0 1px var(--lesson-color)}
.lesson-status{font-size:12px;font-weight:600;margin-top:9px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;color:var(--secondary)}
.current .lesson-status{color:#805400}.upcoming .lesson-status{color:var(--lesson-color)}
.current .lesson-status span:first-child{background:#805400;color:#fff;padding:5px 9px;border-radius:6px;font-weight:700;letter-spacing:.3px}
.lesson-progress{height:7px;border-radius:5px;background:#e8d9b3;overflow:hidden;margin-top:10px}.lesson-progress span{display:block;height:100%;background:#b77900;border-radius:5px}
[data-theme=dark] .card.current{background:#30291b;box-shadow:inset 0 0 0 2px #ffc14d}[data-theme=dark] .current .lesson-status{color:#ffd17a}[data-theme=dark] .current .lesson-status span:first-child{background:#ffc14d;color:#201707}[data-theme=dark] .lesson-progress{background:#4b3b22}[data-theme=dark] .lesson-progress span{background:#ffc14d}

/* Compact layout: only the content area scrolls. */
html,body{height:100%;overflow:hidden}body{display:flex;flex-direction:column;padding:0 16px max(10px,env(safe-area-inset-bottom));height:100dvh} .topbar{flex:none;max-height:55%;overflow-y:auto;padding-top:max(8px,env(safe-area-inset-top));background:var(--background);z-index:2} .title-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}h1{font-size:1.35rem;margin:0}.header-actions button{min-width:44px;min-height:44px}.header-actions #settingsToggle{display:grid;place-items:center;padding:8px 10px}.header-actions svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7}.sync{font-size:.75rem;margin:3px 0 0}.status{font-size:.75rem;min-height:0;margin:3px 0 7px}.status:empty,.sync:empty{display:none}.navigation{gap:6px}.navigation button{min-height:44px;min-width:44px;padding:4px 12px}.date{font-size:1rem}.date-tools{margin-top:5px}.date-tools button{font-size:.875rem;min-height:44px}.counter{margin:8px 0;font-size:.8rem} .content{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:2px 0 8px;touch-action:pan-y pinch-zoom}.card{padding:10px 12px;margin-bottom:8px}.time{font-size:.875rem;margin-bottom:3px}.subject{font-size:1.05rem;margin-bottom:3px;line-height:1.25;overflow-wrap:anywhere}.subject.long{font-size:.96rem}.subject.very-long{font-size:.9rem}.lecturer{font-size:.875rem;color:var(--secondary);margin-top:3px;overflow-wrap:anywhere}.details{font-size:.875rem}.lesson-status{font-size:.8rem;margin-top:6px}.lesson-progress{margin-top:7px}.card.finished{opacity:1;background:var(--finished-bg);border-left-color:var(--lesson-color)}.card.finished .subject{color:var(--secondary)}.card.finished .time,.card.finished .details,.card.finished .lesson-status{color:var(--secondary)}:root{--finished-bg:#e9e9ee;--accent:#245dc1;--secondary:#58585f}.card.exercise{--lesson-color:#21863c}.status.warning{color:#8a5000}.settings{margin:0;padding:16px;width:100%;max-width:540px;max-height:85%;overflow:auto;border:0;color:var(--text);background:var(--card);border-radius:20px 20px 0 0;position:fixed;inset:auto 0 0;margin-inline:auto;padding-bottom:max(20px,env(safe-area-inset-bottom))}.settings::backdrop{background:rgba(0,0,0,.55)}.settings:not([open]){display:none}.settings-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.settings .close-settings{width:auto;padding:8px 12px;text-align:center}.settings label{display:block;font-size:.875rem;margin-top:12px}.settings select{width:100%;min-height:44px;font:inherit;color:var(--text);background:var(--background);border:1px solid var(--secondary);border-radius:8px;padding:6px}.settings p,.settings button{font-size:.875rem}.calendar{margin:0 0 8px}.calendar-grid button{font-size:.875rem}.month-title{font-size:1rem}.weekday{font-size:.7rem}.calendar-grid button.selected{background:#245dc1;color:white}.empty{font-size:1rem}button:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
:root[data-theme=dark]{--finished-bg:#1a1a1a;--secondary:#aaa;--accent:#5895ff}[data-theme=dark] .status.warning{color:#ffc14d}[data-theme=dark] .calendar-grid button.selected{background:#245dc1;color:white}
/* Compact two-row navigation; keep touch targets at 44px. */
.topbar{padding-top:max(2px,env(safe-area-inset-top));padding-bottom:4px;max-height:55%;overflow-y:auto}
.title-row{gap:4px;flex-wrap:wrap}h1{font-size:1.15rem;line-height:1.15}.header-actions{gap:3px}.header-actions button{background:transparent;padding:4px 8px;min-width:44px;min-height:44px}.header-actions #settingsToggle{padding:4px 8px}.header-actions #refresh{display:grid;place-items:center}.header-actions #todayButton{font-size:.875rem}
.sync,.status{font-size:.72rem;line-height:1.2;margin:0 0 2px}.status.warning{margin-bottom:4px}.navigation{gap:4px}.navigation button{background:transparent}.navigation .date{flex:1;min-width:0;min-height:44px;color:var(--text);font-family:inherit;font-size:1rem;font-weight:600;padding:8px 10px;line-height:1.3;background:var(--action-surface);border:1px solid var(--action-border);border-radius:12px;overflow-wrap:anywhere}.navigation .date::after{content:'';display:inline-block;width:7px;height:7px;margin-left:9px;border-right:2px solid var(--accent);border-bottom:2px solid var(--accent);transform:translateY(-2px) rotate(45deg);vertical-align:middle}.navigation .date[aria-expanded=true]{border-color:var(--accent)}.navigation .date[aria-expanded=true]::after{transform:translateY(2px) rotate(225deg)}.navigation .date:active{background:var(--action-border)}.counter{margin:4px 0 7px}.content{overflow-x:hidden}.calendar{margin-top:4px}
/* Three adjacent day pages; independent vertical scrolling. */
.content{display:flex;flex-direction:column;overflow:hidden;touch-action:pan-y pinch-zoom}
.calendar{flex:1;min-height:0;max-height:none;overflow-y:auto;overscroll-behavior:contain}
/* Cover the plan without zeroing its dimensions or rebuilding its scroll containers. */
.content{position:relative}
.content.calendar-open>.calendar{position:absolute;inset:2px 0 8px;margin:0;display:flex;flex-direction:column;z-index:1}
.content.calendar-open>.pager,.content.calendar-open>.week-view{visibility:hidden;pointer-events:none}
.calendar-open .month-nav{flex:none}.calendar-open .month-title{flex:1;min-width:0;overflow-wrap:anywhere}
.month-viewport{flex:1 0 auto;min-width:0;display:flex;overflow:hidden;touch-action:pan-y pinch-zoom}
.month-track{display:flex;width:100%;min-width:0;transform:translate3d(-100%,0,0);touch-action:pan-y pinch-zoom}
.calendar-open .month-track>.calendar-grid{flex:0 0 100%;min-width:0;grid-template-rows:auto repeat(var(--calendar-weeks,6),minmax(44px,1fr))}
.month-track>.calendar-grid{padding:4px}.month-track>.calendar-grid[aria-hidden=true]{pointer-events:none}
.month-viewport.dragging{user-select:none;-webkit-user-select:none}
.calendar-grid button{min-width:0}
.pager{flex:1;min-height:0;overflow:hidden;touch-action:pan-y pinch-zoom;position:relative}
.day-track{display:flex;width:100%;height:100%;transform:translate3d(-100%,0,0);will-change:transform;touch-action:pan-y pinch-zoom}
.day-page{flex:0 0 100%;min-width:0;height:100%;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;touch-action:pan-y pinch-zoom;padding:0 0 8px}
.day-page[aria-hidden=true]{pointer-events:none}
.pager.dragging{user-select:none;-webkit-user-select:none}
:root{--break-color:#8b5e0b;--break-background:#fff6e5}
:root[data-theme=dark]{--break-color:#e5b35b;--break-background:#211c14}
.break-card{margin:0 0 8px;padding:9px 12px;border:1px dashed var(--secondary);border-radius:12px;color:var(--secondary)}
.break-title{display:flex;align-items:center;gap:7px;font-size:.875rem;font-weight:600;line-height:1.3}.break-icon{display:inline-flex;flex:none;color:var(--break-ink,var(--break-color))}.break-icon svg{display:block;width:1.15em;height:1.15em}.break-card .time{font-size:.8rem;margin:3px 0 0}.break-status{font-size:.8rem;font-weight:600;margin-top:5px}
.break-progress{height:7px;margin-top:8px;border-radius:5px;background:var(--break-progress-track);overflow:hidden}.break-progress span{display:block;height:100%;border-radius:5px;background:var(--break-ink,var(--break-color))}
.break-card.current{border-style:solid;border-color:var(--break-color);background:var(--break-background)}.break-card.current .break-title,.break-card.current .break-status{color:var(--break-ink,var(--break-color))}
.card{--lesson-color:var(--lecture-color);--lesson-ink:var(--lecture-ink)}.card.exercise{--lesson-color:var(--exercise-color);--lesson-ink:var(--exercise-ink)}.upcoming .lesson-status{color:var(--lesson-ink)}
[data-theme] .card.current{background:var(--current-background);box-shadow:inset 0 0 0 2px var(--current-color)}[data-theme] .card.current .lesson-status{color:var(--current-ink)}[data-theme] .card.current .lesson-status span:first-child{background:var(--current-badge);color:var(--current-badge-ink)}[data-theme] .card.current .lesson-progress{background:var(--current-track)}[data-theme] .card.current .lesson-progress span{background:var(--current-fill)}
.color-setting[for=currentColor] .color-preview{background:var(--current-color)}
.settings .appearance-switch,.settings .color-setting{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;margin:6px 0}.appearance-switch input{width:24px;height:24px;flex:none;accent-color:var(--accent)}.color-preview{display:block;position:relative;width:56px;height:44px;border:1px solid var(--secondary);border-radius:8px;flex:none;overflow:hidden}.color-preview input[type=color]{position:absolute;inset:0;width:100%;height:100%;opacity:0}.color-setting[for=lectureColor] .color-preview{background:var(--lecture-color)}.color-setting[for=exerciseColor] .color-preview{background:var(--exercise-color)}.color-setting[for=breakColor] .color-preview{background:var(--break-color)}.color-preview:focus-within{outline:2px solid var(--accent);outline-offset:2px}.settings fieldset{border:0;padding:0;margin:16px 0 0;min-width:0}.settings legend{font-size:.875rem;font-weight:600}.settings .appearance-help{font-size:.75rem}.settings input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
:root{color-scheme:light;--action-surface:#e8ecf3;--action-border:#b4bdcb;--action-icon:#35455e;--action-primary:#2865c8;--action-ink:#fff}
:root[data-theme=dark]{color-scheme:dark;--action-surface:#292e37;--action-border:#525d6d;--action-icon:#d1d9e7}
.header-actions button,.settings .close-settings{font-family:inherit;line-height:1.2}
.header-actions{gap:2px}.header-actions button{position:relative;isolation:isolate;display:grid;place-items:center;min-width:44px;min-height:44px;padding:0;border:0;border-radius:10px;background:transparent;color:var(--action-icon)}.header-actions button::before{content:'';position:absolute;inset:6px;z-index:-1;background:var(--action-surface);border:1px solid var(--action-border);border-radius:9px}.header-actions #settingsToggle,.header-actions #refresh{padding:0;width:44px}.header-actions svg{width:16px;height:16px;stroke-width:1.8}.header-actions #todayButton{padding:0 10px;font-size:.8125rem;font-weight:600;color:var(--action-ink)}.header-actions #todayButton::before{inset:6px 0;background:var(--action-primary);border-color:var(--action-primary);border-radius:999px}
.settings{padding-top:0}.settings-head{position:sticky;top:0;z-index:3;margin:0 -16px;padding:16px 16px 8px;background:var(--card);box-shadow:0 5px 0 var(--card)}.settings-head strong{min-width:0;overflow-wrap:anywhere}.settings-head strong:focus{outline:none}.settings .close-settings{position:relative;isolation:isolate;flex:none;white-space:nowrap;min-height:44px;padding:0 12px;border:0;background:transparent;color:var(--action-ink);font-size:.8125rem;font-weight:600;border-radius:999px}.settings .close-settings::before{content:'';position:absolute;inset:6px 0;z-index:-1;background:var(--action-primary);border-radius:999px}
.settings .theme-settings{margin:20px 0 12px}.theme-settings legend{width:100%;max-width:100%;min-width:0;padding:0}.theme-settings .skin-heading{display:flex;align-items:baseline;flex-wrap:nowrap;gap:8px;max-width:100%;overflow-x:auto;white-space:nowrap;overscroll-behavior-x:contain}.skin-heading>span{flex:none}.theme-settings .current-skin{display:inline-flex;align-items:baseline;gap:3px;color:var(--surface-secondary,var(--secondary));font-size:.8125rem;font-weight:400;white-space:nowrap}.current-skin [lang=ja]{font-size:.75rem}

.settings [hidden]{display:none}
.settings #aboutToggle{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--action-border);margin-top:12px;padding:12px 0;color:var(--text)}#aboutToggle .about-chevron{font-size:1.3rem;color:var(--secondary)}
.settings.about-panel{padding:0 22px max(24px,env(safe-area-inset-bottom));max-height:88%;border-radius:22px 22px 0 0}.about-panel::backdrop{background:rgba(0,0,0,.68)}.about-panel .settings-head{margin-inline:-22px;padding:20px 22px 18px;box-shadow:none}.about-panel .settings-head strong{font-size:1rem;font-weight:650}
.about-brand{margin:2px 0 20px}.about-brand h2{font-size:1.8125rem;font-weight:700;letter-spacing:-.7px;line-height:1.15;margin:0 0 5px}.about-panel .about-subtitle{margin:0;color:var(--secondary);font-size:.875rem}
.about-panel .about-description{font-size:.9375rem;line-height:1.55;color:var(--text);margin:0 0 18px}.about-details{border-top:1px solid var(--action-border);border-bottom:1px solid var(--action-border);margin:0 0 18px;padding:4px 0}.about-row{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:11px 0;font-size:.875rem;overflow-wrap:anywhere}.about-row span{color:var(--secondary)}.about-row strong{font-weight:600}
.about-panel .about-note{font-size:.8125rem;line-height:1.55;color:var(--secondary);margin:0 0 12px}.about-panel .about-return{margin:22px 0 0;min-height:44px;width:100%;padding:11px 15px;border-radius:12px;background:var(--action-primary);color:var(--action-ink);text-align:center;font-family:inherit;font-weight:600;font-size:.875rem}
.title-row h1{min-width:0}
.header-actions #viewToggle{width:44px}
.pager[hidden],.week-view[hidden]{display:none}
.week-view{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;touch-action:pan-y pinch-zoom;padding:2px 0 8px}
.week-days{display:flex;flex-direction:column;gap:8px}
.week-day{display:grid;grid-template-columns:44px minmax(0,1fr) 10px;gap:8px;align-items:center;width:100%;min-height:62px;padding:10px;background:var(--card);color:var(--text);border:1px solid transparent;border-radius:13px;font:inherit;text-align:left}
.week-day.today{border-color:var(--accent)}
.week-day.free{background:transparent;border-color:var(--action-border)}
.week-date{display:flex;flex-direction:column;align-items:center;gap:1px;min-width:0}
.week-weekday{font-size:.7rem;color:var(--secondary)}
.week-number{font-size:1.25rem;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums}
.week-day.today .week-date,.week-day.today .week-weekday{color:var(--accent)}
.week-details{min-width:0}
.week-range{display:flex;flex-wrap:wrap;gap:3px 7px;align-items:baseline;font-size:.875rem;font-weight:600;font-variant-numeric:tabular-nums}
.week-today{font-size:.7rem;font-weight:400;color:var(--accent)}
.week-lessons{display:flex;flex-direction:column;gap:5px;margin-top:9px}
.week-lesson{display:grid;grid-template-columns:4px minmax(0,1fr);gap:7px;align-items:baseline;--week-color:var(--lecture-color)}
.week-lesson.exercise{--week-color:var(--exercise-color)}
.week-marker{display:block;width:4px;height:.8em;border-radius:2px;background:var(--week-color)}
.week-lesson-info{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;min-width:0;font-size:.8rem}
.week-code{flex:1;min-width:3ch;font-weight:600;overflow-wrap:anywhere}
.week-time{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.week-lesson.current .week-lesson-info{background:var(--current-background);color:var(--current-ink);border-radius:5px;padding:2px 4px}
.week-chevron{font-size:1rem;color:var(--secondary)}
.week-empty{color:var(--secondary);font-size:.8125rem}
.color-setting[for=interfaceColor] .color-preview{background:var(--interface-color)}.color-setting[for=backgroundColor] .color-preview{background:var(--background-color)}
[data-theme] .calendar-grid button.selected{background:var(--calendar-selected);color:var(--calendar-selected-ink)}[data-theme] .status.warning{color:var(--warning-ink)}.settings button.danger{color:var(--danger-ink)}
.settings{color:var(--surface-text,var(--text))}.settings p,.about-row span{color:var(--surface-secondary,var(--secondary))}
.settings .skin-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:12px}.settings .skin-choice{display:grid;place-items:center;width:100%;min-width:0;min-height:48px;padding:0;border:1px solid var(--skin-border);border-radius:12px;background:var(--skin-background);color:var(--skin-icon)}.skin-choice svg{width:24px;height:24px;flex:none}.settings .skin-choice[aria-pressed=true]{border-color:var(--skin-icon);box-shadow:inset 0 0 0 2px var(--skin-icon)}.settings .skin-own{margin-top:10px}.skin-own[data-empty=true]{border-style:dashed}.visually-hidden{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.color-group{border-top:1px solid var(--action-border);margin-top:5px}.color-group>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px;padding:12px 0;border-radius:6px;list-style:none;background:transparent;color:var(--surface-text,var(--text));font-size:.875rem;font-weight:600;line-height:1.35;cursor:pointer;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;touch-action:manipulation}.color-group>summary::-webkit-details-marker{display:none}.color-group>summary::marker{content:''}.color-group>summary>span{min-width:0;overflow-wrap:anywhere}.color-group .color-chevron{display:block;width:16px;height:16px;flex:none;color:var(--surface-secondary,var(--secondary));transform:rotate(0deg);transition:transform 140ms ease;pointer-events:none}.color-group[open]>summary .color-chevron{transform:rotate(90deg)}.color-group>summary:active .color-chevron{opacity:.65}.color-group>summary:focus:not(:focus-visible){outline:none}.color-group>summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.color-group .color-setting{margin:0 0 8px}
.color-setting[for=lectureBackgroundColor] .color-preview{background:var(--lecture-background)}.color-setting[for=exerciseBackgroundColor] .color-preview{background:var(--exercise-background)}.color-setting[for=buttonBackgroundColor] .color-preview{background:var(--action-surface)}.color-setting[for=calendarBackgroundColor] .color-preview{background:var(--calendar-background)}
.settings #saveCustomSkin{margin:12px 0;padding:10px 12px;border-radius:10px;background:var(--action-surface);color:var(--button-text);text-align:center}.settings select{background:var(--action-surface);color:var(--button-text)}
.navigation button,.month-nav button{background:var(--action-surface);color:var(--action-icon);border-radius:10px}.navigation .date{background:var(--action-surface);color:var(--button-text)}
.calendar{background:var(--calendar-background);color:var(--calendar-text)}.calendar .weekday{color:var(--calendar-secondary)}.calendar-grid button{color:var(--calendar-text)}.calendar-grid button.has-class{color:var(--calendar-accent)}.calendar-grid button.today{outline-color:var(--calendar-accent)}
.card{--tile-background:var(--lecture-background);--tile-text:var(--lecture-text);--tile-secondary:var(--lecture-secondary);--tile-current-track:var(--lecture-current-track);--tile-current-fill:var(--lecture-current-fill);background:var(--tile-background);color:var(--tile-text)}.card.exercise{--tile-background:var(--exercise-background);--tile-text:var(--exercise-text);--tile-secondary:var(--exercise-secondary);--tile-current-track:var(--exercise-current-track);--tile-current-fill:var(--exercise-current-fill)}
.card .subject,.card.finished .subject{color:var(--tile-text)}.card .time,.card .details,.card .lecturer,.card.finished .time,.card.finished .details,.card.finished .lesson-status{color:var(--tile-secondary)}.card.finished{background:var(--tile-background)}
[data-theme] .card.current{background:var(--tile-background)}[data-theme] .card.current .lesson-status{color:var(--tile-text)}[data-theme] .card.current .lesson-progress{background:var(--tile-current-track)}[data-theme] .card.current .lesson-progress span{background:var(--tile-current-fill)}
.week-day{color:var(--surface-text)}.week-weekday,.week-chevron{color:var(--surface-secondary)}.week-lesson{--week-background:var(--lecture-background);--week-text:var(--lecture-text)}.week-lesson.exercise{--week-background:var(--exercise-background);--week-text:var(--exercise-text)}.week-lesson-info{background:var(--week-background);color:var(--week-text);border-radius:6px;padding:3px 5px}.week-lesson.current .week-lesson-info{background:var(--week-background);color:var(--week-text);box-shadow:inset 0 0 0 1px var(--current-color)}
@media(prefers-reduced-motion:reduce){.day-track,.color-group .color-chevron{transition:none!important}}
html.login-visible,body.login-visible{background:#111;color-scheme:dark}
body.login-visible{position:fixed;inset:0;width:100%;height:100%;padding:0}
.welcome[hidden]{display:none}
.logout-progress{position:fixed;inset:0;margin:0;border:0;border-radius:0;padding:24px;width:100%;max-width:none;height:100dvh;max-height:none;background:#111;color:#f5f5f5;font:1.0625rem/1.5 -apple-system,sans-serif;text-align:center}.logout-progress[open]{display:grid;place-items:center}.logout-progress:not([open]){display:none}.logout-progress::backdrop{background:#111}.logout-progress p{margin:0}.logout-progress p:focus{outline:none}
.logout-progress-content{display:flex;flex-direction:column;align-items:center;gap:16px}.logout-orbit{position:relative;width:56px;height:56px}.logout-orbit-track{position:absolute;inset:6px;border:1px solid rgba(213,36,59,.3);border-radius:50%}.logout-orbit-dot{position:absolute;top:0;left:0;width:24px;height:24px;border-radius:50%;background:radial-gradient(circle,rgba(239,53,69,.32) 0%,rgba(239,53,69,.12) 30%,rgba(239,53,69,0) 70%);offset-path:path('M28 6 A22 22 0 1 1 28 50 A22 22 0 1 1 28 6');offset-distance:16%;offset-rotate:0deg;animation:logout-orbit-travel 6s linear infinite paused;pointer-events:none}.logout-orbit-dot::before{content:'';position:absolute;inset:9.5px;border-radius:50%;background:#ff6470}.logout-orbit-dot::after{content:'';position:absolute;inset:11px;border-radius:50%;background:#ffd7db}.logout-progress[open]:not(.logout-motion-paused) .logout-orbit-dot{animation-play-state:running}
@keyframes logout-orbit-travel{from{offset-distance:16%}to{offset-distance:116%}}
@media(prefers-reduced-motion:reduce){.logout-orbit-dot{animation:none}}
.welcome{--background:#111;--card:#202020;--text:#f5f5f5;--secondary:#aaa;--action-border:#525d6d;--action-surface:#292e37;--danger-ink:#ff8b91;color-scheme:dark;position:fixed;z-index:10;top:0;left:0;right:0;height:100%;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;touch-action:pan-y pinch-zoom;scroll-padding-block:12px;-webkit-overflow-scrolling:touch;background:var(--background);color:var(--text)}
.welcome-inner{height:auto;min-height:100%;max-width:440px;margin:0 auto;padding:12px 16px;display:flex;flex-direction:column;gap:14px}
/* Approved spacing: keep the welcome clear of the top, compact in short views. */
.welcome-inner{padding-top:calc(max(12px,env(safe-area-inset-top,0px)) + clamp(4px,calc((var(--welcome-viewport-height,100dvh) - 400px) * .08),16px))}
/* The welcome itself is the only scroll area; the footer must never clip the form. */
.welcome-back{width:100%;min-height:44px;font-size:1rem}
.welcome-fields{flex:none;display:flex;flex-direction:column;gap:6px;margin-top:clamp(8px,calc((var(--welcome-viewport-height,100dvh) - 400px) * .12),24px)}.welcome-fields>*{flex-shrink:0}.welcome-actions{flex:none;display:flex;flex-direction:column;gap:6px}
.welcome-hero{flex-shrink:0;position:relative;display:grid;grid-template-columns:40px auto;justify-content:center;align-items:center;column-gap:10px;text-align:center;padding:0;isolation:isolate}.welcome-motion{position:absolute;inset:-16px;width:calc(100% + 32px);height:calc(100% + 32px);z-index:-1;pointer-events:none;overflow:hidden}.welcome-motion path{vector-effect:non-scaling-stroke}@media(prefers-reduced-motion:reduce){.welcome-pulse{display:none}}
.welcome-logo{display:block;grid-column:1;grid-row:1;width:40px;height:40px;margin:0}.welcome-brand{grid-column:2;grid-row:1;font-size:1.125rem;font-weight:700;line-height:1.3;margin:0}.welcome-brand:focus{outline:none}
.welcome-form{flex:none;padding:10px;border-radius:20px;background:var(--card);display:flex;flex-direction:column;gap:6px}.welcome-form label{display:block;font-size:.875rem;font-weight:600;line-height:1.3;margin-bottom:3px}.welcome-form input:not([type=checkbox]){width:100%;min-height:44px;border:1px solid var(--action-border);border-radius:12px;padding:8px 12px;background:var(--action-surface);color:var(--text);font:inherit;font-size:1rem;scroll-margin-block:12px}.welcome-form input::placeholder{color:var(--secondary);opacity:1}.welcome-password{position:relative}.welcome-password input{padding-right:52px!important}.welcome-eye{position:absolute;right:2px;top:0;width:44px;min-height:44px;display:grid;place-items:center;padding:8px;background:transparent;color:var(--text)}.welcome-eye svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7}
.welcome-form .welcome-remember{display:flex;gap:10px;align-items:center;margin:0;min-height:44px;font-weight:400}.welcome-remember input{width:22px;height:22px;accent-color:#d5243b;flex-shrink:0}.welcome-submit{width:100%;min-height:44px;padding:8px 10px;background:#d5243b;color:white;font-size:1rem;font-weight:600;line-height:1.3}.welcome-message{margin:0;font-size:.8125rem;line-height:1.4;overflow-wrap:anywhere}.welcome-message:empty{display:none}.welcome-message.error{color:var(--danger-ink)}.welcome-destination{margin:0;color:var(--secondary);font-size:.75rem;text-align:center;line-height:1.4}
.header-actions #refresh[hidden]{display:none}.welcome-demo{width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--action-border);background:var(--action-surface);color:var(--text);font-size:1rem;font-weight:600;line-height:1.3}.demo-banner:not([hidden]){display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin:5px 0;padding:4px 8px;border-radius:12px;background:var(--card);color:var(--surface-text,var(--text));font-size:.8125rem;line-height:1.4}.demo-banner button{min-height:44px;padding:6px 8px;font-size:.8125rem;background:transparent;color:var(--surface-accent,var(--accent))}#planTitle:focus{outline:none}
.welcome-footer{display:grid;grid-template-columns:44px minmax(0,auto) 44px;align-items:center;justify-content:center;gap:4px;flex-shrink:0;margin:auto 0 0;text-align:center;color:var(--secondary);font-size:.6875rem;line-height:1.4}body.login-visible>.topbar,body.login-visible>.content{visibility:hidden}.welcome button:focus-visible,.welcome input:focus-visible{outline:2px solid #d5243b;outline-offset:3px}
.welcome-footer>span{grid-column:2;min-width:0;overflow-wrap:anywhere}.welcome .welcome-info{grid-column:3;justify-self:start;display:grid;place-items:center;flex:none;width:44px;min-width:44px;min-height:44px;padding:0;border:0;border-radius:10px;background:transparent;color:var(--secondary);-webkit-tap-highlight-color:transparent}.welcome-info svg{width:18px;height:18px;pointer-events:none}.welcome-info:active svg{opacity:.65}
.settings.welcome-about{--background:#111;--card:#202020;--text:#f5f5f5;--secondary:#aaa;--surface-text:#f5f5f5;--surface-secondary:#aaa;--accent:#ff8b91;--action-primary:#d5243b;--action-ink:#fff;--action-surface:#292e37;--action-border:#525d6d;--button-text:#f5f5f5;color-scheme:dark}
.page-zoomed :is(.content,.pager,.day-track,.day-page,.week-view,.month-viewport,.month-track){touch-action:pan-x pan-y pinch-zoom}
/* Two-tone focus remains visible on arbitrary custom surfaces. */
/* Touch feedback ends on release; keyboard focus still uses :focus-visible. */
button{-webkit-tap-highlight-color:transparent}
.header-actions button:focus:not(:focus-visible),.navigation button:focus:not(:focus-visible){outline:none;box-shadow:none}
.header-actions button:active:not(:disabled),.navigation button:active:not(:disabled){opacity:.65}
:root :is(button,input,select,summary):focus-visible,.color-preview:focus-within{outline:2px solid #fff;outline-offset:2px;box-shadow:0 0 0 4px #111}
:root .skin-choice[aria-pressed=true]:focus-visible{box-shadow:inset 0 0 0 2px var(--skin-icon),0 0 0 4px #111}
.navigation .date::after{border-color:var(--action-icon)}.week-day.today{border-color:var(--surface-accent)}.week-day.today .week-date,.week-day.today .week-weekday,.week-today{color:var(--surface-accent)}
.week-day{grid-template-columns:max(44px,2.4em) minmax(0,1fr) 10px}.logout-progress-content{max-width:100%;min-width:0}.logout-progress p{overflow-wrap:anywhere}
.card h2.subject{margin:0 0 3px}.break-card h2.break-title{margin:0}
.card{--tile-current-outline:var(--lecture-current-outline)}.card.exercise{--tile-current-outline:var(--exercise-current-outline)}[data-theme] .card.current{box-shadow:inset 0 0 0 2px var(--tile-current-outline)}
.week-lesson{--week-outline:var(--lecture-current-outline)}.week-lesson.exercise{--week-outline:var(--exercise-current-outline)}.week-lesson.current .week-lesson-info{box-shadow:inset 0 0 0 1px var(--week-outline)}.break-card.current{border-color:var(--break-ink)}
/* Focusing a field must not change the form layout, labels or decoration size. */

</style></head><body><p id="navigationStatus" class="visually-hidden" role="status" aria-live="polite" aria-atomic="true"></p><header class="topbar"><div class="title-row"><h1 id="planTitle" tabindex="-1">Twój plan</h1><div class="header-actions"><button type="button" id="viewToggle" aria-controls="pager weekView" aria-label="Plan dnia. Pokaż tydzień" data-view="day" onclick="toggleViewMode()"><svg viewBox="0 0 24 24" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/><path id="viewIcon" d="M9 11v10M15 11v10"/></svg></button><button id="refresh" aria-label="Odśwież plan" onclick="requestRefresh()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button id="todayButton" onclick="goToday()">Dzisiaj</button><button id="settingsToggle" aria-label="Ustawienia" aria-expanded="false" onclick="toggleSettings()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h4l.6 2.5 2 .9 2.3-1.3 2 3.5-1.8 1.8v2.2l1.8 1.8-2 3.5-2.3-1.3-2 .9L14 20h-4l-.6-2.5-2-.9-2.3 1.3-2-3.5 1.8-1.8v-2.2L3.1 8.6l2-3.5 2.3 1.3 2-.9z"/><circle cx="12" cy="11.5" r="3"/></svg></button></div></div><div class="demo-banner" id="demoBanner" hidden><span>Demo · przykładowy plan</span><button type="button" id="exitDemo" onclick="requestAction('exitDemo')">Wróć do logowania</button></div><div class="sync" id="sync"></div><div class="status" id="status" role="status" aria-live="polite"></div><div class="navigation"><button id="prev" aria-label="Poprzedni dzień" onclick="changeDay(-1)">‹</button><button class="date" id="date" aria-expanded="false" aria-controls="calendarPanel" aria-label="Wybierz datę" onclick="toggleCalendar()"></button><button id="next" aria-label="Następny dzień" onclick="changeDay(1)">›</button></div></header><main class="content" id="content"><section class="calendar" id="calendarPanel" hidden><div class="month-nav"><button aria-label="Poprzedni miesiąc" onclick="changeMonth(-1)">‹</button><div class="month-title" id="monthTitle" tabindex="-1"></div><button aria-label="Następny miesiąc" onclick="changeMonth(1)">›</button></div><div class="month-viewport" id="monthViewport"><div class="month-track" id="monthTrack"><div class="calendar-grid" id="monthBefore" aria-hidden="true" inert></div><div class="calendar-grid" id="calendarGrid"></div><div class="calendar-grid" id="monthAfter" aria-hidden="true" inert></div></div></div></section><section class="week-view" id="weekView" aria-label="Plan tygodnia" hidden></section><div class="pager" id="pager"><div class="day-track" id="dayTrack"><section class="day-page" id="dayBefore" aria-hidden="true"></section><section class="day-page" id="dayCurrent"></section><section class="day-page" id="dayAfter" aria-hidden="true"></section></div></div></main><dialog class="settings" id="settingsPanel" aria-labelledby="settingsTitle"><div id="settingsView"><div class="settings-head"><strong id="settingsTitle" tabindex="-1" autofocus>Ustawienia</strong><button class="close-settings" onclick="toggleSettings()">Gotowe</button></div>
<label class="appearance-switch" for="showBreaks"><span>Pokazuj przerwy</span><input id="showBreaks" type="checkbox" onchange="changeBreakVisibility(this.checked)"></label>
<label class="appearance-switch" for="showLecturers"><span>Pokazuj prowadzących</span><input id="showLecturers" type="checkbox" onchange="changeLecturerVisibility(this.checked)"></label>
<label for="textScale">Rozmiar tekstu</label><select id="textScale" onchange="changeTextScale(this.value)"><option value="100">Standardowy</option><option value="125">125%</option><option value="150">150%</option><option value="200">200%</option></select>
<fieldset class="theme-settings"><legend><span class="skin-heading"><span>Wygląd aplikacji</span><span class="current-skin" id="currentSkinName"><span id="currentSkinLabel"></span><span id="currentSkinJapanese" lang="ja" hidden></span></span></span></legend><div class="skin-grid" role="group" aria-label="Skórki aplikacji">${skinButtons}</div>
<button type="button" class="skin-choice skin-own" data-skin="custom" aria-label="Własna skórka" aria-pressed="false" onclick="selectSkin('custom')">${skinIcon('custom')}</button><p id="skinStatus" role="status" aria-live="polite" tabindex="-1"></p></fieldset>
<details class="color-group" id="customAppearanceEditor"><summary><span>Interfejs</span><svg class="color-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></summary>
<label class="color-setting" for="backgroundColor"><span>Tło aplikacji</span><span class="color-preview"><input id="backgroundColor" type="color" oninput="changeTileColor('background',this.value)"></span></label>
<label class="color-setting" for="buttonBackgroundColor"><span>Tło przycisków</span><span class="color-preview"><input id="buttonBackgroundColor" type="color" oninput="changeTileColor('buttonBackground',this.value)"></span></label>
<label class="color-setting" for="calendarBackgroundColor"><span>Tło kalendarza</span><span class="color-preview"><input id="calendarBackgroundColor" type="color" oninput="changeTileColor('calendarBackground',this.value)"></span></label>
<label class="color-setting" for="interfaceColor"><span>Akcent i ikony</span><span class="color-preview"><input id="interfaceColor" type="color" oninput="changeTileColor('interface',this.value)"></span></label></details>
<details class="color-group"><summary><span>Kafelki zajęć</span><svg class="color-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></summary>
<label class="color-setting" for="lectureBackgroundColor"><span>Tło wykładów</span><span class="color-preview"><input id="lectureBackgroundColor" type="color" oninput="changeTileColor('lectureBackground',this.value)"></span></label>
<label class="color-setting" for="lectureColor"><span>Pasek wykładów</span><span class="color-preview"><input id="lectureColor" type="color" oninput="changeTileColor('lecture',this.value)"></span></label>
<label class="color-setting" for="exerciseBackgroundColor"><span>Tło ćwiczeń</span><span class="color-preview"><input id="exerciseBackgroundColor" type="color" oninput="changeTileColor('exerciseBackground',this.value)"></span></label>
<label class="color-setting" for="exerciseColor"><span>Pasek ćwiczeń</span><span class="color-preview"><input id="exerciseColor" type="color" oninput="changeTileColor('exercise',this.value)"></span></label></details>
<details class="color-group"><summary><span>Wyróżnienia</span><svg class="color-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></summary>
<label class="color-setting" for="currentColor"><span>Trwające zajęcia</span><span class="color-preview"><input id="currentColor" type="color" oninput="changeTileColor('current',this.value)"></span></label>
<label class="color-setting" for="breakColor"><span>Przerwy</span><span class="color-preview"><input id="breakColor" type="color" oninput="changeTileColor('break',this.value)"></span></label></details>
<div id="skinEditActions" hidden><button type="button" id="saveCustomSkin" onclick="saveCustomSkin()">Zapisz jako własną skórkę</button></div>
<p id="account"></p><button id="logout" class="danger" onclick="requestAction('logout')">Wyloguj</button><button type="button" id="demoExitSettings" onclick="requestAction('exitDemo')" hidden>Wróć do logowania</button><button type="button" id="aboutToggle" onclick="setSettingsPage(true)"><span>O aplikacji</span><span class="about-chevron" aria-hidden="true">›</span></button></div>
<section id="aboutView" hidden><div class="settings-head"><strong id="aboutTitle" tabindex="-1">O aplikacji</strong><button type="button" class="close-settings" id="welcomeAboutClose" onclick="closeWelcomeAbout()" hidden>Gotowe</button></div><div class="about-brand"><h2>PJATK</h2><p class="about-subtitle">Twój plan zajęć</p></div><p class="about-description">Nieoficjalna aplikacja do przeglądania planu zajęć PJATK, rozwijana jako niezależny projekt studencki.</p><div class="about-details"><div class="about-row"><span>Autor</span><strong>SB s17314</strong></div><div class="about-row"><span>Wersja</span><strong id="appVersion">${APP_VERSION}</strong></div></div><p class="about-note">Projekt nie jest oficjalnym produktem uczelni ani nie jest przez nią utrzymywany.</p><p class="about-note">Informacje o zajęciach pochodzą z uczelnianego serwisu planu. W razie rozbieżności sprawdź plan w serwisie uczelni.</p><button type="button" class="about-return" id="aboutReturn" onclick="setSettingsPage(false)">Wróć do ustawień</button></section></dialog><section class="welcome" id="loginScreen" aria-labelledby="loginTitle" hidden inert><div class="welcome-inner">
<div class="welcome-hero"><svg class="welcome-motion" id="welcomeMotion" viewBox="0 0 360 80" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><defs><radialGradient id="welcomePulseGlow"><stop offset="0" stop-color="#ff626d" stop-opacity=".75"/><stop offset=".35" stop-color="#ef3545" stop-opacity=".35"/><stop offset="1" stop-color="#ef3545" stop-opacity="0"/></radialGradient></defs><path d="M -20 68 H 22 Q 38 68 38 56 V 24 Q 38 8 54 8 H 306 Q 322 8 322 24 V 56 Q 322 68 338 68 H 380" fill="none" stroke="#d5243b" stroke-width="1.15" stroke-opacity=".3"/><path d="M 108 -10 V 8 M 252 8 V -10" fill="none" stroke="#d5243b" stroke-width="1.15" stroke-opacity=".18"/><g class="welcome-pulse" opacity="0"><g><circle r="10" fill="url(#welcomePulseGlow)" opacity=".9"><animate attributeName="r" values="8;13;8" keyTimes="0;.5;1" calcMode="spline" keySplines=".42 0 .58 1;.42 0 .58 1" dur="8s" repeatCount="indefinite"/></circle><circle r="2.5" fill="#ff6470"><animate attributeName="r" values="2.3;3.3;2.3" keyTimes="0;.5;1" calcMode="spline" keySplines=".42 0 .58 1;.42 0 .58 1" dur="8s" repeatCount="indefinite"/></circle><circle r="1" fill="#ffd7db"/><animate attributeName="opacity" values=".65;1;.65" keyTimes="0;.5;1" calcMode="spline" keySplines=".42 0 .58 1;.42 0 .58 1" dur="8s" repeatCount="indefinite"/></g><animateMotion dur="26s" repeatCount="indefinite" calcMode="paced" path="M -20 68 H 22 Q 38 68 38 56 V 24 Q 38 8 54 8 H 306 Q 322 8 322 24 V 56 Q 322 68 338 68 H 380"/><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.07;.93;1" dur="26s" repeatCount="indefinite"/></g></svg><svg class="welcome-logo" viewBox="0 0 100 100" aria-hidden="true"><rect x="9" y="17" width="75" height="73" rx="13" fill="#ed0017"/><rect x="17" y="35" width="59" height="46" rx="7" fill="white"/><path d="M29 9v17M64 9v17" stroke="white" stroke-width="12" stroke-linecap="round"/><path d="M29 9v17M64 9v17" stroke="#ed0017" stroke-width="8" stroke-linecap="round"/><path d="M28 49h26M28 63h19" stroke="#ed0017" stroke-width="7" stroke-linecap="round"/><circle cx="72" cy="72" r="24" fill="white" stroke="#ed0017" stroke-width="6"/><path d="M48 72a24 24 0 0 0 48 0z" fill="#ed0017"/></svg><h1 class="welcome-brand" id="loginTitle" tabindex="-1">PJATK Plan</h1></div>
<div class="welcome-fields" id="loginFields"><form class="welcome-form" id="loginForm" onsubmit="submitLogin(event)" novalidate>
<div><label for="loginUsername">Login PJATK</label><input id="loginUsername" name="username" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="256" aria-describedby="loginMessage" enterkeyhint="next" onkeydown="if(event.key==='Enter'){event.preventDefault();focusLoginInput(document.getElementById('loginPassword'));}" placeholder="Login PJATK (np. s12345)" required></div>
<div><label for="loginPassword">Hasło</label><div class="welcome-password"><input id="loginPassword" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="4096" aria-describedby="loginMessage" enterkeyhint="go" placeholder="Wpisz hasło" required><button type="button" id="loginEye" class="welcome-eye" aria-label="Pokaż hasło" aria-pressed="false" onclick="toggleLoginPassword()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div>
<label class="welcome-remember" for="loginRemember"><input id="loginRemember" type="checkbox" checked><span>Zapamiętaj hasło</span></label>
<p class="welcome-message" id="loginMessage" role="status" aria-live="polite"></p><div class="welcome-actions"><button class="welcome-submit" id="loginSubmit" type="submit">Zaloguj i pobierz plan</button><p class="welcome-destination">Logowanie bezpośrednio do PJATK</p>
</div></form><button type="button" class="welcome-back" id="loginBack" onclick="returnToCachedPlan()" hidden>Wróć do zapisanego planu</button><button type="button" class="welcome-demo" id="welcomeDemo" aria-describedby="demoIntro" onclick="requestDemo()">Zobacz wersję demo</button><p class="welcome-destination" id="demoIntro">Przykładowy plan. Bez logowania i połączenia z uczelnią</p></div><div class="welcome-footer"><span>Nieoficjalna aplikacja studencka</span><button type="button" class="welcome-info" id="welcomeInfo" aria-label="O aplikacji" title="O aplikacji" aria-haspopup="dialog" aria-controls="settingsPanel" aria-expanded="false" onclick="openWelcomeAbout()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.5" r=".8" fill="currentColor" stroke="none"/></svg></button></div></div></section><dialog class="logout-progress" id="logoutProgress" aria-labelledby="logoutProgressTitle" aria-busy="true"><div class="logout-progress-content"><div class="logout-orbit" aria-hidden="true"><div class="logout-orbit-track"></div><span class="logout-orbit-dot"></span></div><p id="logoutProgressTitle" tabindex="-1" autofocus>Wylogowywanie…</p></div></dialog><script>
const tz='Europe/Warsaw';
const dateFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:tz,weekday:'long',day:'numeric',month:'long'});
const timeFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:tz,hour:'2-digit',minute:'2-digit'});
const keyFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'});
function dayKey(date){const p=keyFormatter.formatToParts(new Date(date));const get=t=>p.find(x=>x.type===t).value;return get('year')+'-'+get('month')+'-'+get('day');}
let grouped={},days=[],orderedEvents=[],eventsByID=new Map(),selectedDay=null,monthCursor=null,viewMode='day',lastOpenedDay=null;
const stagedLecturers=new Map();
let pendingAction='', busy=false, logoutAllowed=false, accountPresent=false, cachePresent=false, logoutPending=false, accountName='',pendingLogin=null;
let demoMode=false,demoPreferences=null;
function requestAction(action){if(!['refresh','logout','login','demo','exitDemo'].includes(action))return;if((demoMode&&action!=='exitDemo') || pendingAction || (busy && !(action==='logout' && logoutAllowed)) || (action==='logout' && !accountPresent && !logoutPending) || (logoutPending && (action==='change' || action==='refresh')))return;pendingAction=action;setBusy(true,action==='refresh');}
function requestDemo(){
 if(busy||pendingAction||accountPresent||logoutPending||document.getElementById('loginScreen').hidden)return;
 document.getElementById('loginPassword').value='';document.getElementById('loginPassword').blur();maskLoginPassword();pendingLogin=null;
 requestAction('demo');
}
function requestRefresh(){renderLessons();requestAction('refresh');if(pendingAction==='refresh')setStatus('Synchronizacja…');}
function takeUIChanges(){const result=JSON.stringify({kind:pendingAction,scale:pendingScale,appearance:pendingAppearance,lecturerDay:selectedDay,lecturerRevision,login:pendingLogin,visible:!document.hidden});pendingAction='';pendingScale=null;pendingAppearance=null;pendingLogin=null;return result;}
function setBusy(value,allowLogout=false){
 busy=value;logoutAllowed=allowLogout;
 for(const id of ['refresh','loginBack','loginUsername','loginPassword','loginRemember','loginSubmit','loginEye','welcomeDemo','exitDemo','demoExitSettings'])document.getElementById(id).disabled=value;
 document.getElementById('logout').disabled=value&&!allowLogout;
 const openingDemo=value&&pendingAction==='demo';
 document.getElementById('loginSubmit').textContent=value&&!openingDemo?'Logowanie…':'Zaloguj i pobierz plan';
 document.getElementById('welcomeDemo').textContent=openingDemo?'Otwieranie demo…':'Zobacz wersję demo';
}
function notificationText(message){
 const text=String(message??'').trimEnd();
 return text.endsWith('.')&&!text.endsWith('..')?text.slice(0,-1):text;
}
function loginMessage(message,error=false,invalidFields=[]){
 message=notificationText(message);
 const el=document.getElementById('loginMessage');el.textContent=message;el.classList.toggle('error',error);
 for(const id of ['loginUsername','loginPassword']){
  const field=document.getElementById(id);
  if(invalidFields.includes(id))field.setAttribute('aria-invalid','true');else field.removeAttribute('aria-invalid');
 }
 fitLoginViewport();
}
for(const id of ['loginUsername','loginPassword'])document.getElementById(id).addEventListener('input',event=>event.target.removeAttribute('aria-invalid'));
function maskLoginPassword(){document.getElementById('loginPassword').type='password';document.getElementById('loginEye').setAttribute('aria-pressed','false');document.getElementById('loginEye').setAttribute('aria-label','Pokaż hasło');}
function toggleLoginPassword(){const input=document.getElementById('loginPassword'),shown=input.type==='password';input.type=shown?'text':'password';document.getElementById('loginEye').setAttribute('aria-pressed',String(shown));document.getElementById('loginEye').setAttribute('aria-label',shown?'Ukryj hasło':'Pokaż hasło');}
let welcomeMotionStarted=false;
function syncWelcomeMotion(){
 const motion=document.getElementById('welcomeMotion');
 if(!motion||typeof motion.pauseAnimations!=='function'||typeof motion.unpauseAnimations!=='function')return;
 // Decoration must never prevent access to the login form on older WebViews.
 try{
  if(!welcomeMotionStarted){motion.pauseAnimations();if(typeof motion.setCurrentTime==='function')motion.setCurrentTime(4.42);welcomeMotionStarted=true;}
  const paused=document.hidden||document.getElementById('loginScreen').hidden||(aboutFromWelcome&&document.getElementById('settingsPanel').open)||reducedMotion.matches;
  if(paused)motion.pauseAnimations();else motion.unpauseAnimations();
 }catch(e){}
}
function openLogin(){
 if(busy||logoutPending||!document.getElementById('loginScreen').hidden)return;
 const panel=document.getElementById('settingsPanel');if(panel.open)panel.close();
 cancelPaging();document.getElementById('loginUsername').value=accountName||'';document.getElementById('loginPassword').value='';maskLoginPassword();loginMessage('');
 document.getElementById('loginScreen').inert=false;document.getElementById('loginScreen').hidden=false;document.body.classList.add('login-visible');document.documentElement.classList.add('login-visible');fitLoginViewport();document.getElementById('loginScreen').scrollTop=0;syncWelcomeMotion();document.getElementById('loginTitle').focus({preventScroll:true});
}
function returnToCachedPlan(){if(busy||!cachePresent||!accountPresent||logoutPending)return;closeLogin();document.getElementById('date').focus({preventScroll:true});}
function closeLogin(force=false){if(busy&&!force)return;stopLogoutReveal();if(aboutFromWelcome)closeWelcomeAbout();document.getElementById('loginPassword').value='';document.getElementById('loginPassword').blur();maskLoginPassword();pendingLogin=null;document.getElementById('loginScreen').hidden=true;document.getElementById('loginScreen').inert=true;if(loginViewportFrame){cancelAnimationFrame(loginViewportFrame);loginViewportFrame=0;}document.body.classList.remove('login-visible');document.documentElement.classList.remove('login-visible');syncWelcomeMotion();renderLessons();}
function focusLoginInput(input){
 if(input.disabled)return;
 fitLoginViewport();input.focus();
}
document.getElementById('loginForm').addEventListener('focusin',event=>{
 if(['loginUsername','loginPassword'].includes(event.target.id))fitLoginViewport();
});
function submitLogin(event){
 event.preventDefault();if(busy||pendingAction||logoutPending||document.getElementById('loginScreen').hidden)return;
 const username=document.getElementById('loginUsername').value.trim(),input=document.getElementById('loginPassword');
 if(!username||!input.value){loginMessage(!username&&!input.value?'Uzupełnij login i hasło.':!username?'Uzupełnij login.':'Uzupełnij hasło.',true,[...(!username?['loginUsername']:[]),...(!input.value?['loginPassword']:[])]);focusLoginInput(document.getElementById(username?'loginPassword':'loginUsername'));return;}
 pendingLogin={username,password:input.value,remember:document.getElementById('loginRemember').checked};input.value='';input.blur();maskLoginPassword();requestAction('login');loginMessage('Logowanie…');
}
function fitLoginViewport(){
 const screen=document.getElementById('loginScreen');if(screen.hidden)return;
 const viewport=window.visualViewport,height=viewport?viewport.height:window.innerHeight;
 if(!(height>0))return;
 const viewportHeight=height+'px';
 if(screen.style.getPropertyValue('--welcome-viewport-height')!==viewportHeight)screen.style.setProperty('--welcome-viewport-height',viewportHeight);
 const offset=viewport&&Number.isFinite(viewport.offsetTop)?Math.max(0,viewport.offsetTop):0;
 // Keep top:0 while iOS pans the focused field; following offsetTop can bounce.
 // Resize only to the visible bottom in layout coordinates, without forcing scroll.
 const heightValue=(height+offset)+'px';
 if(screen.style.height!==heightValue)screen.style.height=heightValue;
}
let loginViewportFrame=0;
function scheduleLoginViewportFit(){
 if(document.getElementById('loginScreen').hidden||loginViewportFrame)return;
 loginViewportFrame=requestAnimationFrame(()=>{loginViewportFrame=0;fitLoginViewport();});
}
if(window.visualViewport){
 window.visualViewport.addEventListener('resize',scheduleLoginViewportFit,{passive:true});
 window.visualViewport.addEventListener('scroll',scheduleLoginViewportFit,{passive:true});
}
window.addEventListener('resize',scheduleLoginViewportFit,{passive:true});fitLoginViewport();
let settingsScrollTop=0,aboutFromWelcome=false;
function setSettingsPage(about){
 const panel=document.getElementById('settingsPanel');
 if(about&&!aboutFromWelcome)settingsScrollTop=panel.scrollTop;
 document.getElementById('settingsView').hidden=about;document.getElementById('aboutView').hidden=!about;
 document.getElementById('welcomeAboutClose').hidden=!aboutFromWelcome;document.getElementById('aboutReturn').hidden=aboutFromWelcome;
 panel.classList.toggle('about-panel',about);panel.setAttribute('aria-labelledby',about?'aboutTitle':'settingsTitle');
 if(panel.open){document.getElementById(about?'aboutTitle':'aboutToggle').focus({preventScroll:true});panel.scrollTop=about?0:settingsScrollTop;}
}
function openWelcomeAbout(){
 const panel=document.getElementById('settingsPanel');if(panel.open||document.getElementById('loginScreen').hidden)return;
 const focused=document.activeElement;if(focused&&typeof focused.blur==='function')focused.blur();
 aboutFromWelcome=true;panel.classList.add('welcome-about');setSettingsPage(true);panel.showModal();panel.scrollTop=0;document.getElementById('welcomeInfo').setAttribute('aria-expanded','true');document.getElementById('aboutTitle').focus({preventScroll:true});syncWelcomeMotion();
}
function closeWelcomeAbout(){const panel=document.getElementById('settingsPanel');if(aboutFromWelcome&&panel.open)panel.close();}
function toggleSettings(){
 const panel=document.getElementById('settingsPanel');
 if(panel.open)panel.close();
 else{
  cancelPaging();flushDeferred();settingsScrollTop=0;
  setSettingsPage(false);panel.showModal();panel.scrollTop=0;
 }
 document.getElementById('settingsToggle').setAttribute('aria-expanded',String(panel.open));
}
let logoutRevealAnimation=null;
function stopLogoutReveal(){
 if(logoutRevealAnimation){logoutRevealAnimation.cancel();logoutRevealAnimation=null;}
}
function revealLogoutDestination(target){
 // The cover is already closed: animation cannot hold up logout or trap input.
 if(reducedMotion.matches||document.hidden||!target||typeof target.animate!=='function')return;
 try{
  const animation=target.animate([{opacity:0},{opacity:1}],{duration:180,easing:'ease-out'});
  logoutRevealAnimation=animation;
  animation.onfinish=animation.oncancel=()=>{if(logoutRevealAnimation===animation)logoutRevealAnimation=null;};
 }catch(e){} // Decoration must never prevent access to login or the retry action.
}
const LOGOUT_COVER_MIN_MS=800;
let logoutCoverStarted=0,logoutCoverTimer=0,logoutCoverReady=false;
function finishLogoutTransition(){
 clearTimeout(logoutCoverTimer);logoutCoverTimer=0;logoutCoverReady=false;
 const progress=document.getElementById('logoutProgress'),settings=document.getElementById('settingsPanel');
 if(!progress.open)return;
 // Close before any optional focus/animation: never depend on an animation callback.
 progress.close();
 const login=document.getElementById('loginScreen'),showLogin=!login.hidden;
 if(showLogin)document.getElementById('loginTitle').focus({preventScroll:true});
 else if(!settings.open)toggleSettings();
 revealLogoutDestination(showLogin?login.querySelector('.welcome-inner'):document.getElementById('settingsView'));
}
function syncLogoutMotion(){
 document.getElementById('logoutProgress').classList.toggle('logout-motion-paused',document.hidden);
 // No cosmetic wait in the background, or after returning past its deadline.
 if(logoutCoverReady&&(document.hidden||performance.now()-logoutCoverStarted>=LOGOUT_COVER_MIN_MS))finishLogoutTransition();
}
function setLogoutTransition(active){
 stopLogoutReveal();clearTimeout(logoutCoverTimer);logoutCoverTimer=0;
 const progress=document.getElementById('logoutProgress'),settings=document.getElementById('settingsPanel');
 if(active){
  logoutCoverReady=false;
  if(!progress.open){progress.showModal();logoutCoverStarted=performance.now();}
  if(settings.open)settings.close();
  syncLogoutMotion();document.getElementById('logoutProgressTitle').focus({preventScroll:true});
 }else{
  if(!progress.open)return;
  logoutCoverReady=true;
  const remaining=LOGOUT_COVER_MIN_MS-(performance.now()-logoutCoverStarted);
  // Only the cover waits. Data deletion, server logout and native polling never await it.
  if(!document.hidden&&remaining>0)logoutCoverTimer=setTimeout(finishLogoutTransition,remaining);
  else finishLogoutTransition();
 }
}
document.getElementById('logoutProgress').addEventListener('cancel',event=>event.preventDefault());
function changeTextScale(value){const scale=['100','125','150','200'].includes(String(value))?String(value):'100';document.documentElement.style.fontSize=scale+'%';document.getElementById('textScale').value=scale;pendingScale=scale;}
let pendingScale=null;changeTextScale(${safeJSON(Keychain.contains('pjatk.textScale')?Keychain.get('pjatk.textScale'):'100')});pendingScale=null;

const APPEARANCE_COLOR_KEYS=${safeJSON(APPEARANCE_COLOR_KEYS)},APPEARANCE_SKINS=${safeJSON(APPEARANCE_SKINS)};
${normalizeAppearance.toString()}
let appearance=normalizeAppearance(${safeJSON(loadAppearance())}),pendingAppearance=null,lecturerRevision=0;
function colorRGB(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function colorHex(rgb){return '#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');}
function mixColor(from,to,amount){const a=colorRGB(from),b=colorRGB(to);return colorHex(a.map((v,i)=>v+(b[i]-v)*amount));}
function luminance(hex){return colorRGB(hex).map(v=>{v/=255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);}
function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function readableColor(color,backgrounds){
 if(backgrounds.every(bg=>contrast(color,bg)>=4.5))return color;
 const target=luminance(backgrounds[0])>.179?'#000000':'#ffffff';
 for(let step=1;step<=100;step++){const candidate=mixColor(color,target,step/100);if(backgrounds.every(bg=>contrast(candidate,bg)>=4.5))return candidate;}
 return target;
}
function applyAppearance(){
 document.getElementById('skinEditActions').hidden=appearance.skin==='custom'&&!appearance.editBase;
 document.getElementById('saveCustomSkin').textContent=appearance.customSkin?'Nadpisz własną skórkę':'Zapisz jako własną skórkę';
 const customBackground=appearance.theme==='custom';
 const dark=customBackground?luminance(appearance.colors.background)<.179:appearance.theme==='dark';
 const background=customBackground?appearance.colors.background:(dark?'#111111':'#f2f2f7');
 const base=APPEARANCE_SKINS.find(skin=>skin.id===(appearance.skin==='custom'?appearance.customSkin?.base:appearance.skin));
 const selectedSkin=appearance.skin==='custom'?null:(base||APPEARANCE_SKINS.find(skin=>skin.id==='grafit'));
 document.getElementById('currentSkinLabel').textContent=selectedSkin?.name||'Własna';
 const japaneseLabel=document.getElementById('currentSkinJapanese');
 japaneseLabel.textContent=selectedSkin?.japanese?' · '+selectedSkin.japanese+'（'+selectedSkin.reading+'）':'';
 japaneseLabel.hidden=!selectedSkin?.japanese;
 const surface=base&&background===base.colors.background?base.surface:(customBackground?mixColor(background,dark?'#000000':'#ffffff',dark?.14:.13):(dark?'#202020':'#ffffff'));
 document.documentElement.setAttribute('data-theme',dark?'dark':'light');
 const style=document.documentElement.style,finished=customBackground?mixColor(background,surface,.55):(dark?'#1a1a1a':'#e9e9ee');
 const preferredText=base?.text||(dark?'#f5f5f5':'#171717'),preferredSecondary=base?.secondary||(dark?'#aaaaaa':'#58585f');
 const text=readableColor(preferredText,[background]),secondary=readableColor(preferredSecondary,[background]);
 const surfaceText=readableColor(preferredText,[surface]),surfaceSecondary=readableColor(preferredSecondary,[surface]);
 const interfaceColor=appearance.colors.interface||(dark?'#5895ff':'#245dc1');
 const accent=readableColor(interfaceColor,[background]);
 const actionSurface=appearance.colors.buttonBackground||(customBackground?mixColor(surface,surfaceText,.06):(dark?'#292e37':'#e8ecf3'));
 const primary=base?.accentButtons&&appearance.colors.buttonBackground===base.colors.buttonBackground?interfaceColor:(appearance.colors.buttonBackground||appearance.colors.interface||'#2865c8'),primaryInk=readableColor(base?.text||'#ffffff',[primary]);
 const actionBorder=mixColor(actionSurface,readableColor(preferredText,[actionSurface]),.38);
 const actionIcon=readableColor(interfaceColor,[actionSurface]);
 const calendarBackground=appearance.colors.calendarBackground||surface;
 const selected=readableColor(appearance.colors.interface||'#245dc1',[calendarBackground]);
 for(const [key,value] of Object.entries({background,card:surface,text,secondary,accent,'surface-text':surfaceText,'surface-secondary':surfaceSecondary,'finished-bg':finished,'interface-color':interfaceColor,'background-color':background,'action-primary':primary,'action-ink':primaryInk,'action-surface':actionSurface,'action-border':actionBorder,'action-icon':actionIcon,'surface-accent':readableColor(interfaceColor,[surface]),'button-text':readableColor(preferredText,[actionSurface]),'calendar-background':calendarBackground,'calendar-text':readableColor(preferredText,[calendarBackground]),'calendar-secondary':readableColor(preferredSecondary,[calendarBackground]),'calendar-accent':readableColor(interfaceColor,[calendarBackground]),'calendar-selected':selected,'calendar-selected-ink':readableColor('#ffffff',[selected]),'warning-ink':readableColor(dark?'#ffc14d':'#8a5000',[background]),'danger-ink':readableColor('#e5484d',[surface])}))style.setProperty('--'+key,value);
 const defaults=dark?{lecture:'#5895ff',exercise:'#34c759',break:'#e5b35b',current:'#ffc14d'}:{lecture:'#245dc1',exercise:'#21863c',break:'#8b5e0b',current:'#b77900'};
 const colors={...defaults,...appearance.colors};
 const presetBreakBackground=base&&background===base.colors.background&&colors.break===base.colors.break?base.breakBackground:null;
 const breakBackground=presetBreakBackground||(customBackground?mixColor(surface,colors.break,.07):(appearance.colors.break?mixColor(background,colors.break,.07):(dark?'#211c14':'#fff6e5')));
 for(const key of ['lecture','exercise','break','current']){style.setProperty('--'+key+'-color',colors[key]);document.getElementById(key+'Color').value=colors[key];}
 for(const key of ['lecture','exercise']){
  const tileBackground=colors[key+'Background']||surface;
  const track=mixColor(tileBackground,colors.current,.18);
  style.setProperty('--'+key+'-background',tileBackground);
  style.setProperty('--'+key+'-text',readableColor(preferredText,[tileBackground]));
  style.setProperty('--'+key+'-secondary',readableColor(preferredSecondary,[tileBackground]));
  style.setProperty('--'+key+'-ink',readableColor(colors[key],[tileBackground]));
  style.setProperty('--'+key+'-current-outline',readableColor(colors.current,[tileBackground]));
   style.setProperty('--'+key+'-current-track',track);
  style.setProperty('--'+key+'-current-fill',readableColor(colors.current,[track]));
  document.getElementById(key+'BackgroundColor').value=tileBackground;
 }
 const breakInk=readableColor(colors.break,[breakBackground,background]);
 style.setProperty('--break-background',breakBackground);style.setProperty('--break-ink',breakInk);
 style.setProperty('--break-progress-track',mixColor(breakBackground,breakInk,.18));
 const customCurrent=!!appearance.colors.current||customBackground;
 const currentBackground=customCurrent?mixColor(surface,colors.current,.10):(dark?'#30291b':'#fff5da');
 const currentTrack=customCurrent?mixColor(currentBackground,colors.current,.22):(dark?'#4b3b22':'#e8d9b3');
 const currentBadge=customCurrent?colors.current:(dark?'#ffc14d':'#805400');
 style.setProperty('--current-background',currentBackground);style.setProperty('--current-track',currentTrack);
 style.setProperty('--current-ink',customCurrent?readableColor(colors.current,[currentBackground]):(dark?'#ffd17a':'#805400'));
 style.setProperty('--current-badge',currentBadge);style.setProperty('--current-badge-ink',customCurrent?readableColor('#ffffff',[currentBadge]):(dark?'#201707':'#ffffff'));
 style.setProperty('--current-fill',customCurrent?readableColor(colors.current,[currentTrack]):colors.current);
 document.getElementById('showBreaks').checked=appearance.showBreaks;document.getElementById('showLecturers').checked=appearance.showLecturers;
 document.getElementById('interfaceColor').value=interfaceColor;document.getElementById('backgroundColor').value=background;
 document.getElementById('buttonBackgroundColor').value=actionSurface;document.getElementById('calendarBackgroundColor').value=calendarBackground;
 for(const button of document.querySelectorAll('button[data-skin]')){
  const preset=APPEARANCE_SKINS.find(skin=>skin.id===button.dataset.skin);
  const saved=appearance.customSkin;
  const palette=preset?.colors||saved?.colors||appearance.colors;
  const skinBackground=palette.background||(saved?.theme==='light'?'#f2f2f7':'#151719');
  const skinInterface=palette.interface||'#5895ff';
  button.style.setProperty('--skin-background',button.dataset.skin==='jednorozec'?'linear-gradient(135deg,'+palette.lectureBackground+','+skinBackground+' 55%,'+palette.exerciseBackground+')':skinBackground);
  button.style.setProperty('--skin-icon',readableColor(skinInterface,[skinBackground]));
  button.style.setProperty('--skin-border',mixColor(skinBackground,readableColor('#ffffff',[skinBackground]),.25));
  button.setAttribute('aria-pressed',String(appearance.skin===button.dataset.skin));
  if(button.dataset.skin==='custom'){button.dataset.empty=String(!saved);button.disabled=false;const label=saved?'Własna skórka':'Własna skórka — utwórz z bieżących kolorów';button.setAttribute('aria-label',label);button.title=label;}
 }
 const message=appearance.editBase?'Niezapisane zmiany kolorów':'';
 const status=document.getElementById('skinStatus');if(status.textContent!==message)status.textContent=message;
}
function queueAppearance(){appearance=normalizeAppearance(appearance);pendingAppearance=normalizeAppearance(appearance);applyAppearance();}
function changeBreakVisibility(value){appearance.showBreaks=!!value;queueAppearance();renderLessons();}
function changeLecturerVisibility(value){
 if(!value)lecturerRevision++;
 appearance.showLecturers=!!value;queueAppearance();renderLessons();
}
function saveCustomSkin(){
 if(appearance.skin==='custom'&&!appearance.editBase)return;
 const existed=!!appearance.customSkin,base=appearance.skin==='custom'?appearance.customSkin?.base:appearance.skin;
 appearance.customSkin={base:APPEARANCE_SKINS.some(skin=>skin.id===base)?base:null,theme:appearance.theme,colors:{...appearance.colors}};
 appearance.skin='custom';delete appearance.editBase;queueAppearance();
 const status=document.getElementById('skinStatus');status.textContent=existed?'Własna skórka nadpisana':'Własna skórka zapisana';status.focus();
}
function selectSkin(id){
 const preset=APPEARANCE_SKINS.find(skin=>skin.id===id);
 if(id!=='custom'&&!preset)return;
 if(id==='custom'){
  if(!appearance.customSkin){
   const base=APPEARANCE_SKINS.some(skin=>skin.id===appearance.skin)?appearance.skin:null;
   appearance.customSkin={base,theme:appearance.theme,colors:{...appearance.colors}};
  }
  const saved=appearance.customSkin;appearance.skin='custom';appearance.theme=saved.theme;appearance.colors={...saved.colors};
 }else{appearance.skin=id;appearance.theme='custom';appearance.colors={...preset.colors};}
 delete appearance.editBase;queueAppearance();
 if(id==='custom'){
  const editor=document.getElementById('customAppearanceEditor');editor.open=true;
  editor.querySelector('summary').focus({preventScroll:true});editor.scrollIntoView({block:'nearest'});
 }else{
  const target=document.querySelector('button[data-skin="'+id+'"]');if(target)target.focus();
 }
}
function changeTileColor(key,value){
 if(!APPEARANCE_COLOR_KEYS.includes(key)||!/^#[0-9a-f]{6}$/i.test(value))return;
 value=value.toLowerCase();if(appearance.colors[key]===value)return;
 if(!appearance.editBase)appearance.editBase={skin:appearance.skin,theme:appearance.theme,colors:{...appearance.colors}};
 appearance.colors[key]=value;if(key==='background')appearance.theme='custom';queueAppearance();
}
function resetUserPreferences(){
 appearance=normalizeAppearance(null);pendingAppearance=null;
 changeTextScale('100');pendingScale=null;pendingLogin=null;
 document.getElementById('loginUsername').value='';document.getElementById('loginPassword').value='';document.getElementById('loginRemember').checked=true;maskLoginPassword();
 applyAppearance();
}
function showDemo(data){
 demoPreferences={appearance:JSON.parse(JSON.stringify(appearance)),scale:document.getElementById('textScale').value};
 demoMode=true;pendingAppearance=null;pendingScale=null;pendingLogin=null;
 closeLogin(true);closeCalendar();viewMode='day';resetPlan();updateAccountActions();updatePlan(data);
 setStatus('Przykładowe dane. Bez połączenia z uczelnią.');
 currentPage.scrollTop=0;document.getElementById('weekView').scrollTop=0;scrollToRelevant();
 document.getElementById('planTitle').focus({preventScroll:true});
}
function finishDemoView(){
 const panel=document.getElementById('settingsPanel');if(panel.open)panel.close();
 closeCalendar();viewMode='day';demoMode=false;resetPlan();
 if(demoPreferences){appearance=normalizeAppearance(demoPreferences.appearance);changeTextScale(demoPreferences.scale);applyAppearance();}
 demoPreferences=null;pendingAppearance=null;pendingScale=null;pendingLogin=null;pendingAction='';
 updateAccountActions();setStatus('Zaloguj się, aby pobrać plan.');setBusy(false);openLogin();
}
applyAppearance();
document.getElementById('settingsPanel').addEventListener('close',()=>{
 stopLogoutReveal();
 const fromWelcome=aboutFromWelcome;aboutFromWelcome=false;document.getElementById('settingsPanel').classList.remove('welcome-about');document.getElementById('welcomeInfo').setAttribute('aria-expanded','false');document.getElementById('settingsToggle').setAttribute('aria-expanded','false');setSettingsPage(false);
 if(fromWelcome&&!document.getElementById('loginScreen').hidden){const info=document.getElementById('welcomeInfo'),target=info.getClientRects().length?info:document.getElementById('loginTitle');target.focus({preventScroll:true});}syncWelcomeMotion();
});
document.getElementById('settingsPanel').addEventListener('cancel',event=>{if(!aboutFromWelcome&&!document.getElementById('aboutView').hidden){event.preventDefault();setSettingsPage(false);}});

function updateAccountActions(){
 document.getElementById('logout').hidden=demoMode||(!accountPresent&&!logoutPending);
 document.getElementById('logout').textContent=logoutPending?'Dokończ wylogowanie z serwera':'Wyloguj';
 document.getElementById('refresh').hidden=demoMode||logoutPending;
 document.getElementById('loginBack').hidden=demoMode||!accountPresent||!cachePresent||logoutPending;
 document.getElementById('demoBanner').hidden=!demoMode;
 document.getElementById('demoExitSettings').hidden=!demoMode;
 document.getElementById('welcomeDemo').hidden=accountPresent||logoutPending;
 document.getElementById('demoIntro').hidden=accountPresent||logoutPending;
 document.getElementById('account').textContent=demoMode?'Demo — ustawienia nie będą zapisane':accountName?'Konto: '+accountName:'Brak zapisanego konta';
}
function setAccount(name){accountName=name;accountPresent=!!name;updateAccountActions();}
function setLogoutPending(value){logoutPending=!!value;updateAccountActions();}
function resetPlan(){
 cancelPaging();deferredPlan=null;deferredLecturers=[];deferredLecturerPending=null;deferredRender=false;
 closeCalendar();viewMode='day';weekClickUntil=0;monthClickUntil=0;
 initialDayPending=true;initialScrollDone=false;startupPositionPending=true;
 selectedDay=dayKey(new Date());lastOpenedDay=selectedDay;monthCursor=selectedDay.slice(0,7);
 updatePlan({events:[],metadata:null});currentPage.scrollTop=0;document.getElementById('weekView').scrollTop=0;
}


function utcDate(key){return new Date(key+'T12:00:00Z');}
function utcKey(date){return date.toISOString().slice(0,10);}
const monthFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:'UTC',month:'long',year:'numeric'});
const calendarDateFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:'UTC',dateStyle:'full'});
function adjacent(delta){return delta<0?days.filter(d=>d<selectedDay).pop():days.find(d=>d>selectedDay);}
// Calendar arithmetic uses civil dates at UTC noon, not 24-hour Warsaw intervals.
function shiftDay(key,delta){const date=utcDate(key);date.setUTCDate(date.getUTCDate()+delta);return utcKey(date);}
function weekDates(key){const first=shiftDay(key,-((utcDate(key).getUTCDay()+6)%7));return Array.from({length:7},(_,i)=>shiftDay(first,i));}
const weekMonthFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:'UTC',day:'numeric',month:'long'});
const weekDayFormatter=new Intl.DateTimeFormat('pl-PL',{timeZone:'UTC',weekday:'short'});
function weekRangeLabel(keys){
 const first=utcDate(keys[0]),last=utcDate(keys[6]);
 if(first.getUTCFullYear()!==last.getUTCFullYear())return weekMonthFormatter.format(first)+' '+first.getUTCFullYear()+' – '+weekMonthFormatter.format(last)+' '+last.getUTCFullYear();
 return (first.getUTCMonth()===last.getUTCMonth()?first.getUTCDate():weekMonthFormatter.format(first))+' – '+weekMonthFormatter.format(last)+' '+last.getUTCFullYear();
}
function setViewMode(mode){
 if(!['day','week'].includes(mode)||mode===viewMode)return;
 if(mode==='day'){
  const keys=weekDates(selectedDay),today=dayKey(new Date());
  const target=keys.includes(lastOpenedDay)?lastOpenedDay:keys.includes(today)?today:keys.find(key=>(grouped[key]||[]).length)||keys[0];
  viewMode='day';closeCalendar();setDay(target);return;
 }
 lastOpenedDay=selectedDay;
 cancelPaging();closeCalendar();viewMode=mode;render();flushDeferred();
 if(mode==='week')document.getElementById('weekView').scrollTop=0;
}
function toggleViewMode(){setViewMode(viewMode==='day'?'week':'day');}
function openWeekDay(key){viewMode='day';closeCalendar();setDay(key);document.getElementById('viewToggle').focus({preventScroll:true});}
function setDay(key,remember=true){
 cancelPaging();initialDayPending=false;selectedDay=key;if(remember)lastOpenedDay=key;monthCursor=key.slice(0,7);render();currentPage.scrollTop=0;document.getElementById('weekView').scrollTop=0;flushDeferred();
}
function goToday(){viewMode='day';closeCalendar();setDay(dayKey(new Date()));scrollToRelevant();}
function changeDay(delta){if(isPaging())return;if(viewMode==='week'){closeCalendar();setDay(shiftDay(selectedDay,delta*7),false);return;}const target=adjacent(delta);if(target){closeCalendar();settlePage(delta,250);}}
function closeCalendar(){
 cancelMonthPaging();
 const panel=document.getElementById('calendarPanel'),restore=panel.contains(document.activeElement);
 panel.hidden=true;document.getElementById('content').classList.remove('calendar-open');
 const b=document.getElementById('date');b.setAttribute('aria-expanded','false');
 if(restore)b.focus({preventScroll:true});
 flushDeferred();
}
function toggleCalendar(){if(isPaging())return;const panel=document.getElementById('calendarPanel');if(!panel.hidden){closeCalendar();return;}monthCursor=selectedDay.slice(0,7);panel.hidden=false;document.getElementById('content').classList.add('calendar-open');const b=document.getElementById('date');b.setAttribute('aria-expanded','true');renderCalendar();document.getElementById('content').scrollTop=0;const day=panel.querySelector('#calendarGrid [aria-pressed=true]')||panel.querySelector('#calendarGrid button');if(day)day.focus({preventScroll:true});}
function shiftedMonth(key,delta){const d=utcDate(key+'-01');d.setUTCMonth(d.getUTCMonth()+delta);return utcKey(d).slice(0,7);}
function changeMonth(delta){if(isPaging())return;settleMonth(delta,250);}
function announceNavigation(message){
 const status=document.getElementById('navigationStatus');
 if(document.getElementById('loginScreen').hidden&&!document.getElementById('logoutProgress').open&&status.textContent!==message)status.textContent=message;
}
function renderCalendar(){
 const panel=document.getElementById('calendarPanel'),active=document.activeElement,restore=panel.contains(active);
 document.getElementById('monthTitle').textContent=monthFormatter.format(utcDate(monthCursor+'-01'));
 for(const [id,delta] of [['monthBefore',-1],['calendarGrid',0],['monthAfter',1]])renderCalendarPage(document.getElementById(id),shiftedMonth(monthCursor,delta),delta===0);
 // A month change removes date buttons. Keep keyboard/VoiceOver focus in the calendar.
 if(active&&restore&&!active.isConnected)document.getElementById('monthTitle').focus({preventScroll:true});
}
function renderCalendarPage(target,keyMonth,interactive){
 const grid=document.createElement('div');
 const first=utcDate(keyMonth+'-01');const y=first.getUTCFullYear(),m=first.getUTCMonth();
 for(const label of ['Pn','Wt','Śr','Cz','Pt','So','Nd']){const el=document.createElement('div');el.className='weekday';el.textContent=label;grid.appendChild(el);}
 const offset=(first.getUTCDay()+6)%7;for(let i=0;i<offset;i++)grid.appendChild(document.createElement('span'));
 const count=new Date(Date.UTC(y,m+1,0)).getUTCDate();const today=dayKey(new Date());
 for(let i=1;i<=count;i++){const key=utcKey(new Date(Date.UTC(y,m,i,12)));const b=document.createElement('button');b.type='button';b.setAttribute('data-render-key',key);b.textContent=i;b.className=(grouped[key]?'has-class ':'')+(key===today?'today ':'')+(key===selectedDay?'selected':'');b.setAttribute('aria-label',calendarDateFormatter.format(utcDate(key))+(grouped[key]?', zajęcia':''));b.setAttribute('aria-pressed',String(key===selectedDay));if(key===today)b.setAttribute('aria-current','date');if(interactive)b.onclick=()=>{closeCalendar();setDay(key);document.getElementById('date').focus({preventScroll:true});};else b.tabIndex=-1;grid.appendChild(b);}
 target.style.setProperty('--calendar-weeks',String(Math.ceil((offset+count)/7)));
 reconcileChildren(target,grid.childNodes);
}
let lastSync=null;
function syncLabel(){if(!lastSync)return '';const d=new Date(lastSync);return '✓ Zaktualizowano '+(dayKey(d)===dayKey(new Date())?'o '+timeFormatter.format(d):d.toLocaleString('pl-PL',{timeZone:tz,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}));}
function setStatus(message,warning=false){message=notificationText(message);const el=document.getElementById('status');const sync=document.getElementById('sync');sync.textContent=syncLabel();el.textContent=message==='Plan aktualny'&&lastSync?'':message;el.classList.toggle('warning',warning);if(startupInitialized&&message!=='Synchronizacja…'&&days.length&&startupPositionPending)finishStartup();}

let initialDayPending=true, initialScrollDone=false, startupPositionPending=true, startupInitialized=false;
function positionStartup(){
 if(viewMode!=='day'||!startupPositionPending||isPaging()||document.hidden||!days.length||currentPage.clientHeight<=0)return;
 if(selectedDay!==dayKey(new Date()))return;
 const card=relevantCard();
 if(card)currentPage.scrollTop+=card.getBoundingClientRect().top-currentPage.getBoundingClientRect().top-2;
}
function finishStartup(){positionStartup();startupPositionPending=false;}
function cancelStartup(){startupPositionPending=false;initialScrollDone=true;}

function relevantCard(){return currentPage.querySelector('.card.current, .break-card.current')||currentPage.querySelector('.card.upcoming');}
function scrollToRelevant(){if(viewMode!=='day'||selectedDay!==dayKey(new Date()))return;const key=selectedDay;requestAnimationFrame(()=>{if(viewMode!=='day'||isPaging()||selectedDay!==key)return;const card=relevantCard();if(card)currentPage.scrollTop+=card.getBoundingClientRect().top-currentPage.getBoundingClientRect().top-2;});}
function updatePlan(data){
 if(isPaging()){deferredPlan=data;return;}
 stagedLecturers.clear();
 cachePresent=!!data.metadata || data.events.length>0;
 updateAccountActions();
 grouped={};eventsByID=new Map();orderedEvents=[];
 for(const source of data.events){const event={...source,startMs:Date.parse(source.start),endMs:Date.parse(source.end)};const key=dayKey(event.start);(grouped[key]||(grouped[key]=[])).push(event);orderedEvents.push(event);eventsByID.set(event.id,event);}
 orderedEvents.sort((a,b)=>a.startMs-b.startMs);
 for(const items of Object.values(grouped))items.sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs);
 days=Object.keys(grouped).sort();
 // Login focus cancels automatic scrolling, not the initial choice of a class day.
 // Explicit date navigation (including Today) consumes this choice instead.
 if(!selectedDay||initialDayPending){
  const now=Date.now(),today=dayKey(now),firstClass=orderedEvents.find(event=>event.endMs>now);
  const firstClassDay=firstClass?dayKey(firstClass.start):null;
  selectedDay=firstClassDay||today;lastOpenedDay=selectedDay;monthCursor=selectedDay.slice(0,7);
  if(firstClassDay)initialDayPending=false;
 }
 lastSync=data.metadata&&data.metadata.lastSync;document.getElementById('sync').textContent=syncLabel();render();if(!initialScrollDone&&days.length){initialScrollDone=true;positionStartup();}
}
function updateLecturers(updates,pendingCodes=null){
 if(isPaging()){
  deferredLecturers.push(...updates);deferredLecturerPending=pendingCodes;
  return;
 }
 for(const update of updates){
  const event=eventsByID.get(update.id);
  if(!event||event.start!==update.start||event.end!==update.end)continue;
  const date=dayKey(event.start);
  if(!stagedLecturers.has(date))stagedLecturers.set(date,new Map());
  stagedLecturers.get(date).set(event,update.lecturer);
 }
 const pending=new Set(pendingCodes);
 let changed=false;
 for(const [date,dayUpdates] of stagedLecturers){
  if(grouped[date].some(event=>pending.has(event.subject)))continue;
  for(const [event,lecturer] of dayUpdates)event.lecturer=lecturer;
  stagedLecturers.delete(date);
  changed=true;
 }
 if(changed&&viewMode==='day'){renderLessons();return true;}
 return false;
}
function durationLabel(ms){
 const minutes=Math.max(1,Math.ceil(ms/60000));
 const hours=Math.floor(minutes/60), rest=minutes%60;
 return hours?(hours+' godz.'+(rest?' '+rest+' min':'')):(minutes+' min');
}
function nextLabel(start,now){
 const key=dayKey(start), today=dayKey(now);
 const tomorrow=utcDate(today);tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
 if(key===today)return 'za '+durationLabel(start-now);
 if(key===utcKey(tomorrow))return 'jutro, '+timeFormatter.format(new Date(start));
 return 'za '+Math.round((utcDate(key)-utcDate(today))/86400000)+' dni';
}
function nextEvent(now){
 let left=0,right=orderedEvents.length;
 while(left<right){const middle=(left+right)>>>1;if(orderedEvents[middle].startMs<=now)left=middle+1;else right=middle;}
 return orderedEvents[left]||null;
}
// Retain live DOM nodes (including text nodes) during minute/detail updates.
// Keys identify events/dates; no account or plan is kept outside the current render.
function renderKey(node){return node.nodeType===1?node.getAttribute('data-render-key'):null;}
function sameRenderType(a,b){return a.nodeType===b.nodeType&&(a.nodeType!==1||(a.localName===b.localName&&a.namespaceURI===b.namespaceURI));}
function reconcileChildren(target,desiredChildren){
 const keyed=new Map(Array.from(target.childNodes).filter(node=>renderKey(node)!==null).map(node=>[renderKey(node),node]));
 let cursor=target.firstChild;
 for(const desired of Array.from(desiredChildren)){
  const key=renderKey(desired);
  let node=key!==null?keyed.get(key):cursor&&renderKey(cursor)===null?cursor:null;
  if(node&&!sameRenderType(node,desired))node=null;
  if(node){
   if(key!==null)keyed.delete(key);
   if(node.nodeType===3){if(node.nodeValue!==desired.nodeValue)node.nodeValue=desired.nodeValue;}
   else if(node.nodeType===1){
    for(const attr of Array.from(node.attributes))if(!desired.hasAttribute(attr.name))node.removeAttribute(attr.name);
    for(const attr of Array.from(desired.attributes))if(node.getAttribute(attr.name)!==attr.value)node.setAttribute(attr.name,attr.value);
    node.onclick=desired.onclick;
    reconcileChildren(node,desired.childNodes);
   }
   if(node===cursor)cursor=cursor.nextSibling;else target.insertBefore(node,cursor);
  }else target.insertBefore(desired,cursor);
 }
 while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
}
function renderBreak(schedule,start,end,now){
 const current=start<=now&&now<end;
 const card=document.createElement('article');card.setAttribute('data-render-key','break:'+start+':'+end);card.className='break-card'+(current?' current':end<=now?' finished':'');
 const title=document.createElement('h2');title.className='break-title';
 const icon=document.createElement('span');icon.className='break-icon';icon.setAttribute('aria-hidden','true');
 // Fixed local markup: no external icon service or untrusted calendar content.
 icon.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M5 8h12v8a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4Z"/><path d="M17 10h2a3 3 0 0 1 0 6h-2M3 22h16M8 3v2M12 2v3M16 3v2"/></svg>';
 const label=document.createElement('span');label.textContent='Przerwa · '+durationLabel(end-start);title.append(icon,label);
 const time=document.createElement('div');time.className='time';time.textContent=timeFormatter.format(new Date(start))+' – '+timeFormatter.format(new Date(end));card.append(title,time);
 if(current){
  const status=document.createElement('div');status.className='break-status';status.textContent='Trwa teraz · pozostało '+durationLabel(end-now);card.appendChild(status);
  const percent=Math.max(0,Math.min(100,(now-start)/(end-start)*100));
  const progress=document.createElement('div');progress.className='break-progress';progress.setAttribute('role','progressbar');progress.setAttribute('aria-label','Postęp przerwy');progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax','100');progress.setAttribute('aria-valuenow',String(Math.round(percent)));progress.setAttribute('aria-valuetext','Pozostało '+durationLabel(end-now));
  const fill=document.createElement('span');fill.style.width=percent+'%';progress.appendChild(fill);card.appendChild(progress);
 }
 schedule.appendChild(card);
}
function renderPage(target,key,now,next){
 const schedule=document.createElement('div');
 if(target.getAttribute('role')!=='region')target.setAttribute('role','region');
 const label=key?'Zajęcia i przerwy: '+calendarDateFormatter.format(utcDate(key)):'Brak sąsiedniego dnia';
 if(target.getAttribute('aria-label')!==label)target.setAttribute('aria-label',label);
 if(!key){reconcileChildren(target,[]);return;}
 const items=grouped[key]||[];
 const counter=document.createElement('div');counter.className='counter';counter.setAttribute('data-render-key','counter');counter.textContent='Liczba zajęć: '+items.length;schedule.appendChild(counter);
 if(!items.length){const empty=document.createElement('div');empty.className='empty';empty.setAttribute('data-render-key','empty');empty.textContent=demoMode?'Brak przykładowych zajęć na ten dzień':'Brak zajęć w zapisanym planie na ten dzień';schedule.appendChild(empty);}
 let occupiedUntil=null;
 for(const event of items){
  const start=event.startMs,end=event.endMs;
  // Keep the end of the entire occupied block, including nested lessons.
  if(appearance.showBreaks&&occupiedUntil!==null&&start>occupiedUntil)renderBreak(schedule,occupiedUntil,start,now);
  occupiedUntil=occupiedUntil===null?end:Math.max(occupiedUntil,end);
  const state=end<=now?'finished':start<=now&&now<end?'current':event===next?'upcoming':'';
  const card=document.createElement('article');card.setAttribute('data-render-key','lesson:'+event.id+':'+event.start+':'+event.end);card.className='card'+(event.type==='ćwiczenia'?' exercise':'')+(state?' '+state:'');
  const time=document.createElement('div');time.className='time';time.textContent=timeFormatter.format(new Date(event.start))+' – '+timeFormatter.format(new Date(event.end));
  const subject=document.createElement('h2');subject.className='subject';subject.textContent=event.fullName?event.subject+' - '+event.fullName:event.subject;
  const details=document.createElement('div');details.className='details';details.textContent=event.type+' · Sala '+event.room;if(subject.textContent.length>38)subject.classList.add('long');if(subject.textContent.length>58)subject.classList.add('very-long');card.append(time,subject,details);
  if(appearance.showLecturers&&event.lecturer){const lecturer=document.createElement('div');lecturer.className='lecturer';lecturer.setAttribute('data-render-key','lecturer');lecturer.textContent=event.lecturer;card.appendChild(lecturer);}
  if(state){
   const status=document.createElement('div');status.className='lesson-status';status.setAttribute('data-render-key','status');
   const label=document.createElement('span');label.textContent=state==='finished'?'Zakończone':state==='current'?'● TRWA TERAZ':'Następne';status.appendChild(label);
   if(state!=='finished'){const info=document.createElement('span');info.textContent=state==='current'?'Do końca: '+durationLabel(end-now):nextLabel(start,now);status.appendChild(info);}
   card.appendChild(status);
   if(state==='current'){
    const percent=Math.max(0,Math.min(100,(now-start)/(end-start)*100));
    const progress=document.createElement('div');progress.className='lesson-progress';progress.setAttribute('data-render-key','progress');progress.setAttribute('role','progressbar');progress.setAttribute('aria-label','Postęp zajęć');progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax','100');progress.setAttribute('aria-valuenow',String(Math.round(percent)));
    const fill=document.createElement('span');fill.style.width=percent+'%';progress.appendChild(fill);card.appendChild(progress);
   }
  }
  schedule.appendChild(card);
 }
 reconcileChildren(target,schedule.childNodes);
}
function weekElement(tag,className,text){const node=document.createElement(tag);node.className=className;if(text!==undefined)node.textContent=text;return node;}
function renderWeek(){
 const week=document.getElementById('weekView'),keys=weekDates(selectedDay),now=Date.now(),today=dayKey(now);
 // Keyed reconciliation retains the actual focused button and its descendants.
 const list=weekElement('div','week-days');
 for(const key of keys){
  const items=grouped[key]||[],isToday=key===today;
  const button=weekElement('button','week-day'+(items.length?'':' free')+(isToday?' today':''));button.type='button';button.dataset.day=key;button.setAttribute('data-render-key',key);
  if(isToday)button.setAttribute('aria-current','date');
  const descriptions=items.map(event=>(event.fullName?event.subject+' – '+event.fullName:event.subject)+', '+event.type+', '+timeFormatter.format(new Date(event.startMs))+' – '+timeFormatter.format(new Date(event.endMs))+(event.startMs<=now&&now<event.endMs?', trwa teraz':''));
  button.setAttribute('aria-label',calendarDateFormatter.format(utcDate(key))+'. '+(descriptions.length?descriptions.join('; '):'Brak zajęć w zapisanym planie')+'. Otwórz dzień');
  button.onclick=()=>openWeekDay(key);
  const date=weekElement('span','week-date');date.append(weekElement('span','week-weekday',weekDayFormatter.format(utcDate(key))),weekElement('span','week-number',String(utcDate(key).getUTCDate())));
  const details=weekElement('span','week-details');
  if(items.length){
   let end=items[0].endMs;
   for(const event of items)end=Math.max(end,event.endMs);
   const range=weekElement('span','week-range',timeFormatter.format(new Date(items[0].startMs))+' – '+timeFormatter.format(new Date(end)));
   if(isToday)range.appendChild(weekElement('span','week-today','dzisiaj'));
   details.appendChild(range);
   const lessons=weekElement('span','week-lessons');
   // Keep every event: equal subject codes may represent separate lesson blocks.
   for(const event of items){
    const current=event.startMs<=now&&now<event.endMs;
    const lesson=weekElement('span','week-lesson'+(event.type==='ćwiczenia'?' exercise':'')+(current?' current':''));lesson.setAttribute('data-render-key','lesson:'+event.id+':'+event.start+':'+event.end);
    const marker=weekElement('span','week-marker');marker.setAttribute('aria-hidden','true');
    const info=weekElement('span','week-lesson-info');
    info.append(weekElement('strong','week-code',event.subject),weekElement('span','week-time',timeFormatter.format(new Date(event.startMs))+' – '+timeFormatter.format(new Date(event.endMs))));
    lesson.append(marker,info);lessons.appendChild(lesson);
   }
   details.appendChild(lessons);
  }else details.appendChild(weekElement('span','week-empty','Brak zajęć'));
  const arrow=weekElement('span','week-chevron','›');arrow.setAttribute('aria-hidden','true');
  button.append(date,details,arrow);list.appendChild(button);
 }
 reconcileChildren(week,[list]);const label='Plan tygodnia: '+weekRangeLabel(keys);if(week.getAttribute('aria-label')!==label)week.setAttribute('aria-label',label);
}
function render(){
 const active=document.activeElement,weekly=viewMode==='week';
 document.getElementById('pager').hidden=weekly;document.getElementById('weekView').hidden=!weekly;
 document.getElementById('viewToggle').setAttribute('aria-label',weekly?'Plan tygodnia. Pokaż dzień':'Plan dnia. Pokaż tydzień');
 document.getElementById('viewToggle').dataset.view=viewMode;
 document.getElementById('viewIcon').setAttribute('d',weekly?'M7 15h4M7 18h7':'M9 11v10M15 11v10');
 document.getElementById('prev').disabled=!weekly&&!days.some(d=>d<selectedDay);
 document.getElementById('next').disabled=!weekly&&!days.some(d=>d>selectedDay);
 document.getElementById('prev').setAttribute('aria-label',weekly?'Poprzedni tydzień':'Poprzedni dzień');document.getElementById('next').setAttribute('aria-label',weekly?'Następny tydzień':'Następny dzień');
 const label=weekly?weekRangeLabel(weekDates(selectedDay)):dateFormatter.format(utcDate(selectedDay));
 document.getElementById('date').textContent=label;document.getElementById('date').setAttribute('aria-label','Wybierz datę: '+label);
 if(!document.getElementById('calendarPanel').hidden)renderCalendar();
 renderLessons();
 const count=weekly?weekDates(selectedDay).reduce((sum,key)=>sum+(grouped[key]||[]).length,0):(grouped[selectedDay]||[]).length;
 announceNavigation(label+'. Liczba zajęć: '+count);
 if(active&&['prev','next'].includes(active.id)&&active.disabled)document.getElementById('date').focus({preventScroll:true});
}
const pager=document.getElementById('pager'),track=document.getElementById('dayTrack');
const beforePage=document.getElementById('dayBefore'),currentPage=document.getElementById('dayCurrent'),afterPage=document.getElementById('dayAfter');
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
function syncMotionPreference(){syncWelcomeMotion();if(reducedMotion.matches){stopLogoutReveal();if(monthComplete)monthComplete();else if(monthGesture){stopMonthFrame();positionMonth(0);}}}
if(reducedMotion.addEventListener)reducedMotion.addEventListener('change',syncMotionPreference);else if(reducedMotion.addListener)reducedMotion.addListener(syncMotionPreference);
syncWelcomeMotion();
let gesture=null,weekGesture=null,weekClickUntil=0,settling=false,frame=0,finishTimer=0,transitionHandler=null,offset=0,deferredPlan=null,deferredRender=false,deferredLecturers=[],deferredLecturerPending=null;
let monthGesture=null,monthSettling=false,monthFrame=0,monthTimer=0,monthTransition=null,monthComplete=null,monthOffset=0,monthClickUntil=0;
function isPaging(){return settling||!!gesture||!!weekGesture||monthSettling||!!monthGesture;}
function renderLessons(){
 if(isPaging()){deferredRender=true;return;}
 if(viewMode==='week'){const week=document.getElementById('weekView'),scroll=week.scrollTop;renderWeek();week.scrollTop=scroll;return;}
 const scroll=currentPage.scrollTop;
 const now=Date.now(), next=nextEvent(now);
 renderPage(beforePage,adjacent(-1),now,next);renderPage(currentPage,selectedDay,now,next);renderPage(afterPage,adjacent(1),now,next);
 beforePage.scrollTop=0;afterPage.scrollTop=0;
 // WebKit can retain an empty clip after a scrollable day becomes a short day.
 // Rebuild that scroll layer in the same task, preserving the visible position.
 if(currentPage.scrollHeight<=currentPage.clientHeight){
  const overflow=currentPage.style.overflowY;currentPage.style.overflowY='hidden';
  void currentPage.offsetHeight;currentPage.style.overflowY=overflow;
 }
 currentPage.scrollTop=scroll;
}
function flushDeferred(){
 if(isPaging())return;
 const data=deferredPlan,redraw=deferredRender,updates=deferredLecturers,pending=deferredLecturerPending;
 deferredPlan=null;deferredRender=false;deferredLecturers=[];deferredLecturerPending=null;
 if(data)updatePlan(data);
 const repainted=(updates.length||pending!==null)&&updateLecturers(updates,pending);
 if(!data&&redraw&&!repainted)renderLessons();
}
// Percentage centering remains valid while the pager is hidden (width zero).
// Only the gesture offset uses pixels; unhide/resize cannot reveal a side page.
function position(px){offset=px;track.style.transform='translate3d(-100%,0,0) translate3d('+px+'px,0,0)';}
function queuePosition(px){offset=px;if(!frame)frame=requestAnimationFrame(()=>{frame=0;position(offset);});}
function stopFrame(){if(frame){cancelAnimationFrame(frame);frame=0;}}
function cancelPaging(){
 cancelMonthPaging();
 gesture=null;weekGesture=null;settling=false;stopFrame();clearTimeout(finishTimer);if(transitionHandler){track.removeEventListener('transitionend',transitionHandler);transitionHandler=null;}
 pager.classList.remove('dragging');track.style.transition='none';position(0);
}
function settlePage(delta,duration){
 if(settling)return;const target=delta?adjacent(delta):null;if(delta&&!target)delta=0;
 stopFrame();position(offset);gesture=null;settling=true;pager.classList.remove('dragging');
 const complete=()=>{
  if(!settling)return;
  clearTimeout(finishTimer);if(transitionHandler){track.removeEventListener('transitionend',transitionHandler);transitionHandler=null;}
  // Recenter and replace pages in the same frame, without a second animation.
  track.style.transition='none';position(0);settling=false;
  if(delta&&target){initialDayPending=false;selectedDay=target;monthCursor=target.slice(0,7);currentPage.scrollTop=0;render();currentPage.scrollTop=0;}else renderLessons();
  flushDeferred();
 };
 if(reducedMotion.matches||(!delta&&Math.abs(offset)<1)){complete();return;}
 void track.getBoundingClientRect();
 track.style.transition='transform '+duration+'ms cubic-bezier(0.22,1,0.36,1)';
 transitionHandler=e=>{if(e.target===track&&e.propertyName==='transform')complete();};track.addEventListener('transitionend',transitionHandler);
 finishTimer=setTimeout(complete,duration+100);position(-delta*pager.clientWidth);
}
// Touch Events avoid pointer cancellation by the iOS scrolling container.
pager.addEventListener('touchstart',e=>{
 if(window.visualViewport&&window.visualViewport.scale>1.01){cancelPaging();flushDeferred();return;}
 if(settling||e.touches.length!==1){if(gesture){cancelPaging();flushDeferred();}return;}
 const t=e.touches[0];gesture={id:t.identifier,x:t.clientX,y:t.clientY,axis:null,samples:[{x:t.clientX,t:performance.now()}]};
 track.style.transition='none';
},{passive:true});
pager.addEventListener('touchmove',e=>{
 const g=gesture;if(!g)return;
 if(e.touches.length!==1){cancelPaging();flushDeferred();return;}
 const t=e.touches[0];if(t.identifier!==g.id)return;
 const dx=t.clientX-g.x,dy=t.clientY-g.y;
 if(!g.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=8){
  if(Math.abs(dx)>Math.abs(dy)*1.2){g.axis='x';pager.classList.add('dragging');}
  else if(Math.abs(dy)>=Math.abs(dx)){gesture=null;flushDeferred();return;}
 }
 if(g.axis!=='x')return;
 if(e.cancelable)e.preventDefault();
 const now=performance.now();g.samples.push({x:t.clientX,t:now});g.samples=g.samples.filter(v=>now-v.t<=120);
 if(reducedMotion.matches)return;
 const width=pager.clientWidth,canMove=!!adjacent(dx<0?1:-1);
 queuePosition(canMove?Math.max(-width,Math.min(width,dx)):Math.sign(dx)*Math.min(width*.18,Math.abs(dx)*.18));
},{passive:false});
function endTouch(e,cancelled){
 const g=gesture;if(!g)return;
 const t=Array.from(e.changedTouches).find(t=>t.identifier===g.id);if(!t&&!cancelled)return;
 const dx=t?t.clientX-g.x:offset,now=performance.now();const samples=g.samples.filter(v=>now-v.t<=120);const first=samples[0];
 const velocity=first&&t?(t.clientX-first.x)/Math.max(1,now-first.t):0;
 const direction=dx<0?1:-1;
 const commit=!cancelled&&g.axis==='x'&&!!adjacent(direction)&&(Math.abs(dx)>=pager.clientWidth*.25||(Math.abs(dx)>=24&&Math.abs(velocity)>=.5&&Math.sign(velocity)===Math.sign(dx)));
 gesture=null;
 if(g.axis==='x')settlePage(commit?direction:0,commit?Math.round(150+100*Math.max(0,1-Math.abs(dx)/Math.max(1,pager.clientWidth))):190);
 else{cancelPaging();flushDeferred();}
}
pager.addEventListener('touchend',e=>endTouch(e,false),{passive:true});
pager.addEventListener('touchcancel',e=>endTouch(e,true),{passive:true});
// Week swipes act on the existing vertical scroller; they never move day pages.
const weekScroller=document.getElementById('weekView');
function cancelWeekGesture(){
 if(!weekGesture)return;
 if(weekGesture.axis==='x')weekClickUntil=Date.now()+400;
 weekGesture=null;flushDeferred();
}
weekScroller.addEventListener('touchstart',e=>{
 if(window.visualViewport&&window.visualViewport.scale>1.01){cancelWeekGesture();return;}
 if(viewMode!=='week'||e.touches.length!==1){cancelWeekGesture();return;}
 const t=e.touches[0];weekClickUntil=0;
 weekGesture={id:t.identifier,x:t.clientX,y:t.clientY,axis:null,samples:[{x:t.clientX,t:performance.now()}]};
},{passive:true});
weekScroller.addEventListener('touchmove',e=>{
 const g=weekGesture;if(!g)return;
 if(e.touches.length!==1){cancelWeekGesture();return;}
 const t=e.touches[0];if(t.identifier!==g.id){cancelWeekGesture();return;}
 const dx=t.clientX-g.x,dy=t.clientY-g.y;
 if(!g.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=8){
  if(Math.abs(dx)>Math.abs(dy)*1.2)g.axis='x';
  else if(Math.abs(dy)>=Math.abs(dx))g.axis='y';
 }
 if(g.axis!=='x')return;
 if(e.cancelable)e.preventDefault();
 const now=performance.now();g.samples.push({x:t.clientX,t:now});g.samples=g.samples.filter(v=>now-v.t<=120);
},{passive:false});
function endWeekTouch(e,cancelled){
 const g=weekGesture;if(!g)return;
 const t=Array.from(e.changedTouches).find(t=>t.identifier===g.id);if(!t&&!cancelled)return;
 const dx=t?t.clientX-g.x:0,dy=t?t.clientY-g.y:0,now=performance.now(),first=g.samples.find(v=>now-v.t<=120);
 const velocity=first&&t?(t.clientX-first.x)/Math.max(1,now-first.t):0;
 const commit=!cancelled&&viewMode==='week'&&g.axis==='x'&&Math.abs(dx)>Math.abs(dy)*1.2&&(Math.abs(dx)>=weekScroller.clientWidth*.25||(Math.abs(dx)>=24&&Math.abs(velocity)>=.5&&Math.sign(velocity)===Math.sign(dx)));
 if(g.axis==='x')weekClickUntil=Date.now()+400;
 weekGesture=null;
 if(commit)changeDay(dx<0?1:-1);
 flushDeferred();
}
weekScroller.addEventListener('touchend',e=>endWeekTouch(e,false),{passive:true});
weekScroller.addEventListener('touchcancel',e=>endWeekTouch(e,true),{passive:true});
// Calendar pages stay local to the WebView; only the centre month accepts input.
const monthPanel=document.getElementById('calendarPanel'),monthViewport=document.getElementById('monthViewport'),monthTrack=document.getElementById('monthTrack');
function positionMonth(px){monthOffset=px;monthTrack.style.transform='translate3d(-100%,0,0) translate3d('+px+'px,0,0)';}
function stopMonthFrame(){if(monthFrame){cancelAnimationFrame(monthFrame);monthFrame=0;}}
function queueMonthPosition(px){monthOffset=px;if(!monthFrame)monthFrame=requestAnimationFrame(()=>{monthFrame=0;positionMonth(monthOffset);});}
function cancelMonthPaging(){
 if(monthGesture&&monthGesture.axis==='x')monthClickUntil=Date.now()+400;
 monthGesture=null;monthSettling=false;monthComplete=null;stopMonthFrame();clearTimeout(monthTimer);
 if(monthTransition){monthTrack.removeEventListener('transitionend',monthTransition);monthTransition=null;}
 monthViewport.classList.remove('dragging');monthTrack.style.transition='none';positionMonth(0);
}
function settleMonth(delta,duration){
 if(monthSettling||monthPanel.hidden)return;
 const target=shiftedMonth(monthCursor,delta);
 stopMonthFrame();positionMonth(monthOffset);monthGesture=null;monthSettling=true;monthViewport.classList.remove('dragging');
 const complete=()=>{
  if(!monthSettling)return;
  cancelMonthPaging();
  if(delta&&!monthPanel.hidden){initialDayPending=false;monthCursor=target;monthPanel.scrollTop=0;renderCalendar();announceNavigation(monthFormatter.format(utcDate(monthCursor+'-01')));}
  flushDeferred();
 };
 monthComplete=complete;
 if(reducedMotion.matches||(!delta&&Math.abs(monthOffset)<1)){complete();return;}
 void monthTrack.getBoundingClientRect();
 monthTrack.style.transition='transform '+duration+'ms cubic-bezier(0.22,1,0.36,1)';
 monthTransition=e=>{if(e.target===monthTrack&&e.propertyName==='transform')complete();};monthTrack.addEventListener('transitionend',monthTransition);
 monthTimer=setTimeout(complete,duration+100);positionMonth(-delta*monthViewport.clientWidth);
}
function monthInputAvailable(){return !monthPanel.hidden&&!document.hidden&&document.getElementById('loginScreen').hidden&&!document.getElementById('settingsPanel').open&&!document.getElementById('logoutProgress').open&&!(window.visualViewport&&window.visualViewport.scale>1.01);}
monthViewport.addEventListener('touchstart',e=>{
 if(monthSettling)return;
 if(!monthInputAvailable()||e.touches.length!==1){cancelMonthPaging();flushDeferred();return;}
 const t=e.touches[0];monthClickUntil=0;
 // Leave gestures beginning at the screen edges to the host/system.
 if(t.clientX<20||t.clientX>window.innerWidth-20)return;
 monthGesture={id:t.identifier,x:t.clientX,y:t.clientY,axis:null,samples:[{x:t.clientX,t:performance.now()}]};
 monthTrack.style.transition='none';
},{passive:true});
monthViewport.addEventListener('touchmove',e=>{
 const g=monthGesture;if(!g)return;
 if(!monthInputAvailable()||e.touches.length!==1){cancelMonthPaging();flushDeferred();return;}
 const t=e.touches[0];if(t.identifier!==g.id)return;
 const dx=t.clientX-g.x,dy=t.clientY-g.y;
 if(!g.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=8){
  if(Math.abs(dx)>Math.abs(dy)*1.2)g.axis='x';
  else if(Math.abs(dy)>=Math.abs(dx)){cancelMonthPaging();flushDeferred();return;}
 }
 if(g.axis!=='x')return;
 if(e.cancelable)e.preventDefault();
 const now=performance.now();g.samples.push({x:t.clientX,t:now});g.samples=g.samples.filter(v=>now-v.t<=120);
 if(!reducedMotion.matches){const width=monthViewport.clientWidth;queueMonthPosition(Math.max(-width,Math.min(width,dx)));}
},{passive:false});
function endMonthTouch(e,cancelled){
 const g=monthGesture;if(!g)return;
 const t=Array.from(e.changedTouches).find(t=>t.identifier===g.id);if(!t&&!cancelled)return;
 const dx=t?t.clientX-g.x:0,dy=t?t.clientY-g.y:0,now=performance.now(),first=g.samples.find(v=>now-v.t<=120);
 const velocity=first&&t?(t.clientX-first.x)/Math.max(1,now-first.t):0;
 const commit=!cancelled&&monthInputAvailable()&&g.axis==='x'&&Math.abs(dx)>Math.abs(dy)*1.2&&(Math.abs(dx)>=monthViewport.clientWidth*.25||(Math.abs(dx)>=24&&Math.abs(velocity)>=.5&&Math.sign(velocity)===Math.sign(dx)));
 if(g.axis==='x')monthClickUntil=Date.now()+400;
 monthGesture=null;
 if(g.axis==='x')settleMonth(commit?(dx<0?1:-1):0,commit?220:190);
 else{cancelMonthPaging();flushDeferred();}
}
monthViewport.addEventListener('touchend',e=>endMonthTouch(e,false),{passive:true});
monthViewport.addEventListener('touchcancel',e=>endMonthTouch(e,true),{passive:true});
// Do not turn the release of a swipe into selection of a date. Assistive clicks stay available.
monthViewport.addEventListener('click',e=>{if(e.detail>0&&(monthSettling||Date.now()<monthClickUntil)){e.preventDefault();e.stopImmediatePropagation();}},true);
// A horizontal drag must not activate the day button underneath the finger.
// Keyboard/assistive clicks (detail=0) and a new intentional touch remain usable.
weekScroller.addEventListener('click',e=>{if(e.detail>0&&Date.now()<weekClickUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
let lastPagerWidth=pager.clientWidth;
window.addEventListener('resize',()=>{cancelMonthPaging();flushDeferred();cancelWeekGesture();const width=pager.clientWidth;if(width===lastPagerWidth)return;lastPagerWidth=width;cancelPaging();render();flushDeferred();});
updatePlan(${safeJSON(view)});setAccount(${safeJSON(Keychain.contains(USERNAME_KEY)?Keychain.get(USERNAME_KEY):'')});setStatus(${safeJSON(syncing?'Synchronizacja…':'Plan aktualny')});setBusy(${syncing},${syncing});
setLogoutPending(${Keychain.contains(LOGOUT_PENDING_KEY)});
if(!accountPresent&&!logoutPending)openLogin();
startupInitialized=true;
// Use existing layout and status events, without extra native bridge calls or retry timers.
for(const type of ['touchstart','pointerdown','wheel','keydown'])document.addEventListener(type,cancelStartup,{passive:true,capture:true});
window.addEventListener('resize',positionStartup);
window.addEventListener('pageshow',positionStartup);
setInterval(()=>{if(!document.hidden)renderLessons();},60000);
document.addEventListener('visibilitychange',()=>{syncWelcomeMotion();syncLogoutMotion();if(document.hidden){stopLogoutReveal();cancelPaging();flushDeferred();}else renderLessons();});
window.addEventListener('pageshow',()=>{syncWelcomeMotion();renderLessons();});
window.addEventListener('focus',renderLessons);
function syncPageZoom(){
 const zoomed=!!window.visualViewport&&window.visualViewport.scale>1.01;
 document.documentElement.classList.toggle('page-zoomed',zoomed);
 if(zoomed){cancelPaging();cancelWeekGesture();flushDeferred();}
}
if(window.visualViewport)window.visualViewport.addEventListener('resize',syncPageZoom,{passive:true});
syncPageZoom();
</script></body></html>`;
}
function clearCache() {
  let failed=false;
  for(const path of [calendarPath,metadataPath,snapshotPath,snapshotBackupPath,snapshotTempPath])if(fm.fileExists(path))try{fm.remove(path);}catch(e){failed=true;}
  if(failed)throw new Error('Nie usunięto wszystkich lokalnych plików planu');
}
function forgetAccount(){
  temporaryCredentials=null;
  Keychain.set(REAUTH_KEY,'1');
  for(const key of [USERNAME_KEY,PASSWORD_KEY,REMEMBER_KEY,BLOCKED_KEY,APPEARANCE_KEY,'pjatk.textScale']) if(Keychain.contains(key)) Keychain.remove(key);
  clearCache();
}
async function logoutSession(){
  const headers={Referer:PLAN,'Cache-Control':'no-cache',Pragma:'no-cache'};
  // Use the logout endpoint's response and do not follow redirects.
  const result=await sendRequest(LOGOUT,'GET',headers,null,true);
  if(result.status!==200)throw new Error('Wylogowanie HTTP '+result.status);
}
async function logoutAccount(activeUpdate=null,onLocalLogout=null){
  syncCancelled=true;
  // Persist the unfinished operation before forgetting credentials. A retry
  // must remain available after a network failure or restarting the script.
  Keychain.set(LOGOUT_PENDING_KEY,'1');
  forgetAccount();
  if(onLocalLogout)try{await onLocalLogout();}catch(e){console.log('Nie można odświeżyć interfejsu wylogowania');}
  // An old response could otherwise restore the authentication cookie after
  // logout. Wait for it before calling the logout endpoint.
  if(activeUpdate)try{await activeUpdate;}catch(e){}
  await logoutSession();
  Keychain.remove(LOGOUT_PENDING_KEY);
}
async function confirmAction(title,message,label){
  const a=new Alert();a.title=title;a.message=message;a.addDestructiveAction(label);a.addCancelAction('Anuluj');return await a.presentAlert()===0;
}
async function main(){
  const logoutPending=Keychain.contains(LOGOUT_PENDING_KEY);
  const cached=logoutPending?null:loadCache();
  const lastSync=Date.parse(cached?.metadata.lastSync);
  const cacheIsFromToday=Number.isFinite(lastSync)&&
    warsawDateFormatter.format(lastSync)===warsawDateFormatter.format(Date.now());
  const shouldSync=!cacheIsFromToday&&!requiresLogin()&&!logoutPending;
  const web=new WebView();
  // The interface is self-contained; only its local blank document is allowed.
  web.shouldAllowRequest=request=>/^about:blank(?:#|$)/i.test(String(request.url));
  await web.loadHTML(makeHTML(cached||{events:[],metadata:null},shouldSync));
  let closed=false, activeUpdate=null, settingsActive=false, lecturerPriorityDay=null;
  let lecturerPlan=null, lecturerUpdate=null, lecturerPaused=false;
  let showLecturers=loadAppearance().showLecturers, lecturerRevision=0;
  let portalRetry=null, portalRetryUsed=false;
  const presentation=web.present(true).finally(()=>{closed=true;syncCancelled=true;});
  async function ui(code){if(!closed) await web.evaluateJavaScript(code);}
  async function status(message,warning=false){await ui('setStatus('+safeJSON(message)+','+warning+');');}
  async function publishPlan(data,openAfterImport=false){
    const view={events:data.events,metadata:{lastSync:data.metadata.lastSync}};
    // Update the selected date and reveal the plan in the same WebView call.
    const reveal=openAfterImport?"closeLogin(true);document.getElementById('date').focus({preventScroll:true});":'';
    await ui('updatePlan('+safeJSON(view)+');'+reveal);
  }
  async function syncAndDisplay(initialHTML,verifyAllLecturers){
    const data=await synchronize(false,initialHTML,verifyAllLecturers&&showLecturers);
    checkCancellation();
    await publishPlan(data,initialHTML!==null);
    checkCancellation();
    await status('Plan aktualny');
    checkCancellation();
    lecturerPlan=showLecturers&&data.metadata.lecturerVerification.pendingCodes?.length?data:null;
  }
  function queueCachedLecturers(data){
    if(!showLecturers||!data)return;
    const lecturerVerification=planLecturerVerification(data.events,data,false);
    lecturerPlan=lecturerVerification.pendingCodes?.length
      ? {...data,metadata:{...data.metadata,lecturerVerification}} : null;
  }
  function startLecturers(){
    if(closed||settingsActive||activeUpdate||lecturerUpdate||demoSessionActive||!showLecturers||!lecturerPlan||
      requiresLogin()||Keychain.contains(LOGOUT_PENDING_KEY)||Date.now()<portalBackoffState().until)return;
    const data=lecturerPlan;
    lecturerPlan=null;
    lecturerPaused=false;
    const publishLecturers=(_data,updates,pending)=>ui('updateLecturers('+safeJSON(updates)+','+safeJSON(pending)+');');
    const revision=lecturerRevision;
    const stillEnabled=()=>web.evaluateJavaScript('appearance.showLecturers && !demoMode && lecturerRevision === '+revision);
    lecturerUpdate=enrichLecturers(data,publishLecturers,()=>lecturerPriorityDay,()=>lecturerPaused,stillEnabled)
      .catch(async e=>{
        if(syncCancelled||lecturerPaused)return;
        if(e instanceof PortalPaused){
          if(!portalRetryUsed)portalRetry={lecturers:true,run:()=>{lecturerPlan=data;startLecturers();}};
          await status(e.message,true);
        }else console.log('Dydaktycy: '+e.message);
      })
      .finally(()=>{lecturerUpdate=null;});
  }
  async function update(initialHTML,verifyAllLecturers){
    try{
      if(Keychain.contains(LOGOUT_PENDING_KEY)) {await status('Dokończ wylogowanie z serwera w ustawieniach.',true);return;}
      if(requiresLogin()) {await status(loadCache()?'Zaloguj się ponownie, aby odświeżyć plan. Wyświetlam zapisany plan.':'Zaloguj się, aby pobrać plan.',true);await ui('setBusy(false);openLogin();');return;}
      await syncAndDisplay(initialHTML,verifyAllLecturers);
    }catch(e){
      if(!syncCancelled){
        if(e instanceof PortalPaused){
          if(initialHTML===null&&!requiresLogin()&&!portalRetryUsed)portalRetry={run:()=>startUpdate(null,verifyAllLecturers)};
          await status(e.message+'. '+(loadCache()?'Wyświetlam zapisany plan.':'Brak zapisanego planu.'),true);
          if(initialHTML!==null)await ui('loginMessage('+safeJSON(e.message)+',true);');
          return;
        }
        console.log('Błąd synchronizacji: '+e.message);
        const savedPlan=loadCache(), saved=!!savedPlan;
        const warning=saved?'Nie udało się odświeżyć. Wyświetlam zapisany plan.':'Nie udało się odświeżyć. Brak zapisanego planu.';
        const importWarning='Nie zaimportowano kalendarza: '+e.message+'. '+(saved?'Zachowano zapisany plan.':'Brak zapisanego planu.');
        await status(Keychain.contains(BLOCKED_KEY)?'Zaloguj się ponownie, aby odświeżyć plan.'+(saved?' Wyświetlam zapisany plan.':''):e.message.startsWith('Pusty eksport ICS')?e.message:e.code==='ICS_IMPORT'?importWarning:warning,true);
        if(initialHTML!==null){
          const message='Nie udało się pobrać planu. Spróbuj ponownie.'+(saved?' Możesz wrócić do zapisanego planu.':'');
          await ui('loginMessage('+safeJSON(message)+',true);');
        }else if(!verifyAllLecturers&&savedPlan&&!requiresLogin()&&!syncCancelled){
          queueCachedLecturers(savedPlan);
        }
      }
    }finally{if(!settingsActive&&!syncCancelled) await ui('setBusy(false);');}
  }
  function startUpdate(initialHTML=null,verifyAllLecturers=false){
    if(demoSessionActive||activeUpdate||settingsActive||closed)return;
    portalRetry=null;
    syncCancelled=false;
    lecturerPaused=true;lecturerPlan=null;
    const previousLecturers=lecturerUpdate;
    activeUpdate=(async()=>{
      if(previousLecturers)await previousLecturers;
      if(!closed&&!syncCancelled)await update(initialHTML,verifyAllLecturers);
    })().catch(e=>{if(!closed)console.log('Błąd aktualizacji interfejsu');}).finally(()=>{activeUpdate=null;});
  }
  async function action(kind,submitted=null){
    settingsActive=true;
    let initialPlan=null;
    try{
      if(demoSessionActive){
        if(kind==='exitDemo'){await ui('finishDemoView();');demoSessionActive=false;}
        else await status('To przykładowy plan. Wróć do logowania, aby połączyć się z PJATK.');
        return;
      }
      if(kind==='demo'){
        if(activeUpdate||hasCredentials()||Keychain.contains(USERNAME_KEY)||Keychain.contains(LOGOUT_PENDING_KEY))throw new Error('Demo jest dostępne bez zapisanego konta i aktywnej synchronizacji');
        const data=createDemoPlan();
        demoSessionActive=true;
        try{await ui('showDemo('+safeJSON(data)+');');}catch(e){demoSessionActive=false;throw e;}
      }else if(kind==='logout'){
        const retry=Keychain.contains(LOGOUT_PENDING_KEY);
        if(await confirmAction(retry?'Ponowić wylogowanie?':'Wylogować?','Usuniemy zapisane dane logowania, ustawienia i pobrany plan',retry?'Ponów':'Wyloguj')){
          try{
            portalRetry=null;
            await ui('setLogoutTransition(true);');
            lecturerPlan=null;
            await logoutAccount(activeUpdate||lecturerUpdate,async()=>{
              showLecturers=false;
              await ui("resetUserPreferences();resetPlan();setAccount('');setLogoutPending(true);");
              await status('Wylogowywanie z serwera…');
            });
            await ui('setLogoutPending(false);');
            await status('Wylogowano z PJATK. Usunięto dane logowania, zapisany plan i ustawienia.');
            await ui('setBusy(false);openLogin();');
          }catch(e){
            console.log('Wylogowanie: '+e.message);
            const locallyCleared=![USERNAME_KEY,PASSWORD_KEY,REMEMBER_KEY,BLOCKED_KEY,APPEARANCE_KEY,'pjatk.textScale'].some(key=>Keychain.contains(key))&&![calendarPath,metadataPath,snapshotPath,snapshotBackupPath,snapshotTempPath].some(path=>fm.fileExists(path));
            await ui((locallyCleared?'resetUserPreferences();':'')+'resetPlan();setAccount('+safeJSON(hasCredentials()?Keychain.get(USERNAME_KEY):'')+');setLogoutPending('+Keychain.contains(LOGOUT_PENDING_KEY)+');');
            const retryMessage=e instanceof PortalPaused?e.message+' i dokończ wylogowanie w ustawieniach':
              'Nie potwierdzono wylogowania z serwera. Połącz się z internetem i wybierz „Dokończ wylogowanie z serwera” w ustawieniach.';
            await status(locallyCleared?'Usunięto dane lokalne. '+retryMessage:
              'Nie udało się dokończyć wylogowania i usuwania danych lokalnych. Ponów wylogowanie w ustawieniach.',true);
          }finally{if(!closed)syncCancelled=false;await ui('setLogoutTransition(false);');}
        }
      }else if(kind==='login'){
        if(Keychain.contains(LOGOUT_PENDING_KEY)){await status('Najpierw dokończ wylogowanie z serwera w ustawieniach.',true);return;}
        const c=submitted;
        if(!c||typeof c.username!=='string'||typeof c.password!=='string'||!c.username.trim()||!c.password||c.username.length>256||c.password.length>4096){await ui("loginMessage('Uzupełnij login i hasło.',true);");return;}
        c.username=c.username.trim();
        lecturerPaused=true;lecturerPlan=null;
        if(lecturerUpdate)await lecturerUpdate;
        checkCancellation();
        checkPortalPause();
        portalRetry=null;
        Keychain.set(REAUTH_KEY,'1');Keychain.set(BLOCKED_KEY,'1');
        temporaryCredentials=null;
        await status('Logowanie…');
        initialPlan=await login(true,c,true,null,async()=>{await ui('resetPlan();');});
        await ui('setAccount('+safeJSON(c.username)+');'+
          "loginMessage('Pobieranie planu…');document.getElementById('loginSubmit').textContent='Zaloguj i pobierz plan';");
        await status('Synchronizacja…');
      }
    }catch(e){
      console.log('Błąd ustawień: '+e.message);
      const saved=kind==='login'&&!!loadCache();
      if(e instanceof PortalPaused){
        await status(e.message,true);
        if(kind==='login')await ui('loginMessage('+safeJSON(e.message+(saved?'. Możesz wrócić do zapisanego planu.':''))+',true);');
        return;
      }
      await status(saved?'Nie udało się zalogować. Zachowano zapisany plan.':'Operacja nie powiodła się. Sprawdź dane lub połączenie.',true);
      if(kind==='login')await ui('loginMessage('+safeJSON('Nie udało się zalogować. Sprawdź login, hasło lub połączenie i spróbuj ponownie.'+(saved?' Możesz wrócić do zapisanego planu.':''))+',true);');
    }
    finally{
      if(submitted&&typeof submitted==='object')submitted.password='';
      settingsActive=false;
      // Reuse the tracked update so native polling keeps saving preferences
      // during the first download too, while network operations stay serial.
      if(initialPlan!==null)startUpdate(initialPlan,true);
      else await ui(activeUpdate?'setBusy(true,true);':'setBusy(false);');
    }
  }
  const worker=(async()=>{
    let startupPending=true;
    while(!closed){
      await new Promise(resolve=>Timer.schedule(500,false,resolve));
      if(closed)break;
      // Let presentation settle before the first native UI update or sync.
      // Reuse the polling tick, so closing the view also cancels this startup.
      if(startupPending){
        startupPending=false;
        if(shouldSync) startUpdate();
        else {
          const needsLogin=!logoutPending&&Keychain.contains(USERNAME_KEY)&&requiresLogin();
          await status(logoutPending?'Dokończ wylogowanie z serwera w ustawieniach.':cached?(needsLogin?'Zaloguj się ponownie, aby odświeżyć plan. Wyświetlam zapisany plan.':'Wyświetlam zapisany plan.'):'Zaloguj się, aby pobrać plan.',!cached||needsLogin);
          if(!logoutPending&&!cached)await ui('openLogin();');
          if(cacheIsFromToday)queueCachedLecturers(cached);
        }
      }
      try{
        // A pending evaluateJavaScript(..., true) can block subsequent native
        // evaluations, including publishPlan(). Keep each evaluation short.
        const {scale,kind,appearance,lecturerDay,lecturerRevision:revision,login,visible}=JSON.parse(await web.evaluateJavaScript('takeUIChanges()'));
        // Only a civil-date hint crosses the existing short polling bridge; no extra timer.
        const hint=/^\d{4}-\d{2}-\d{2}$/.test(lecturerDay||'')?new Date(lecturerDay+'T12:00:00Z'):null;
        lecturerPriorityDay=!demoSessionActive&&hasCredentials()&&!Keychain.contains(LOGOUT_PENDING_KEY)&&hint&&Number.isFinite(hint.getTime())&&hint.toISOString().slice(0,10)===lecturerDay?lecturerDay:null;
        // Discard late preference events after local logout instead of restoring old settings.
        if(!demoSessionActive&&Keychain.contains(USERNAME_KEY)&&!Keychain.contains(LOGOUT_PENDING_KEY)){
          if(['100','125','150','200'].includes(scale))Keychain.set('pjatk.textScale',scale);
          if(appearance){
            saveAppearance(appearance);
            const enabled=appearance.showLecturers===true;
            if(enabled!==showLecturers||revision!==lecturerRevision){
              lecturerPaused=true;
              showLecturers=enabled;
              lecturerPlan=null;
              if(portalRetry?.lecturers)portalRetry=null;
              if(enabled){
                portalRetryUsed=false;
                const saved=loadCache();
                queueCachedLecturers(saved);
                if(saved){
                  // The last durable checkpoint may not have reached the WebView before cancellation.
                  const updates=saved.events.filter(event=>event.lecturer).map(event=>({
                    id:event.id,lecturer:event.lecturer,start:event.start.toISOString(),end:event.end.toISOString()
                  }));
                  if(updates.length)await ui('updateLecturers('+safeJSON(updates)+');');
                }
              }
            }
          }
        }
        lecturerRevision=revision;
        if(kind==='refresh'&&!activeUpdate) startUpdate(null,true);
        else if(kind==='logout'||(kind&&!activeUpdate)) await action(kind,kind==='login'?login:null);
        else if(!kind){
          if(visible&&portalRetry&&(!portalRetry.lecturers||showLecturers)&&!portalRetryUsed&&!closed&&!activeUpdate&&!lecturerUpdate&&!settingsActive&&
            !demoSessionActive&&!requiresLogin()&&!Keychain.contains(LOGOUT_PENDING_KEY)&&Date.now()>=portalBackoffState().until){
            const retry=portalRetry;
            portalRetry=null;portalRetryUsed=true;
            await status('');
            retry.run();
          }else if(visible&&!portalRetry)startLecturers();
        }
      }catch(e){if(!closed){console.log('Błąd komunikacji z interfejsem');try{await status('Błąd interfejsu. Zamknij i uruchom skrypt ponownie.',true);}catch(uiError){}break;}}
    }
    lecturerPaused=true;
    if(activeUpdate) await activeUpdate;
    if(lecturerUpdate) await lecturerUpdate;
  })();
  await Promise.all([presentation,worker]);
  temporaryCredentials=null;
  demoSessionActive=false;
}
await main();
Script.complete();
