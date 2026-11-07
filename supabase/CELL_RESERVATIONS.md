> 最新状態は [2026-11-08公開手順書](CELL_RESERVATIONS_RELEASE_20261108.md) を優先してください。以下は実装時の技術記録です。テスト失敗・旧7件注文・権限検証は解決済みです。適用済みSQLは再実行しません。

# 盤面の空き状況・決済セル仮押さえ

本変更は実装・ローカル検証のみ。本番SQL、実決済、公開操作は実行していない。以下は運用担当者がテスト環境で確認した後に行う適用手順である。

実DBの型に合わせた追加レビューと独立したcells権限修正案は [CELLS_WRITE_LOCKDOWN.md](CELLS_WRITE_LOCKDOWN.md) を参照。
旧画面の毎秒DELETEは権限剥奪後に失敗を繰り返すため、独立SQLだけで画面が無影響になるとは扱わない。
既存のtimestamp without time zoneは旧アプリに合わせUTCとして明示変換する。新規の台帳・注文期限はtimestamptz。

## ルール

- 盤面は0〜31の整数座標、合計1,024セル。`private.board_slots` の1,024行が投稿・仮押さえの共通台帳。座標の主キーと行ロックで無料投稿・確保・決済確定・削除を直列化する。投稿・画像・リンク・削除パスワード・日次履歴はDBトランザクション内で保存する。
- 入力画面を開いても確保しない。入力・投稿URL・既存の10分10回制限を通過した有料投稿だけが確保する。画像APIの10分60回制限はそのまま。Webhookと成立後の照合には投稿開始用の回数制限を適用しない。
- Stripe期限はDB受付時刻の秒切り捨て+1,860秒（約31分）。作成猶予60秒を持たせ、期限の1,805秒前までしか新しいStripe作成リクエストを開始しない。DB保護期限はStripe期限+60秒（約32分）。この猶予込みで、最低30分というStripe仕様を守り、支払い可能期間中の再販売を防ぐ。再試行で期限は延長しない。サーバー・DBの時計が大きくずれた場合は作成が失敗する側に倒す。
- 新規は `payment_method_types: ['card']` に限定。銀行振込・コンビニ・口座振替など、成立が後日になる方法は新規で受け付けない。期限後のStripeリカバリーリンクも無効。既存注文の遅延決済は `checkout.session.async_payment_succeeded` を受け、空きがあれば確定、競合時は返金に進む。新規でも予期しない遅延成功があれば同じ処理を行う。
- 所有者はサーバー発行のランダム値にHMAC署名したHttpOnly・SameSite=Lax Cookieで検証する。HTTPSでは `__Host-` プレフィックス、Secure、Path=/、Domainなし。DBには所有者HMACだけを保存し、viewer_idを所有権に使わない。Cookie初期化が完了してから有料投稿を開始するため、決済作成の応答消失後も同じ所有者で照合できる。Cookie有効期間は30日。
- 同一所有者は有効な仮押さえ1件。同一正規化IPは5件。家庭・小規模な共有回線で複数人が同時に使える余地を残しつつ、1つのIPが占有できる量を全体の約0.49%に抑える。匿名ブラウザ単位なので、同一人物の別端末・Cookie削除まで本人同定するものではない。その場合もIP上限と開始APIの回数制限は共有する。
- 無料投稿の「1日3回」も維持する。APIで旧SHA-256/IP履歴も照合し、DB内でも現行HMAC・viewer_idの24時間上限をロック下で再判定する。
- 使用中・有効な仮押さえの座標の和集合を総数から引く。重複・両者の重なり・期限切れを重複計上しない。公開APIは座標・期限・DB時刻だけを返す。投稿内容、注文ID、所有者識別子、IPハッシュ、Cookieは公開しない。
- 表示は初回、投稿・削除の通知、決済照合、15秒ごとのポーリング、画面復帰で更新する。期限表示はDB時刻との差を使って毎秒更新。取得失敗時は残数を表示せず取得エラーを表示する。ブラウザから毎秒本番の期限切れ投稿を削除する旧処理は廃止。期限切れはSQLの比較だけで再利用可能で、定期整理には依存しない。

Stripeの確認元（2026-10-30に確認）：

