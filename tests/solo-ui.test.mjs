import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),temp=mkdtempSync(tmpdir()+'/rooz-ui-');
try{
 const source=readFileSync('app/calendar-app.tsx','utf8');
 const ast=ts.createSourceFile('calendar-app.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let filter;
 function walk(node){if(ts.isFunctionDeclaration(node)&&node.name?.text==='MembersFilter')filter=node.getText(ast);ts.forEachChild(node,walk)}
 walk(ast);assert.ok(filter);
 function filters(hasPartner,person='me'){
  const js=ts.transpileModule(filter,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText;
  const component=new Function('React','hasPartner','person','partner','setPerson','Users',js+';return MembersFilter;')(React,hasPartner,person,{name:'همراه'},()=>{},()=>null);
  return renderToStaticMarkup(React.createElement(component));
 }
 assert.ok(!filters(false).includes('هردومون'));
 assert.ok(!filters(false).includes('همراه'));
 assert.ok(filters(true).includes('هردومون'));
 assert.ok(filters(true).includes('همراه'));
 for(const folder of ['app','lib'])mkdirSync(temp+'/'+folder);
 for(const name of ['calendar','features']){
  writeFileSync(temp+'/lib/'+name+'.js',ts.transpileModule(readFileSync('lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
 }
 let modalDialog=readFileSync('app/modal-dialog.tsx','utf8');
 modalDialog=modalDialog.replaceAll("from 'react'","from "+JSON.stringify(require.resolve('react')));
 modalDialog="import * as React from "+JSON.stringify(require.resolve('react'))+";\n"+modalDialog;
 writeFileSync(temp+'/app/modal-dialog.js',ts.transpileModule(modalDialog,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText);
 let panels=readFileSync('app/feature-panels.tsx','utf8');
 for(const mod of ['react','lucide-react'])panels=panels.replaceAll("from '"+mod+"'","from "+JSON.stringify(require.resolve(mod)));
 panels="import * as React from "+JSON.stringify(require.resolve('react'))+";\n"+panels;
 writeFileSync(temp+'/app/feature-panels.js',ts.transpileModule(panels,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText);
 const {PlannerBoard}=require(temp+'/app/feature-panels.js');
 const base={personal:React.createElement('span',null,'کارهای خودم'),tasks:[],milestones:[],me:'a',act:async()=>{},toast:()=>{}};
 const solo=renderToStaticMarkup(React.createElement(PlannerBoard,{...base,members:[{id:'a',name:'الف'}]}));
 const couple=renderToStaticMarkup(React.createElement(PlannerBoard,{...base,hasPartner:true,members:[{id:'a',name:'الف'},{id:'b',name:'ب'}]}));
 assert.ok(!solo.includes('کارهای مشترک'));assert.ok(couple.includes('کارهای مشترک'));assert.ok(solo.includes('کارهای خودم'));
 const page=ts.transpileModule(readFileSync('lib/multiuser-pages.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
 const {accountPage}=await import('data:text/javascript;base64,'+Buffer.from(page).toString('base64'));
 for(const mode of ['login','forgot','reset','verify','resend','invite'])assert.ok(!(await accountPage(mode).text()).includes('id="signup-name"'));
 assert.ok((await accountPage('register').text()).includes('id="signup-name"'));
 const settingsHub=readFileSync('app/settings/settings-hub.tsx','utf8');
 assert.ok(settingsHub.indexOf('theme-swatches')>=0&&settingsHub.indexOf('theme-swatches')<settingsHub.indexOf('ذخیره ظاهر در حساب'));
 assert.ok(settingsHub.includes('تقویم اصلی'));
 assert.ok(!source.includes('مدیریت دعوت و پارتنر'));
 assert.ok(source.includes("hasPartner?'زمان ما':'زمان من'"));
 const css=readFileSync('app/globals.css','utf8');
 assert.equal((css.match(/\.theme-choice\[data-theme=\w+\]\{--bg:hsl/g)||[]).length,10);
 assert.ok(css.includes('repeat(auto-fit,minmax(105px,1fr))'));

 // Check the declared palette's text contrast for normal and selected swatches.
 function hsl(h,s,l){
  s/=100;l/=100;
  const a=s*Math.min(l,1-l);
  return [0,8,4].map(n=>{const k=(n+h/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1))});
 }
 function luminance(rgb){return rgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)}
 function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
 for(const match of css.matchAll(/\.theme-choice\[data-theme=(\w+)\]\{([^}]+)\}/g)){
  if(match[1]==='light')continue;
  const declaration=match[2];
  const parseColor=name=>{
   const value=declaration.match(new RegExp('--'+name+':([^;]+)'))[1];
   if(value.startsWith('#'))return [1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255);
   return hsl(...value.match(/[\d.]+/g).map(Number));
  };
  const bg=parseColor('bg'),ink=parseColor('ink'),accent=parseColor('accent');
  const normal=accent.map((v,i)=>v*.4+bg[i]*.6);
  assert.ok(contrast(ink,normal)>=4.5,match[1]+' normal contrast');
  assert.ok(contrast(bg,accent)>=4.5,match[1]+' selected contrast');
 }
 console.log('PASS: Solo/Couple filter and task SSR, registration-only display name, theme save order, theme-variable swatches and responsive grid');
}finally{rmSync(temp,{recursive:true,force:true})}
