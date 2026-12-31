import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { EditorState, Compartment } from '@codemirror/state';
import { toggleComment } from '@codemirror/commands';
import { linter, lintGutter, setDiagnostics } from '@codemirror/lint';
import { syntaxHighlighting } from '@codemirror/language';
import { pooriaLanguage, pooriaHighlight, completionExtension } from './pooria-language.js';
import { MAX_RUN_MS, MAX_INPUT_WAIT_MS, MAX_TOTAL_RUN_MS, MAX_INPUT_LINE_BYTES, MAX_SOURCE_BYTES, utf8ByteLength } from './execution-limits.js';
import { parseDiagnostics, runtimeDiagnostic, classifyRun } from './diagnostics.js';
import hello from '../vendor/pooria-language/examples/fizzbuzz.pooria?raw';
import showcase from '../vendor/pooria-language/examples/showcase.pooria?raw';
import stats from '../vendor/pooria-language/examples/stats.pooria?raw';
import wordcount from '../vendor/pooria-language/examples/wordcount.pooria?raw';
import './style.css';

const STORAGE_KEY = 'pooria-playground.project.v1';
const SETTINGS_KEY = 'pooria-playground.settings.v1';
const MAX_PROJECT_BYTES = MAX_SOURCE_BYTES;
const $ = selector => document.querySelector(selector);
const textEncoder = new TextEncoder();
const examples = [
  { key: 'fizzbuzz', title: 'FizzBuzz', note: 'Loops · conditions', file: 'fizzbuzz.pooria', code: hello },
  { key: 'showcase', title: 'Language tour', note: 'Records · closures · modules', file: 'showcase.pooria', code: showcase },
  { key: 'stats', title: 'Statistics', note: 'Types · functions · Math', file: 'stats.pooria', code: stats },
  { key: 'wordcount', title: 'Word counter', note: 'Maps · strings · sorting', file: 'wordcount.pooria', code: wordcount }
];
const initialSource = '# Your POORIA program starts here.\nlet greeting be "Hello, POORIA!".\nprint(greeting).\n';
const translations = {
  en: {
    files:'FILES',examples:'EXAMPLES',browserEngine:'POORIA · browser engine',format:'Format',fullscreen:'Focus',ready:'Ready',
    programInput:'Program input',stdinHint:'stdin · one response per line',clear:'Clear',console:'CONSOLE',idle:'IDLE',output:'OUTPUT',
    consoleEmpty:'Your program output will appear here.',runHint:'Press ⌘ ↵ to run your code.',diagnostics:'DIAGNOSTICS',noDiagnostics:'No compiler diagnostics.',
    engineReady:'Local engine ready',officialPlayground:'official playground',runsLocally:'Your code runs locally in an isolated worker',runShortcut:'Run',run:'Run',stop:'Stop',
    import:'Import',export:'Export',share:'Share',running:'RUNNING',success:'SUCCESS',error:'ERROR',checking:'Checking with POORIA compiler…',
    compileDone:'Compiler check complete',localSaved:'Saved locally',saveFailed:'Could not save in this browser',copied:'Share link copied',
    shareTooLarge:'This project is too large to fit in a share link',formatDone:'Source formatted by the POORIA formatter',formatFailed:'Formatting failed — check compiler diagnostics',
    stopped:'Execution stopped',timeout:'Execution stopped after the 6.5 second time limit',newFile:'New source file name',fileAdded:'Source file added',
    imported:'Imported source file(s)',invalidShare:'This share link is invalid or too large',noRuntime:'POORIA engine is not built yet. Run npm run build:engine.',
    outputLimit:'Output limit reached',engineLoaded:'POORIA WASI compiler · 128 MiB memory ceiling',runAgain:'Run complete',
    compileError:'COMPILE ERROR',runtimeError:'RUNTIME ERROR',exitedState:'EXITED',timeoutState:'TIMEOUT',stoppedState:'STOPPED',limitedState:'LIMITED',engineErrorState:'ENGINE ERROR',
    totalTimeout:'Execution stopped after the 2 minute overall time limit',fsLimit:'Guest filesystem limit reached — execution stopped',inputTooLarge:'That input line is too large (64 KiB limit)',engineFailed:'POORIA engine failed',
    fullScreenOn:'Exit focus mode',sendInput:'Send input ↵',waitingInput:'Program is waiting — enter a line and send it',inputTimeout:'Stopped after waiting 2 minutes for input',
  },
  fa: {
    files:'فایل‌ها',examples:'نمونه‌ها',browserEngine:'موتور POORIA · مرورگر',format:'قالب‌بندی',fullscreen:'تمرکز',ready:'آماده',
    programInput:'ورودی برنامه',stdinHint:'ورودی استاندارد · هر پاسخ در یک خط',clear:'پاک کردن',console:'کنسول',idle:'آماده',output:'خروجی',
    consoleEmpty:'خروجی برنامه اینجا نمایش داده می‌شود.',runHint:'برای اجرا ⌘ و ↵ را بزنید.',diagnostics:'خطاهای کامپایل',noDiagnostics:'خطای کامپایل وجود ندارد.',
    engineReady:'موتور محلی آماده است',officialPlayground:'محیط رسمی برنامه‌نویسی',runsLocally:'کد شما در یک Worker ایزوله و محلی اجرا می‌شود',runShortcut:'اجرا',run:'اجرا',stop:'توقف',
    import:'ورود',export:'خروجی',share:'اشتراک',running:'در حال اجرا',success:'موفق',error:'خطا',checking:'بررسی با کامپایلر POORIA…',
    compileDone:'بررسی کامپایلر کامل شد',localSaved:'ذخیره محلی',saveFailed:'ذخیره در این مرورگر ممکن نیست',copied:'پیوند اشتراک کپی شد',
    shareTooLarge:'پروژه برای پیوند اشتراک بیش از حد بزرگ است',formatDone:'کد با قالب‌بند رسمی POORIA قالب‌بندی شد',formatFailed:'قالب‌بندی ناموفق بود — خطاهای کامپایل را بررسی کنید',
    stopped:'اجرا متوقف شد',timeout:'اجرا پس از محدودیت ۶٫۵ ثانیه متوقف شد',newFile:'نام فایل منبع جدید',fileAdded:'فایل منبع افزوده شد',
    imported:'فایل‌های منبع وارد شدند',invalidShare:'پیوند اشتراک نامعتبر یا بیش از حد بزرگ است',noRuntime:'موتور POORIA ساخته نشده است. دستور npm run build:engine را اجرا کنید.',
    outputLimit:'محدودیت خروجی تکمیل شد',engineLoaded:'کامپایلر POORIA WASI · سقف حافظه ۱۲۸ مگابایت',runAgain:'اجرا کامل شد',
    compileError:'خطای کامپایل',runtimeError:'خطای اجرا',exitedState:'خاتمه‌یافته',timeoutState:'مهلت تمام شد',stoppedState:'متوقف‌شده',limitedState:'در محدودیت',engineErrorState:'خطای موتور',
    totalTimeout:'اجرا پس از محدودیت کلی ۲ دقیقه متوقف شد',fsLimit:'به محدودیت سیستم فایل مهمان رسیدید — اجرا متوقف شد',inputTooLarge:'این خط ورودی بیش از حد بزرگ است (محدودیت ۶۴ کیلوبایت)',engineFailed:'موتور POORIA ناموفق بود',
    fullScreenOn:'خروج از حالت تمرکز',sendInput:'ارسال ورودی ↵',waitingInput:'برنامه منتظر ورودی است — یک خط بنویسید و ارسال کنید',inputTimeout:'پس از دو دقیقه انتظار برای ورودی متوقف شد',
  }
};

