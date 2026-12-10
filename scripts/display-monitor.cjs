'use strict';
const monitor=require('./display-monitor-core.cjs');
(async()=>{const c=monitor.config(process.env),result=await monitor.runOnce(c,{chromium:require('playwright-core').chromium});console.log(JSON.stringify({monitor:'display-v1',...result}));if(result.pendingBatches||!result.manifestAvailable||result.unknown||result.failed)process.exitCode=1;})().catch(()=>{console.error('Display monitor could not complete. Check configuration, database and encrypted state; values suppressed.');process.exitCode=1;});
