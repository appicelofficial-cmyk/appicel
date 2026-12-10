export default function SupportProcedure(){
 const heading="mb-2 font-semibold text-white",paragraph="text-sm leading-7 text-zinc-300";
 return <details data-testid="support-procedure" className="my-5 rounded-xl border border-zinc-700 bg-zinc-950 print:hidden">
  <summary className="cursor-pointer rounded-xl px-5 py-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">問い合わせ・返金対応の手順</summary>
  <div className="space-y-6 border-t border-zinc-800 p-5">
   <p className={paragraph}>照合中でも開閉できます。入力や検索結果は保持されます。この画面は確認専用です。返金を実行する前に、対象の決済と過去の返金を確認してください。</p>
   <ol className="list-decimal space-y-5 ps-5 marker:text-zinc-400">
    <li><h2 className={heading}>問い合わせの情報を確認</h2><p className={paragraph}>決済時のメールアドレス（分かる場合）、決済日時、支払金額、投稿タイトル、表示されなかったおおよその日時を確認します。領収書やスクリーンショットは任意です。カード番号・CVC・パスワードは受け取りません。</p></li>
    <li><h2 className={heading}>管理画面で対象を探す</h2><p className={paragraph}>「メールアドレスで探す」で決済日とメールを入力し、「照合する」を押します。決済日は前後1日も検索します。タイトル・金額を確認して「詳しく確認」を開きます。「決済ID・注文番号で探す」ではStripeの決済ID（pi_…）、セッションID（cs_…）、Appicel注文番号を使えます。</p></li>
    <li><h2 className={heading}>支払いと掲載を別々に確認</h2><p className={paragraph}>「Stripeの支払状態」が支払い済みか、「Appicelの注文状態」が掲載確定かを確認します。「掲載期間の記録」と申告日時を照合してください。現在の投稿データがなくても、掲載期限が終わっていれば通常の状態です。決済済みで掲載未確定なら、確定処理の遅延・失敗も確認します。</p></li>
    <li><h2 className={heading}>表示状況と申告を照合</h2><p className={paragraph}>「観測から推定した未表示」の区間・症状を申告と比べます。5分間隔を目安にした観測からの推計で、正確な開始・復旧時刻を証明するものではありません。「記録がなく判断できない時間」は正常・障害のどちらの証拠にもなりません。監視導入前の表示状況は遡って記録できません。投稿削除の理由も履歴だけでは断定しません。</p></li>
    <li><h2 className={heading}>返金済み・返金中を確認</h2><p className={paragraph}>「Stripeで返金成功の記録」「Stripeで返金保留・要対応」と下部の返金履歴を確認します。保留・要対応がある場合は、追加返金の前にその処理状況を確認します。返金成功は、顧客のカード明細への反映を確認した記録ではありません。</p></li>
    <li><h2 className={heading}>返金対象と金額を判断</h2><p className={paragraph}>下の表は判断の目安です。適用する返金方針と、確認できた事実に沿って判断します。「障害時間のみで計算した返金参考額」は、未表示と推定した時間を掲載期間で按分し、1円未満を切り上げた額です。既返金・保留分の控除前なので、そのまま追加返金額にしないでください。</p></li>
    <li><h2 className={heading}>判断を保存し、Stripeで対応</h2><p className={paragraph}>「印刷・PDF保存」で照合結果を保存し、問い合わせメールとともに判断日・理由・返金額を記録します。返金を決めたら「Stripeで決済を開く」から同じ決済を再確認し、全額または一部を返金します。処理後に管理画面で再度照合し、返金状態を確認して顧客へ連絡します。この管理画面から自動返金はされません。</p></li>
   </ol>
   <div className="overflow-x-auto"><table className="w-full text-left text-sm leading-6"><caption className="mb-3 text-left font-semibold">返金判断の目安</caption><thead><tr><th className="min-w-32 p-2">確認した状況</th><th className="min-w-36 p-2">進め方</th></tr></thead><tbody>
    {[
     ["支払い済みで、掲載が一度も提供されていないことを確認","全額返金の候補"],
     ["掲載期間内に運営側の障害を確認","未表示分の返金候補"],
     ["掲載期限の終了だけが原因","それだけで返金対象とは判断しない"],
     ["決済と掲載の不一致、記録不足、原因不明","判断を保留して追加確認"],
     ["返金成功・保留・要対応の記録あり","既存の処理を先に確認し、重複返金を防ぐ"],
    ].map(([s,a])=><tr key={s} className="border-t border-zinc-800"><td className="p-2 align-top text-zinc-300">{s}</td><td className="p-2 align-top text-zinc-300">{a}</td></tr>)}
   </tbody></table></div>
   <section className="rounded-lg border border-blue-900 bg-blue-950/30 p-4"><h2 className={heading}>Google Payなど・メールが不明な場合</h2><p className={paragraph}>メールの手入力がなくても、Stripeの決済とAppicel注文番号の紐付けは残ります。Stripeにメールが記録されていればそのメールで検索できます。記録がない、またはメールが分からない場合は、決済ID・セッションID・注文番号で検索してください。</p><p className={paragraph}>番号も不明なら、Stripeの支払い一覧で日時・金額から候補を探し、投稿タイトルや領収書などを照合します。Stripeの決済詳細にあるpi_…、またはCheckout Sessionのcs_…を管理画面に入力してください。ウォレット側の取引番号がそのまま使えるとは限りません。日時・金額の一致だけで顧客本人と断定しないでください。</p><p className="mt-3 text-sm"><a href="https://dashboard.stripe.com/payments" target="_blank" rel="noopener noreferrer" className="underline">Stripeの支払い一覧を開く</a></p></section>
   <p className="text-xs leading-6 text-zinc-500">参考：<a href="https://docs.stripe.com/refunds" target="_blank" rel="noopener noreferrer" className="underline">Stripeの返金手順</a> ／ <a href="https://docs.stripe.com/api/checkout/sessions/object" target="_blank" rel="noopener noreferrer" className="underline">Stripeのセッションと照合用ID</a></p>
  </div>
 </details>;
}