const settings = loadJson(SETTINGS_KEY, { theme: 'dark', language: 'en' });
let project = loadProject();
let activeDiagnostics = [];
let currentWorker = null;
let currentTimeout = null;
let currentTotalTimeout = null;
let lintWorker = null;
let lintTimeout = null;
let lintTimer = null;
let toastTimer = null;
let requestCounter = 0;
let ignoreEditorUpdates = false;
let runStarted = 0;
let inputWaiting = false;
let view;
let focusMode = false;
const themeCompartment = new Compartment();

function t(key) { return translations[settings.language]?.[key] ?? translations.en[key] ?? key; }
function loadJson(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function cleanProject(value) {
  const sourceFiles = Array.isArray(value?.files) ? value.files : [];
  const seen = new Set();
  const seenIds = new Set();
  const files = sourceFiles.filter(file => typeof file?.name === 'string' && typeof file?.content === 'string').slice(0, 32).map(file => {
    const candidate=typeof file.id==='string'&&/^[\w-]{1,100}$/.test(file.id)?file.id:'';
    const id=candidate&&!seenIds.has(candidate)?candidate:crypto.randomUUID();
    seenIds.add(id);
    return { id, name:sanitizeName(file.name), content:file.content.slice(0,MAX_PROJECT_BYTES) };
  }).filter(file => {
    if (seen.has(file.name)) return false;
    seen.add(file.name); return true;
  });
  if (!files.length) files.push({ id: crypto.randomUUID(), name: 'main.pooria', content: initialSource });
  const mainFile = files.some(file => file.name === value?.mainFile) ? value.mainFile : files[0].name;
  return { files, mainFile, activeId: files.some(file => file.id === value?.activeId) ? value.activeId : files[0].id };
}
function loadProject() {
  const fromLink = readShareHash();
  if (fromLink) return cleanProject(fromLink);
  return cleanProject(loadJson(STORAGE_KEY, null));
}
function sanitizeName(name) {
  const normalized = String(name).replaceAll('\\', '/').split('/').filter(Boolean).filter(part => part !== '.' && part !== '..').join('/');
  const safe = normalized.replace(/[^\p{L}\p{N}_.\-/ ]/gu, '_').slice(0, 100);
  return (safe || 'main.pooria').endsWith('.pooria') ? (safe || 'main.pooria') : `${safe || 'main'}.pooria`;
}
function activeFile() { return project.files.find(file => file.id === project.activeId) ?? project.files[0]; }
function saveProject() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    $('#saved-indicator').textContent = t('localSaved');
  } catch {
    $('#saved-indicator').textContent = t('saveFailed');
  }
}
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} }

