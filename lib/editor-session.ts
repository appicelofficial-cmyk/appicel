// Only a mounted form creates this controller. Board readers never renew leases.
export function startEditorSession(slotId: string, token: string, env: {
 visible: () => boolean; now: () => number;
 initialize: () => Promise<void>;
 send: (body: {slotId: string; token: string; release: boolean}) => Promise<{status: string; expires_at?: string}>;
 update: (result: {status: string; expires_at?: string}) => void;
 every: (tick: () => void) => () => void;
}) {
 let stopped = false, pending = false, ready = false, terminal = false;
 let visibleSince = env.visible() ? env.now() : null;
 let lastSent = 0;
 const body = {slotId, token, release:false};
 const release = () => env.send({...body,release:true}).catch(() => {});
 env.initialize().then(() => {ready=true;}).catch(() => {if(!stopped) env.update({status:"error"});});
 const tick = async () => {
  if (stopped || terminal) return;
  if (!env.visible()) {visibleSince=null;return;}
  if (visibleSince===null) visibleSince=env.now();
  if (!ready || pending || env.now()-visibleSince<15000 || env.now()-lastSent<15000) return;
  pending=true; lastSent=env.now();
  try {
   const result=await env.send(body);
   if(stopped) {await release();return;}
   if(result.status==="limit" || result.status==="owner_limit") terminal=true;
   env.update(result);
  } catch {if(!stopped) env.update({status:"error"});}
  finally {pending=false;}
 };
 const cancel=env.every(() => {void tick();});
 return () => {stopped=true;cancel();void release();};
}
