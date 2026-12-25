export type PaymentCurrency='usd'|'jpy';
export function paymentAmount(payload:Record<string,unknown>){
 const currency=payload.currency??'jpy',amount=payload.amount_minor??payload.price_yen;
 if((currency!=='usd'&&currency!=='jpy')||!Number.isSafeInteger(amount)||Number(amount)<0)throw Error('Invalid stored payment amount');
 return {currency:currency as PaymentCurrency,amount:Number(amount)};
}
export function formatMoney(amount:number|null|undefined,currency='usd',locale='ja-JP'){
 if(amount==null||!Number.isSafeInteger(amount)||!['usd','jpy'].includes(currency))return '不明';
 return new Intl.NumberFormat(locale,{style:'currency',currency:currency.toUpperCase(),currencyDisplay:'code',minimumFractionDigits:0,maximumFractionDigits:currency==='jpy'?0:2}).format(amount/(currency==='jpy'?1:100));
}
export function parseMoneyInput(value:unknown,currency:unknown){
 if(currency!=='usd'&&currency!=='jpy')throw Error('Invalid currency');
 if(typeof value!=='string'&&typeof value!=='number')throw Error('Invalid amount');
 const text=String(value);if(!(currency==='usd'?/^\d{1,6}(?:\.\d{1,2})?$/:/^\d{1,8}$/).test(text))throw Error('Invalid amount');
 const [whole,fraction='']=text.split('.');return currency==='usd'?Number(whole)*100+Number(fraction.padEnd(2,'0')):Number(whole);
}