function makeEditorTheme() {
  const dark = settings.theme === 'dark';
  return EditorView.theme({
    '&': { height:'100%', backgroundColor:'var(--editor-bg)', color:'var(--text)' },
    '.cm-scroller': { fontFamily:'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
    '.cm-gutters': { backgroundColor:'var(--editor-bg)', color:'var(--muted)' },
    '.cm-activeLine': { backgroundColor: dark ? '#ffffff06' : '#00000006' },
    '.cm-activeLineGutter': { backgroundColor:'var(--editor-bg)', color:'var(--accent)' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor:'var(--accent)' },
    '.cm-selectionBackground, ::selection': { backgroundColor: dark ? '#f1cf2833' : '#e3bf3855' },
    '.cm-tooltip': { backgroundColor:'var(--panel)', color:'var(--text)', border:'1px solid var(--border)' }
  }, { dark });
}

const shortcuts = [
  { key:'Mod-Enter', run: () => { runProgram(); return true; } },
  { key:'Mod-s', run: () => { saveProject(); showToast(t('localSaved')); return true; } },
  { key:'Shift-Alt-f', run: () => { formatSource(); return true; } },
  { key:'F11', run: () => { toggleFullscreen(); return true; } },
  { key:'Mod-/', run: toggleComment }
];
view = new EditorView({
  parent: $('#editor'),
  state: EditorState.create({
    doc: activeFile().content,
    extensions: [
      basicSetup,
      pooriaLanguage,
      syntaxHighlighting(pooriaHighlight),
      completionExtension,
      lintGutter(),
      linter(() => activeDiagnostics, { delay: 500 }),
      keymap.of(shortcuts),
      themeCompartment.of(makeEditorTheme()),
      EditorView.lineWrapping,
      EditorView.updateListener.of(update => {
        if (ignoreEditorUpdates) return;
        if (update.docChanged) {
          activeFile().content = update.state.doc.toString();
          $('#saved-indicator').textContent = '●';
          saveProject();
          scheduleLint();
        }
        if (update.selectionSet || update.docChanged) updateCursorPosition();
      })
    ]
  })
});

renderFiles();
renderExamples();
applySettings();
updateProjectTitle();
updateCursorPosition();

$('#run-button').addEventListener('click', runProgram);
$('#stop-button').addEventListener('click', () => stopProgram(false));
$('#format-button').addEventListener('click', formatSource);
$('#fullscreen-button').addEventListener('click', toggleFullscreen);
$('#theme-button').addEventListener('click', () => { settings.theme = settings.theme === 'dark' ? 'light' : 'dark'; saveSettings(); applySettings(); });
$('#language-button').addEventListener('click', () => { settings.language = settings.language === 'en' ? 'fa' : 'en'; saveSettings(); applySettings(); });
$('#clear-console').addEventListener('click', clearConsole);
$('#clear-input').addEventListener('click', () => { $('#stdin').value = ''; $('#stdin').focus(); });
$('#new-file').addEventListener('click', addNewFile);
$('#mobile-new-file').addEventListener('click', () => addNewFile());
$('#mobile-example-select').addEventListener('change', event => { const example=examples.find(item=>item.key===event.target.value); if(example) loadExample(example); event.target.value=''; });
$('#send-input').addEventListener('click', sendProgramInput);
$('#import-button').addEventListener('click', () => $('#import-files').click());
$('#import-files').addEventListener('change', importFiles);
$('#export-button').addEventListener('click', exportActiveFile);
$('#share-button').addEventListener('click', shareProject);
$('#stdin').addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); inputWaiting ? sendProgramInput() : runProgram(); } });
window.addEventListener('keydown', event => { if (event.key === 'Escape' && focusMode) toggleFullscreen(); });
window.addEventListener('beforeunload', saveProject);

