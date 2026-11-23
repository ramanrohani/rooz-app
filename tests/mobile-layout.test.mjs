import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app=readFileSync('app/calendar-app.tsx','utf8');
const css=readFileSync('app/globals.css','utf8');

assert.match(app,/const navigateTab=\(id:string\)=>\{setPage\(id\)\};/);
assert.doesNotMatch(app,/const navigateTab=\(id:string\)=>\{[^}]*scrollTo/);

const dayPage=app.slice(app.indexOf("{page==='today'&&"),app.indexOf("{page==='calendar'&&"));
assert.ok(dayPage.indexOf('<MembersFilter/>')<dayPage.indexOf('<DayTimeline'), 'day filter must precede the availability card');
assert.doesNotMatch(dayPage.slice(dayPage.indexOf('<div className="list-heading">'),dayPage.indexOf('<div className="event-list">')),/<MembersFilter\/>/);

assert.match(css,/\.person-filters\{[^}]*width:fit-content[^}]*border-radius:999px/);
assert.match(css,/:root\[data-theme\] \.person-filters\{background:var\(--panel\);border-color:var\(--line\)\}/);
assert.match(css,/:root\[data-theme\] \.topbar\{background:var\(--bg\);border-color:transparent;box-shadow:none/);
assert.match(css,/\.bottom-nav button:active:not\(:disabled\)\{transform:none\}/);

console.log('PASS: mobile tab navigation avoids forced scroll; centered pill precedes the day availability card; themed header shares the page canvas.');
