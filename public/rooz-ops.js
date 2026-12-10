import {api,t,el,button,badge,name,icon,$,normalizeDigits,announce} from './rooz-ops-common.js';
import {dashboardView} from './rooz-ops-dashboard.js';
import {usersView,feedbackView,healthView,flagsView,auditView,administratorsView} from './rooz-ops-views.js';

const theme=$('theme');
const themeKey='rooz-ops-theme';
function readTheme(){
 try{return localStorage.getItem(themeKey);}catch{return null;}
}
function displayTheme(mode){
 document.documentElement.dataset.theme=mode;
 theme.textContent=mode==='light'?t('حالت تیره','Dark mode'):t('حالت روشن','Light mode');
}
displayTheme(readTheme()??(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'));
theme.addEventListener('click',()=>{
 const next=document.documentElement.dataset.theme==='light'?'dark':'light';
 try{localStorage.setItem(themeKey,next);}catch{}
 displayTheme(next);
});
$('language').addEventListener('click',event=>{event.currentTarget.hash=location.hash;});

const signIn=$('sign-in');
if(signIn){
 signIn.addEventListener('submit',async event=>{
  event.preventDefault();
  const submit=signIn.querySelector('button[type=submit]');
  const alert=$('login-error');
  const entry=new FormData(signIn);
  submit.disabled=true;
  alert.hidden=true;
  try{
   await api('sign-in',{handle:entry.get('handle'),password:entry.get('password'),otp:normalizeDigits(String(entry.get('otp')))});
   location.reload();
  }catch(error){
   alert.textContent=error.message;
   alert.hidden=false;
  }finally{submit.disabled=false;}
 });
}else{
 start().catch(error=>failure($('content'),error,()=>location.reload()));
}

function failure(content,error,retry){
 const code=error.status;
 content.setAttribute('aria-busy','false');
 content.replaceChildren(el('h1',{},t('مدیریت روزاما','Roozama Administration')),
  el('section',{class:'frame notice',role:'alert'},error.message,
   button(code===401?t('ورود دوباره','Sign in again'):t('تلاش دوباره','Try again'),code===401?()=>location.reload():retry)));
}

async function start(){
 const content=$('content');
 const navigation=$('navigation');
 const mobileNavigation=$('mobile-navigation');
 const session=await api('session');
 $('identity').replaceChildren(badge(name(session.role)),el('bdi',{},session.handle));
 $('sign-out').addEventListener('click',async()=>{
  try{await api('sign-out',{});location.reload();}
  catch(error){if(error.status===401)location.reload();else announce(error.message);}
 });
 const views={overview:dashboardView,users:usersView};
 if(session.role!=='read')views.feedback=feedbackView;
 views.health=healthView;
 if(session.role==='super')Object.assign(views,{flags:flagsView,audit:auditView,administrators:administratorsView});
 if(session.campaigns)views.campaigns=async(...args)=>(await import('./rooz-ops-campaigns.js')).campaignsView(...args);
 const links=new Map(Object.keys(views).map(section=>[section,
  el('a',{class:'nav-link',href:'#'+section},icon(section),name(section))]));
 navigation.replaceChildren(...links.values());
 mobileNavigation.replaceChildren(...Object.keys(views).map(section=>el('option',{value:section},name(section))));
 mobileNavigation.addEventListener('change',()=>{location.hash=mobileNavigation.value;});
 const state=new Map();
 let generation=0;
 const sectionForLocation=()=>{
  const current=location.hash.slice(1);
  return Object.hasOwn(views,current)?current:'overview';
 };
 async function render(section,params,focus=false){
  const current=++generation;
  const refresh=next=>{state.set(section,next);void render(section,next);};
  content.setAttribute('aria-busy','true');
  content.replaceChildren(el('header',{class:'page-head'},el('h1',{},name(section))),
   el('div',{class:'skeleton','aria-hidden':'true'}),el('div',{class:'skeleton','aria-hidden':'true'}));
  mobileNavigation.value=section;
  links.forEach((link,key)=>key===section?link.setAttribute('aria-current','page'):link.removeAttribute('aria-current'));
  const frame=el('div');
  try{
   await views[section](frame,params,refresh,session);
   if(current!==generation)return;
   content.replaceChildren(...frame.childNodes);
   content.setAttribute('aria-busy','false');
   if(focus)content.focus();
  }catch(error){if(current===generation)failure(content,error,()=>render(section,params));}
 }
 window.addEventListener('hashchange',()=>{
  if(location.hash==='#content')return;
  const section=sectionForLocation();
  void render(section,state.get(section)??new URLSearchParams(),true);
 });
 const section=sectionForLocation();
 await render(section,new URLSearchParams());
}