function renderFiles() {
  const list = $('#file-list');
  const tabs = $('#file-tabs');
  list.replaceChildren(); tabs.replaceChildren();
  for (const file of project.files) {
    const active = file.id === project.activeId;
    const entry = document.createElement('button');
    entry.className = `file-entry${active ? ' active' : ''}`;
    entry.innerHTML = `<span class="file-glyph">◈</span><span class="file-name"></span><span class="dirty-dot" aria-hidden="true"></span>`;
    entry.querySelector('.file-name').textContent = file.name;
    entry.querySelector('.dirty-dot').hidden = true;
    entry.title = file.name;
    entry.addEventListener('click', () => activateFile(file.id));
    list.append(entry);

    const tab = document.createElement('div');
    tab.className = `file-tab${active ? ' active' : ''}`;
    tab.innerHTML = `<span class="file-glyph">◈</span><span class="file-name"></span><button class="tab-close" title="Close file" aria-label="Close ${escapeForAttribute(file.name)}">×</button>`;
    tab.querySelector('.file-name').textContent = file.name.split('/').at(-1);
    tab.querySelector('.file-name').addEventListener('click', () => activateFile(file.id));
    tab.querySelector('.tab-close').addEventListener('click', event => { event.stopPropagation(); closeFile(file.id); });
    tab.addEventListener('click', () => activateFile(file.id));
    tabs.append(tab);
  }
  $('#active-file-label').textContent = activeFile().name;
}
function renderExamples() {
  const list = $('#example-list'); list.replaceChildren();
  for (const example of examples) {
    const item = document.createElement('button');
    item.className = 'example-entry';
    item.innerHTML = `<span class="example-glyph">⌘</span><span class="example-copy"><strong></strong><small></small></span>`;
    item.querySelector('strong').textContent = example.title;
    item.querySelector('small').textContent = example.note;
    item.title = `Load ${example.title}`;
    item.addEventListener('click', () => loadExample(example));
    list.append(item);
  }
  const select=$('#mobile-example-select');
  if(select){
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=t('examples');select.replaceChildren(placeholder);
    for(const example of examples){const option=document.createElement('option');option.value=example.key;option.textContent=example.title;select.append(option);}
  }
}
function activateFile(id) {
  if (id === project.activeId) return;
  const next = project.files.find(file => file.id === id); if (!next) return;
  project.activeId = id;
  project.mainFile = next.name;
  ignoreEditorUpdates = true;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next.content }, selection: { anchor: 0 } });
  ignoreEditorUpdates = false;
  activeDiagnostics = [];
  setDiagnostics(view, []);
  renderFiles(); updateCursorPosition(); updateProjectTitle(); saveProject();
}
function closeFile(id) {
  if (project.files.length === 1) { showToast('Keep at least one source file in the project.'); return; }
  const index = project.files.findIndex(file => file.id === id);
  const [removed] = project.files.splice(index, 1);
  if (project.mainFile === removed.name) project.mainFile = project.files[0].name;
  if (project.activeId === id) project.activeId = project.files[Math.max(0,index-1)].id;
  const next = activeFile();
  ignoreEditorUpdates = true;
  view.dispatch({ changes:{ from:0, to:view.state.doc.length, insert:next.content }, selection:{anchor:0} });
  ignoreEditorUpdates = false;
  activeDiagnostics = []; setDiagnostics(view, []); renderFiles(); updateProjectTitle(); saveProject();
}
function addNewFile(initialName) {
  const requested = initialName ?? window.prompt(t('newFile'), 'module.pooria');
  if (!requested) return;
  let name = sanitizeName(requested); const base = name.replace(/\.pooria$/i,''); let suffix = 2;
  while (project.files.some(file => file.name === name)) name = `${base}-${suffix++}.pooria`;
  if (project.files.length >= 32) { showToast('This project has reached the 32-file limit.'); return; }
  const file = { id:crypto.randomUUID(), name, content:'# New POORIA source file\n' };
  project.files.push(file); project.activeId = file.id; project.mainFile = file.name; renderFiles();
  ignoreEditorUpdates = true; view.dispatch({ changes:{from:0,to:view.state.doc.length,insert:file.content}, selection:{anchor:0} }); ignoreEditorUpdates=false;
  saveProject(); updateProjectTitle(); updateCursorPosition(); showToast(t('fileAdded')); view.focus();
}
function loadExample(example) {
  let name = example.file; const base = name.replace(/\.pooria$/,''); let suffix=2;
  while(project.files.some(file=>file.name===name)) name=`${base}-${suffix++}.pooria`;
  const file={id:crypto.randomUUID(),name,content:example.code};
  if(project.files.length>=32) project.files.pop();
  project.files.push(file); project.mainFile=name; project.activeId=file.id; renderFiles();
  ignoreEditorUpdates=true; view.dispatch({changes:{from:0,to:view.state.doc.length,insert:file.content},selection:{anchor:0}}); ignoreEditorUpdates=false;
  clearConsole(); saveProject(); updateProjectTitle(); updateCursorPosition(); scheduleLint(); view.focus();
}
function updateProjectTitle() {
  const mainName=project.mainFile.replace(/\.pooria$/,'');
  $('#project-name').textContent=mainName==='main'?'untitled-project':mainName;
}
function projectSources() { return project.files.map(file=>({name:file.name,content:file.content})); }
function engineUrl() { return new URL(`${import.meta.env.BASE_URL}por.wasm`, document.baseURI).href; }
function newWorker() { return new Worker(new URL('./worker.js', import.meta.url), {type:'module', name:'POORIA isolated program'}); }

