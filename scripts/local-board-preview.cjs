// Local-only disposable source copy. Never copies env files, production APIs or Supabase credentials.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const target = path.join(root, '.local-board-preview');
fs.mkdirSync(target, { recursive: true });
// Fail closed on unexpected files: this directory must only be managed by this script.
if (fs.readdirSync(target).some(n => n.startsWith('.env'))) throw Error('Unexpected env file in preview');
const existingApi = path.join(target, 'app/api');
if (fs.existsSync(existingApi) && fs.readdirSync(existingApi).some(n => n !== '[...path]')) throw Error('Unexpected API in preview');
for (const name of ['app', 'lib', 'public']) fs.mkdirSync(path.join(target, name), { recursive: true });
for (const name of ['page.tsx', 'globals.css']) fs.copyFileSync(path.join(root, 'app', name), path.join(target, 'app', name));
require('./sandbox-support/sandbox-tailwind.cjs').fixSandboxCss(target);
for (const name of ['board.ts', 'post-links.ts', 'cell-expiry.ts']) fs.copyFileSync(path.join(root, 'lib', name), path.join(target, 'lib', name));
for (const name of ['package.json', 'tsconfig.json', 'postcss.config.mjs']) fs.copyFileSync(path.join(root, name), path.join(target, name));
const write = (name, text) => fs.writeFileSync(path.join(target, name), text);
write('app/layout.tsx', `import './globals.css'; export default function Layout({children}: {children: React.ReactNode}) {return <html lang="ja"><body><div style={{position:'fixed',top:0,left:0,zIndex:100,color:'#fbbf24',fontSize:12}}>LOCAL FIXTURE / 書き込み禁止</div>{children}</body></html>}`);
write('next.config.ts', `export default { async headers() { return [{source:'/:path*',headers:[{key:'Content-Security-Policy',value:"connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; form-action 'none'; base-uri 'self'"}]}]; } };`);
write('lib/supabase.js', `
export const supabase = {
 from(table) {
  const query = {};
  for (const method of ['select','gt','gte','eq','order','limit']) query[method] = () => query;
  query.then = (ok, fail) => fetch('/api/fixture?table='+encodeURIComponent(table)).then(r=>r.json()).then(ok,fail);
  return query;
 },
 channel() {const channel={on:()=>channel,subscribe:()=>channel};return channel;},
 removeChannel() {},
};`);
const api = path.join(target, 'app/api/[...path]');
fs.mkdirSync(api, { recursive: true });
write('app/api/[...path]/route.ts', `
import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
 const url = new URL(req.url), now=Date.now(), expires_at=new Date(now+3600000).toISOString();
 const cells=[{id:'fixture-live',x:15,y:15,title:'LOCAL TEST',author:'架空ユーザー',description:'ローカル操作確認用',expires_at,comments_enabled:false,is_premium:false},
 {id:'fixture-expired',x:16,y:15,title:'EXPIRED',expires_at:new Date(now-60000).toISOString()}];
 if(url.pathname==='/api/board-availability')return NextResponse.json({server_now:new Date(now).toISOString(),cells:[{x:15,y:15,expires_at}],holds:[{x:17,y:15,expires_at}]});
 if(url.pathname==='/api/checkout-status')return NextResponse.json({status:'none'});
 if(url.pathname==='/api/fixture') {const table=url.searchParams.get('table');return NextResponse.json({data:table==='cells'?cells:table==='cell_views'?[{cell_id:cells[0].id,cells:cells[0]}]:[],error:null});}
 return NextResponse.json({error:'Local preview: unavailable'}, {status:404});
}
const deny = () => NextResponse.json({error:'ローカル検証専用：投稿・決済・書き込みは禁止です'}, {status:403});
export const POST=deny, PUT=deny, PATCH=deny, DELETE=deny;
`);
// Explicit allowlist: inherited service secrets and application settings never reach Next.
const env = { NODE_ENV:'development', NEXT_TELEMETRY_DISABLED:'1' };
for (const key of ['SystemRoot','WINDIR','PATH','Path','TEMP','TMP','COMSPEC','PATHEXT']) if(process.env[key])env[key]=process.env[key];
console.log('Local fixture only: http://127.0.0.1:3100 (Ctrl+C to stop)');
const child=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'dev',target,'--webpack','--hostname','127.0.0.1','--port','3100'],{cwd:target,env,stdio:'inherit'});
process.on('SIGINT',()=>child.kill('SIGINT'));
process.on('SIGTERM',()=>child.kill('SIGTERM'));
child.on('exit',code=>process.exit(code || 0));
