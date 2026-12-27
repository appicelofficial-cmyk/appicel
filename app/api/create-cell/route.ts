import {maintenanceResponse} from '../../../lib/maintenance';
import {NextResponse} from 'next/server';
export async function POST(){const maintenance=await maintenanceResponse('public');if(maintenance)return maintenance;
 return NextResponse.json({code:'paid_checkout_required',error:'プランが更新されました。画面を再読み込みして決済へ進んでください。'},{status:409});}