function runProgram() {
  if(currentWorker) return;
  clearTimeout(lintTimer); if(lintWorker) { clearTimeout(lintTimeout); lintWorker.terminate(); lintWorker=null; }
  project.mainFile=activeFile().name; updateProjectTitle(); saveProject();
  const programInput=$('#stdin').value; $('#stdin').value=''; inputWaiting=false; $('#send-input').hidden=true;
  const worker=newWorker(); currentWorker=worker; const id=++requestCounter; runStarted=performance.now(); let runStderr=''; let runStdout='';
  clearConsole(); setRunState('running'); $('#run-button').hidden=true; $('#stop-button').hidden=false;
  $('#run-metrics').textContent='RUNNING · 128 MiB max';
  worker.onmessage=({data})=>{
    if(data.id!==id)return;
    if(data.kind==='output') { appendConsole(data.stream,data.text); if(data.stream==='stderr'&&runStderr.length<1024*1024) runStderr+=data.text||''; else if(data.stream==='stdout'&&runStdout.length<1024) runStdout+=data.text||''; }
    else if(data.kind==='need-input') { inputWaiting=true; $('#send-input').hidden=false; $('#stdin').placeholder=t('waitingInput'); $('#stdin').focus(); clearTimeout(currentTimeout); currentTimeout=setTimeout(()=>{if(currentWorker===worker){appendConsole('stderr',`\n${t('inputTimeout')}\n`);finishRun(worker,{status:'timeout',exitCode:null});}},MAX_INPUT_WAIT_MS); }
    else if(data.kind==='fatal') { appendConsole('stderr',`${data.message}\n`); finishRun(worker,{status:data.code==='busy'?'busy':'error',exitCode:null}); }
    else if(data.kind==='done') {
      const elapsed=Math.max(0,data.elapsedMs);
      $('#run-metrics').textContent=`${elapsed} ms · ${(data.memoryBytes/1048576).toFixed(2)} MiB WASM`;
      if(data.status&&data.status!=='ok') {
        if(data.message) appendConsole('stderr',`${data.message}\n`);
        const status=data.status==='output-limit'||data.status==='fs-limit'||data.status==='input-limit'?'limited':'error';
        finishRun(worker,{status,exitCode:null});
        return;
      }
      const classification=classifyRun({exitCode:data.exitCode,stderrText:runStderr,stdoutText:runStdout});
      if(classification==='compile-error') {
        activeDiagnostics=parseDiagnostics(runStderr); renderDiagnostics(activeDiagnostics); setDiagnostics(view,mapDiagnostics(activeDiagnostics,activeFile().name));
      } else if(classification==='runtime-error') {
        const located=runtimeDiagnostic(runStderr);
        if(located) { activeDiagnostics=[located]; renderDiagnostics(activeDiagnostics); setDiagnostics(view,mapDiagnostics(activeDiagnostics,activeFile().name)); }
      }
      const stateByClass={'success':'success','compile-error':'compile-error','runtime-error':'runtime-error','exited':'exited','error':'error'};
      finishRun(worker,{status:stateByClass[classification]||'error',exitCode:data.exitCode});
    }
  };
  worker.onerror=event=>{appendConsole('stderr',`${event.message||'Worker failed'}\n`);finishRun(worker,{status:'error',exitCode:null});};
  currentTimeout=setTimeout(()=>{
    if(currentWorker===worker){appendConsole('stderr',`\n${t('timeout')}\n`);finishRun(worker,{status:'timeout',exitCode:null});}
  },MAX_RUN_MS);
  currentTotalTimeout=setTimeout(()=>{
    if(currentWorker===worker){appendConsole('stderr',`\n${t('totalTimeout')}\n`);finishRun(worker,{status:'timeout',exitCode:null});}
  },MAX_TOTAL_RUN_MS);
  worker.postMessage({id,mode:'run',engineUrl:engineUrl(),files:projectSources(),mainFile:project.mainFile,stdin:programInput});
}
function finishRun(worker,{status='error',exitCode=null}={}) {
  if(currentWorker!==worker)return;
  clearTimeout(currentTimeout);currentTimeout=null;clearTimeout(currentTotalTimeout);currentTotalTimeout=null;currentWorker=null;worker.terminate();
  $('#run-button').hidden=false;$('#stop-button').hidden=true;$('#send-input').hidden=true;inputWaiting=false;$('#stdin').placeholder=settings.language==='fa'?'پاسخ‌های input() را اینجا و هر پاسخ را در یک خط بنویسید…':'Type input() responses here, one per line...';setRunState(status);
  if(status==='success') appendConsole('system',`\n${t('runAgain')} · exit ${exitCode}\n`);
  else if(status==='exited'&&exitCode!==null) appendConsole('system',`\nProgram exited with code ${exitCode}\n`);
  else if(exitCode!==null) appendConsole('system',`\nExit code ${exitCode}\n`);
  $('#run-metrics').textContent=$('#run-metrics').textContent.replace('RUNNING · 128 MiB max',`${Math.round(performance.now()-runStarted)} ms · worker isolated`);
}
function stopProgram(timeout=true) {
  if(!currentWorker)return;
  appendConsole('system',`\n${timeout?t('timeout'):t('stopped')}\n`);
  finishRun(currentWorker,{status:timeout?'timeout':'stopped',exitCode:null});
}
function setRunState(state) {
  const label={idle:t('idle'),running:t('running'),success:t('success'),error:t('error'),'compile-error':t('compileError'),'runtime-error':t('runtimeError'),exited:t('exitedState'),timeout:t('timeoutState'),stopped:t('stoppedState'),limited:t('limitedState'),busy:t('busy')}[state]||t('error');
  const node=$('#run-state'); node.textContent=label; node.className=`run-state ${state}`;
}
function clearConsole() {
  const output=$('#console-output');output.replaceChildren();output.scrollTop=0;
  $('#run-metrics').textContent='—';setRunState('idle');
}
function sendProgramInput() {
  if(!currentWorker||!inputWaiting)return;
  const text=$('#stdin').value;
  if(utf8ByteLength(text)>MAX_INPUT_LINE_BYTES){showToast(t('inputTooLarge'));return;}
  currentWorker.postMessage({type:'input',id:requestCounter,text});
  $('#stdin').value='';$('#send-input').hidden=true;inputWaiting=false;$('#stdin').placeholder='';
  clearTimeout(currentTimeout);const worker=currentWorker;currentTimeout=setTimeout(()=>{if(currentWorker===worker){appendConsole('stderr',`\n${t('timeout')}\n`);finishRun(worker,{status:'timeout',exitCode:null});}},MAX_RUN_MS);
}
function appendConsole(stream,text) {
  if(!text)return;
  const output=$('#console-output');
  if(output.querySelector('.empty-console'))output.replaceChildren();
  if(output.childElementCount>4000)return;
  const element=document.createElement('span');
  element.className=`out-line ${stream==='stderr'?'stderr':stream==='system'?'system':'stdout'}`;
  element.textContent=text;
  output.append(element);output.scrollTop=output.scrollHeight;
}