- [Checkout作成API](https://docs.stripe.com/api/checkout/sessions/create) と[Stripe公式SDKのexpires_at定義](https://github.com/stripe/stripe-dotnet/blob/master/src/Stripe.net/Services/Checkout/Sessions/SessionCreateOptions.cs)：期限は作成から30分〜24時間。ローカルの公式stripe SDK `cjs/resources/Checkout/Sessions.d.ts` の同項目も確認。
- [Sessionのexpire API](https://docs.stripe.com/api/checkout/sessions/expire)：openのセッションを失効でき、失効後は決済できない。
- [冪等リクエスト](https://docs.stripe.com/api/idempotent_requests)：同じキー・同じパラメーターで再試行。キーは24時間経過後に削除され得るので、本実装は作成窓を過ぎた再作成を禁止。
- [決済完了・遅延決済のイベント](https://docs.stripe.com/payments/existing-customers?platform=web&ui=stripe-hosted)：completedとasync_payment_succeededを処理し、実際のpaid状態を確認する。

## 作成・回復・キャンセル・確定

1. `/api/checkout-owner` で所有者Cookieを準備。決済の内容はこの時点で確保しない。
2. `/api/create-checkout-session` は入力検証→回数制限→`reserve_checkout_cell`。所有者・IPのロックと座標行ロックを取り、注文と仮押さえを同時作成する。同じ所有者+checkoutAttemptIdは同じ注文を返す。別内容で同じIDを再送しても元の内容を採用し、内容や期限を変更しない。
3. 注文ID由来の固定冪等キー、保存した価格・戻り先・期限でStripeを作成する。秘密値や削除パスワードをStripe metadataに渡さない。通常は `attach_checkout_session` でセッションIDを保存。
4. 作成の応答消失・ID保存失敗でも保護期限は維持する。同じ注文を再照合し、既存セッションを取得する。ID不明なら注文受付時刻付近のStripe一覧をmetadataとclient_reference_idで照合する。明示的な再開操作は作成窓内に限り同じキーで作成を再試行できる。窓外や24時間後に新セッションを勝手に作らない。Stripe結果が確認できない場合は安全側で期限まで確保し、無条件に解除しない。
5. 画面は送信ロックを維持。通信失敗後の手動再試行はメモリ内に保持した同じ本文・画像URL・操作IDを使い、画像を再アップロードしない。ページ再読み込み後は所有者Cookieで「決済を再開・確認」する。入力途中の個人情報や削除パスワードをlocalStorage/sessionStorageに保存しない。
6. cancel_urlは説明だけで解除しない。「キャンセルして解除」の同一Origin POSTでStripeをexpireし、最新のstatus=expiredを確認してから `release_checkout_cell` を呼ぶ。失効リクエストと支払いが競合した場合はStripeを再取得し、paidなら確定に進む。complete/unpaidや作成結果不明なら解除しない。
7. 署名検証済みWebhookはイベントの古いstatusを信用せずStripeを再取得する。metadata、client_reference_id、既存のstripe_session_idを照合する。`finish_checkout_cell` が座標行と注文行をロックし、注文・仮押さえ・金額・通貨・期限を確認して確定する。セル・子データ・注文paidへの変更を1トランザクションにする。公開用リンクは保存前に再検証し、不正なものだけ除外する。
8. 確定済み注文は再作成しない。遅延した元注文が別人の仮押さえに置き換わっていたら返金対象にし、別人の仮押さえを消さない。期限切れイベントも現在のStripe状態を確認し、paidの取り消しをしない。
9. 競合、価格/通貨/期限の不一致、投稿・子データ保存失敗は `refund_required` を記録し、従来と同じ返金キーで返金する。子データ失敗時は部分的なセル保存をロールバックする。返金失敗は `refund_failed` を記録し503でWebhook再送対象にする。成功は `cell_taken_refunded` と返金ID・状態を記録する。DB自体に接続不能な間は503で再送を求める。

## SQL適用順序

1. **本番ではなく複製したテストDB**でスキーマ・既存制約・列型を確認する。本リポジトリに既存全テーブルの作成DDLがないため、ローカルfixtureは既知の列で再現したものである。既存のcell_images/cell_links/削除パスワード/free_cell_postsの外部キー・デフォルト値を確認する。
2. 既存の `202610300001_posting_rate_limits.sql` が適用済みであることを確認する。再実行しない。本変更は `202610300002_cell_reservations.sql` を追加する。
3. 下記の事前確認で有効な同座標重複・範囲外座標がないことを確認する。マイグレーション自身も不整合があれば全体を失敗させる。投稿を勝手に一括削除しない。既存不整合は運用担当者が別途解消する。
4. 新規投稿・決済開始を一時停止して移行することを推奨。SQLを管理者ロール（通常postgres）で適用→権限確認→API・画面を同時に切り替える。新APIをSQLより先に出すとRPC不在で503になる。
5. SQLはprivate台帳を初期化し、cellsへの全書き込み用トリガーを追加する。旧APIインスタンスの直接INSERT/UPDATEも台帳に参加する。ブラウザのcells INSERT/UPDATE権限、注文テーブルの全権限と列権限を剥奪する。公開cellsの閲覧と既存の削除APIは維持する。所有者関数・仮押さえRPCはservice_roleだけに公開し、privateをSupabase公開スキーマに追加しない。
6. `SUPABASE_SERVICE_ROLE_KEY`、Stripeの既存設定、投稿開始用の信頼IP設定は従来どおり。任意のサーバー専用 `CHECKOUT_OWNER_SECRET` が未設定ならservice_roleキーを署名鍵に使う。秘密値を表示・変更せず確認する。鍵の変更でCookieの所有権が切れるので、移行時に既存の鍵を不用意に変更しない。
7. StripeのWebhook購読に `checkout.session.completed`、`checkout.session.async_payment_succeeded`、`checkout.session.expired` を含める。テストモードで3DS、失効と支払いの競合、応答消失、遅延・重複イベントを確認する。本番決済で試さない。

事前確認SQL（読み取り専用、結果が0行であること）：

```sql
select x,y,count(*) from public.cells where (expires_at at time zone 'UTC')>clock_timestamp() group by x,y having count(*)>1;
select id,x,y from public.cells where (expires_at at time zone 'UTC')>clock_timestamp()
  and (x is null or y is null or x<0 or x>31 or y<0 or y>31);
```

## 既存の決済待ち注文

既存行はreservation_version=NULLのまま残し、架空の所有者や仮押さえを後付けしない。旧セッションの期限を30分と見なして勝手に解放しない。移行前に管理者がStripeで未払いopenセッションを照合し、必要ならStripe側で失効させ、既存の支払済み注文の取りこぼしを確認する。DBのpending行だけを削除して決済を無効化したつもりにならない。

移行後の旧注文の支払いは、最新Stripe状態と旧注文を照合して共通の台帳を使う。空き座標なら確定し、新しい仮押さえ/投稿と競合すれば返金する。旧注文の遅延決済も同様。新Cookieに紐付かない旧注文は所有者バナーのキャンセル対象にはせず、既存のsession_id付き完了ページまたはWebhookで反映する。旧注文のmetadata.orderId、client_reference_idと注文IDが従来のコードどおり一致していることをテストDB/Stripeテストモードで確認する。

## 権限・トリガーの確認（読み取り専用）

次の結果はすべてtrueが期待値。管理者SQLエディタで実行する。

```sql
select
  (select count(*)=1024 from private.board_slots) as all_coordinates_exist,
  not has_table_privilege('anon','private.board_slots','SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('authenticated','private.board_slots','SELECT,INSERT,UPDATE,DELETE') as slots_private,
  not has_table_privilege('anon','public.pending_cell_orders','SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('authenticated','public.pending_cell_orders','SELECT,INSERT,UPDATE,DELETE') as orders_private,
  not has_any_column_privilege('anon','public.pending_cell_orders','SELECT,INSERT,UPDATE,REFERENCES')
    and not has_any_column_privilege('authenticated','public.pending_cell_orders','SELECT,INSERT,UPDATE,REFERENCES') as order_columns_private,
  not has_table_privilege('anon','public.cells','INSERT,UPDATE')
    and not has_table_privilege('authenticated','public.cells','INSERT,UPDATE') as browser_cell_write_denied,
  (select relrowsecurity from pg_class where oid='private.board_slots'::regclass) as slots_rls,
  exists(select 1 from pg_trigger where tgrelid='public.cells'::regclass
    and tgname='cells_coordinate_guard' and tgenabled<>'D') as coordinate_trigger_enabled;

select sig,
  not has_function_privilege('anon','public.'||sig,'EXECUTE')
    and not has_function_privilege('authenticated','public.'||sig,'EXECUTE')
    and has_function_privilege('service_role','public.'||sig,'EXECUTE') as service_only
from unnest(array[
  'save_free_cell(jsonb,text,text,text)',
  'reserve_checkout_cell(jsonb,text,text,text,text,text,text)',
  'attach_checkout_session(text,text,bigint)',
  'finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)',
  'release_checkout_cell(text,text)',
  'record_checkout_refund(text,text,text)',
  'board_availability()'
]) t(sig);

select proname,pg_get_userbyid(proowner) as owner,prosecdef,proconfig
from pg_proc where oid in (
 'public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)'::regprocedure,
 'public.finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)'::regprocedure
);
```

最後の結果は管理用owner、security definer=true、空のsearch_pathが期待値。service_roleを関数所有者に変更しない。anon/authenticatedに書き込みを許可する別の既存security definer関数がないことも、実環境で確認する。

## 定期整理・障害時の照合

台帳は固定1,024行で、期限切れはその場で判定・再利用できる。台帳を削除・TRUNCATEする必要はない。古い期限切れ投稿は同座標の次回保存時にだけDBトランザクション内で削除する。削除トリガーは同じcell_idの記録だけを外し、他人の新しい仮押さえを消さない。画像Storageの自動削除は追加していない。

注文履歴はWebhook重複、返金、Stripeキー再利用の検証に必要なので、この変更では自動削除しない。特にpaid/refund_required/refund_failedや未確認のpendingを一括削除しない。期限切れ注文のアーカイブを導入する場合はStripeの実状態、返金、保存期間を別途決める。

運用監視例（読み取り専用、公開APIにしない）：

```sql
select id,status,reservation_created_at,checkout_expires_at,refund_status
from public.pending_cell_orders
where status in ('refund_required','refund_failed')
   or (status='pending' and hold_until<clock_timestamp()-interval '10 minutes');
```

DB接続障害中はWebhookに503を返す。復旧後はStripeのイベント配送状況を確認し、失敗イベントを管理者が再送して同じ注文を照合する。Stripe自動再送が終了した注文を放置せず、上記監視とStripe Dashboardからの照合/再送を運用に含める。返金作成後のDB記録失敗も固定キーで再取得できる。refund_status=pendingのものはStripe上の実際の返金完了を別途監視する。DBのstatusだけをpaidへ手編集したり、別人の台帳行を削除したりしない。

## ローカル検証

```text
node --test tests/*.test.cjs
npm.cmd run build
```

SQLの隔離検証にはアプリの依存設定を変えず、無視対象ディレクトリにPGliteを取得した。

```text
npm.cmd install --prefix node_modules/.cache/reservation-db-test --no-save --package-lock=false @electric-sql/pglite
node --test tests/reservations-db.test.cjs
```

このテストは `new PGlite()` のメモリ内PostgreSQLにfixtureと新SQLだけを適用し、.envや実DBを読まない。PGliteがない環境では当該テストを明示的にskipするので、総テスト数だけでSQL検証済みと判断しない。fixtureは確認済みのcells.id/子cell_id=UUID、expires_at/free_cell_posts.created_at=timestamp without time zoneに合わせ、UTC・東京・ニューヨークのDBセッションで検証する。他の既存制約・デフォルト値等は完全再現ではない。

モックでは所有権・回数制限の順序、Stripe固定期限/冪等キー、応答消失/ID保存失敗回復、作成窓外の再作成禁止、キャンセル競合、署名・金額・識別子、Webhook重複/遅延、公開情報の絞り込み、送信ロック・画像再利用を確認。PGliteではSQL適用・ロール権限、無料/仮押さえの競合、期限切れ、確定の冪等性、他人の台帳保護、部分保存失敗時の返金待ち記録を検証する。

**未検証**：実Supabaseの完全な既存スキーマでの適用、複数DB接続から真に同時に競合するリクエスト、実RLS/既存関数、実Stripeの3DS・ネットワーク障害・Webhook配送。PGliteのPromise.allは単一接続で直列化されるため、複数接続での競合試験を代替しない。公開前にテスト環境で同一座標への無料投稿/確保/確定を複数接続から実行し、成功が1件だけであることを確認する。

## PC盤面の変更と実操作の制限

旧盤面はflexアイテムが縮小可能なのに、列・セル幅と移動計算は830px固定だった。またランキングを絶対配置で盤面の上に重ね、補正を一方向に追加していた。盤面にshrink-0を付け、ランキングは256pxの独立したflex列にした。これで実描画幅と計算幅を一致させ、ランキングの裏に操作領域を置かない。

ドラッグ閾値を超えてからPointer Captureし、終了・cancel・lost capture・captureなしでの領域離脱で状態を解除する。ドラッグに伴うclickだけを短時間抑止し、通常のタップは抑止しない。ResizeObserverで実際の表示領域変化に追従し、ズームを維持して範囲内に戻す。ピンチは従来の倍率操作を維持する。

移動範囲・左右上下の端・drag/cancel・タップ・ピンチは実関数の単体テストで確認した。ただしブラウザ連携ホストが利用できず、Windowsのブラウザ操作も現在URLを安全に確認できないとしてツールが停止したため、**PCブラウザでの実ドラッグ、ウィンドウ変更、スマホの実機操作は未検証**。本番データを触る代替テストは行っていない。