function scheduleLint() {
  clearTimeout(lintTimer); if(lintWorker) { clearTimeout(lintTimeout); lintWorker.terminate(); lintWorker=null; }
  const snapshot=projectSources(); const fileName=project.mainFile;
  lintTimer=setTimeout(()=>runLint(snapshot,fileName),800);
}
function runLint(files,mainFile) {
  activeDiagnostics=[];
  const worker=newWorker();lintWorker=worker;const id=++requestCounter;let checkStderr='';
  $('#diagnostic-status').innerHTML=`<span class="status-check">◌</span><span>${escapeHtml(t('checking'))}</span>`;
  worker.onmessage=({data})=>{
    if(data.id!==id)return;
    if(data.kind==='output'&&data.stream==='stderr'){
      // Accumulate complete stderr and parse once at completion:
      // worker output chunks may split a diagnostic line in half.
      checkStderr+=data.text||'';
    }
    if(data.kind==='fatal') {
      activeDiagnostics=[]; if(data.message) $('#diagnostic-status').textContent=data.message;
      finishLint(worker); return;
    }
    if(data.kind==='done') {
      activeDiagnostics=parseDiagnostics(checkStderr);
      const mapped=mapDiagnostics(activeDiagnostics,activeFile().name);
      setDiagnostics(view,mapped);renderDiagnostics(activeDiagnostics);
      const hasErrors=activeDiagnostics.some(diag=>diag.severity==='error');
      $('#diagnostic-status').innerHTML=hasErrors?`<span class="status-error">●</span><span>${activeDiagnostics.length} diagnostic(s)</span>`:`<span class="status-check">✓</span><span>${t('ready')}</span>`;
      finishLint(worker);
    }
  };
  worker.onerror=()=>finishLint(worker);
  worker.postMessage({id,mode:'check',engineUrl:engineUrl(),files,mainFile,stdin:''});
  lintTimeout=setTimeout(()=>{if(lintWorker===worker)finishLint(worker);},MAX_RUN_MS);
}
function finishLint(worker) { if(lintWorker===worker){clearTimeout(lintTimeout);lintTimeout=null;lintWorker=null;worker.terminate();} }
function mapDiagnostics(diagnostics,fileName) {
  const inFile=diagnostics.filter(diagnostic=>diagnostic.file===fileName||diagnostic.file.endsWith(`/${fileName}`));
  return inFile.map(diagnostic=>{
    const line=Math.max(1,Math.min(view.state.doc.lines,diagnostic.line));
    const lineInfo=view.state.doc.line(line);
    const from=Math.min(lineInfo.to,lineInfo.from+Math.max(0,diagnostic.column-1));
    return {from,to:Math.min(lineInfo.to,from+1),severity:diagnostic.severity==='warning'?'warning':'error',message:diagnostic.message,source:'POORIA compiler'};
  });
}
function renderDiagnostics(diagnostics) {
  const count=$('#diag-count');count.textContent=String(diagnostics.length);
  const list=$('#diagnostics-list');list.replaceChildren();
  if(!diagnostics.length){const empty=document.createElement('div');empty.className='no-diagnostics';empty.textContent=t('noDiagnostics');list.append(empty);return;}
  for(const diagnostic of diagnostics.slice(0,50)) {
    const row=document.createElement('div');row.className='diagnostic-row';
    row.innerHTML='<span class="diag-mark">!</span><span class="diag-message"></span>';
    row.querySelector('.diag-message').textContent=diagnostic.message;
    const location=document.createElement('span');location.className='diagnostic-location';location.textContent=`${diagnostic.file}:${diagnostic.line}:${diagnostic.column}`;
    row.querySelector('.diag-message').append(location);
    row.addEventListener('click',()=>{
      const file=project.files.find(entry=>entry.name===diagnostic.file||diagnostic.file.endsWith(`/${entry.name}`));
      if(file&&file.id!==project.activeId)activateFile(file.id);
      const line=view.state.doc.line(Math.min(diagnostic.line,view.state.doc.lines));view.dispatch({selection:{anchor:line.from+Math.max(0,diagnostic.column-1)},scrollIntoView:true});view.focus();
    });list.append(row);
  }
}
function scheduleInitialLint() { scheduleLint(); }
function formatSource() {
  if(currentWorker){showToast('Stop the running program before formatting.');return;}
  const worker=newWorker();currentWorker=worker;const id=++requestCounter;let formatted='';let errors='';
  setRunState('running');$('#run-metrics').textContent='FORMATTING';
  worker.onmessage=({data})=>{
    if(data.id!==id)return;
    if(data.kind==='output'){if(data.stream==='stderr')errors+=data.text;else formatted+=data.text;}
    if(data.kind==='fatal'){appendConsole('stderr',`${data.message}\n`);finishRun(worker,{status:'error',exitCode:null});}
    if(data.kind==='done'){
      clearTimeout(currentTimeout);currentTimeout=null;clearTimeout(currentTotalTimeout);currentTotalTimeout=null;currentWorker=null;worker.terminate();$('#run-button').hidden=false;$('#stop-button').hidden=true;
      if(data.status&&data.status!=='ok'){if(data.message)appendConsole('stderr',`${data.message}\n`);setRunState('limited');showToast(t('formatFailed'));}
      else if(data.exitCode===0){
        activeFile().content=formatted;ignoreEditorUpdates=true;view.dispatch({changes:{from:0,to:view.state.doc.length,insert:formatted},selection:{anchor:0}});ignoreEditorUpdates=false;saveProject();showToast(t('formatDone'));setRunState('success');scheduleLint();
      }else{appendConsole('stderr',errors);activeDiagnostics=parseDiagnostics(errors);renderDiagnostics(activeDiagnostics);setDiagnostics(view,mapDiagnostics(activeDiagnostics,activeFile().name));setRunState('compile-error');showToast(t('formatFailed'));}
      $('#run-metrics').textContent=`${data.elapsedMs} ms · POORIA formatter`;
    }
  };
  worker.onerror=event=>{appendConsole('stderr',`${event.message}\n`);clearTimeout(currentTimeout);clearTimeout(currentTotalTimeout);currentWorker=null;worker.terminate();setRunState('error');};
  currentTimeout=setTimeout(()=>{if(currentWorker===worker)stopProgram(true);},MAX_RUN_MS);
  worker.postMessage({id,mode:'format',engineUrl:engineUrl(),files:projectSources(),mainFile:activeFile().name,stdin:''});
}
function updateCursorPosition() {
  if(!view)return;
  const position=view.state.doc.lineAt(view.state.selection.main.head);
  $('#cursor-position').textContent=`Ln ${position.number}, Col ${view.state.selection.main.head-position.from+1}`;
}
function toggleFullscreen() {
  focusMode=!focusMode;$('#editor-wrap').classList.toggle('editor-fullscreen',focusMode);
  $('#fullscreen-button').title=focusMode?t('fullScreenOn'):'Toggle fullscreen editor';
  setTimeout(()=>view.requestMeasure(),0);view.focus();
}
function applySettings() {
  document.documentElement.dataset.theme=settings.theme;
  document.documentElement.lang=settings.language==='fa'?'fa':'en';
  document.documentElement.dir=settings.language==='fa'?'rtl':'ltr';
  document.body.classList.toggle('rtl',settings.language==='fa');
  document.documentElement.classList.toggle('theme-light',settings.theme==='light');
  $('#theme-icon').textContent=settings.theme==='dark'?'☼':'◐';
  $('#language-button').textContent=settings.language==='en'?'فارسی':'English';
  document.querySelectorAll('[data-i18n]').forEach(element=>{const key=element.dataset.i18n;if(translations[settings.language]?.[key])element.textContent=t(key);});
  $('#stdin').placeholder=settings.language==='fa'?'پاسخ‌های input() را اینجا و هر پاسخ را در یک خط بنویسید…':'Type input() responses here, one per line...';
  if(view) view.dispatch({effects:themeCompartment.reconfigure(makeEditorTheme())});
  renderExamples();
  setRunState(currentWorker ? 'running' : 'idle');
}
function showToast(message) {
  const toast=$('#toast');toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2500);
}
// Engine availability is reported by the worker's structured
// 'engine-load' fatal (see src/worker.js); there is no build-time
// flag to probe from the UI.
function escapeHtml(value) { return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])); }
function escapeForAttribute(value) { return escapeHtml(value); }

function exportActiveFile() {
  const file=activeFile();download(new Blob([file.content],{type:'text/plain;charset=utf-8'}),file.name.split('/').at(-1));showToast(`Exported ${file.name}`);
}
function download(blob,name) {
  const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function importFiles(event) {
  const fileList=[...event.target.files];event.target.value='';if(!fileList.length)return;
  let total=project.files.reduce((sum,file)=>sum+textEncoder.encode(file.content).length,0);
  const imported=[];
  for(const item of fileList){
    if(project.files.length>=32)break;
    const content=await item.text();const name=sanitizeName(item.name);
    total+=textEncoder.encode(content).length;if(total>MAX_PROJECT_BYTES){showToast('Project import is limited to 1 MiB.');break;}
    let unique=name;const base=name.replace(/\.pooria$/,'');let suffix=2;while(project.files.some(file=>file.name===unique))unique=`${base}-${suffix++}.pooria`;
    const entry={id:crypto.randomUUID(),name:unique,content};project.files.push(entry);imported.push(entry);
  }
  if(!imported.length){showToast('No files imported.');return;}
  const main=imported.find(file=>file.name.split('/').at(-1)==='main.pooria');
  const selected=main||imported[0];project.activeId=selected.id;
  if(main||imported.length===1)project.mainFile=selected.name;
  const file=activeFile();ignoreEditorUpdates=true;view.dispatch({changes:{from:0,to:view.state.doc.length,insert:file.content},selection:{anchor:0}});ignoreEditorUpdates=false;
  renderFiles();updateProjectTitle();saveProject();scheduleLint();showToast(t('imported'));
}
async function shareProject() {
  const payload=JSON.stringify(project);
  try {
    const bytes=textEncoder.encode(payload);
    const compressed=typeof CompressionStream==='function'?new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()):bytes;
    const binary=Array.from(compressed,byte=>String.fromCharCode(byte)).join('');
    const encoded=btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    const url=`${location.origin}${location.pathname}#p=${encoded}`;
    if(url.length>18000){showToast(t('shareTooLarge'));return;}
    await navigator.clipboard.writeText(url);history.replaceState(null,'',`#p=${encoded}`);showToast(t('copied'));
  }catch{showToast('Clipboard or compression is not available in this browser.');}
}
function readShareHash() {
  const value=new URLSearchParams(location.hash.slice(1)).get('p');if(!value)return null;
  try {
    const base64=value.replaceAll('-','+').replaceAll('_','/');const binary=atob(base64+'='.repeat((4-base64.length%4)%4));const bytes=Uint8Array.from(binary,char=>char.charCodeAt(0));
    // DecompressionStream is async, so share-link hydration is completed immediately below in a promise-safe decode.
    if(bytes[0]===0x1f&&bytes[1]===0x8b) { window.__pooriaSharedBytes=bytes;return null; }
    return JSON.parse(new TextDecoder().decode(bytes));
  }catch{return null;}
}
if(window.__pooriaSharedBytes) {
  new Response(new Blob([window.__pooriaSharedBytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
    .then(shared=>{project=cleanProject(shared);renderFiles();updateProjectTitle();const file=activeFile();ignoreEditorUpdates=true;view.dispatch({changes:{from:0,to:view.state.doc.length,insert:file.content}});ignoreEditorUpdates=false;saveProject();scheduleLint();})
    .catch(()=>showToast(t('invalidShare')));
}

async function registerServiceWorker() {
  if('serviceWorker' in navigator && (location.protocol==='https:'||location.hostname==='localhost')) {
    try { await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`,{scope:import.meta.env.BASE_URL}); } catch {}
  }
}
registerServiceWorker();
setTimeout(scheduleInitialLint,400);
