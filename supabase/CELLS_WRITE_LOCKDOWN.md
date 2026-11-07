> 最新状態は [2026-11-08公開手順書](CELL_RESERVATIONS_RELEASE_20261108.md) を優先してください。以下は実装時の技術記録です。テスト失敗・旧7件注文・権限検証は解決済みです。適用済みSQLは再実行しません。

# cellsのブラウザ直接書き込みを閉じる独立案

この作業では本番SQL・実DB書き込み・実決済・公開・コミットを実行していない。
`.env.local`は読まず、変更していない。

## 比較の基準と結論

公開済み相当の比較基準はローカル`HEAD`/`origin/main`の
`8968478`（投稿開始の回数制限）。実際の配信バージョンとの一致は未確認。
リモート取得や本番画面へのアクセスは行っていない。

| 経路 | HEAD | 未公開コード | 独立SQLの影響 |
| --- | --- | --- | --- |
| cells閲覧 | ブラウザanonのSELECT、ランキングの関連SELECT | 同じSELECTと空き状況API | anon/authenticatedのSELECTと全行SELECT policyを維持 |
| 無料投稿 | reservePostingAttemptが作るservice_roleクライアントのINSERT、失敗時DELETE | service_roleからsave_free_cell RPC | service_roleのSELECT/INSERT/UPDATE/DELETE、BYPASSRLSを前提に維持 |
| 有料投稿 | service_roleで注文保存、Webhookでcells/子データ保存 | service_roleの仮押さえ・確定RPC | 同上。注文・子テーブルは独立SQLでは変更しない |
| 管理者削除 | admin-delete-cell APIで認証・回数制限後にservice_role DELETE | 同じAPI | 維持 |
| ユーザー削除 | user-delete-cell APIでパスワード検証後にservice_role DELETE | 同じAPI | 維持 |
| 期限切れ整理 | 起動時と毎秒、ブラウザからcellsをDELETE | ブラウザDELETEを廃止、期限で表示と台帳を判定 | 旧画面では拒否が毎秒続く。後述の画面修正が必要 |

利用者から確認済みの実DB情報：cellsのRLS無効、anon/authenticatedに広い権限、
policyは`Allow expired cell delete`だけ。cells.idと子cell_idはUUID。
cells.expires_at/free_cell_posts.created_atはtimestamp without time zone。
有効投稿1件、重複・範囲外・期限NULLは0件。
旧注文pending 7件、paid 10件、cell_taken_refunded 1件。Stripe実状態は未確認。
これらを今回実DBへ接続して再確認したわけではない。

## 独立SQLの内容

提案ファイル：`supabase/close_browser_cell_writes.sql`。
自動適用されないよう`migrations/`の外に置いた。

- PUBLIC/anon/authenticatedのcellsテーブル権限をすべてREVOKEし、anon/authenticatedにSELECTだけGRANTする。
- 既存の列単位INSERT/UPDATE/REFERENCESも全列からREVOKEする。列SELECTは閲覧権限なので維持する。
- RLSを有効にし、旧期限切れDELETE policyを削除し、全行SELECT policyを用意する。
- service_roleにはSELECT/INSERT/UPDATE/DELETEを明示的に付与する。
- service_roleのBYPASSRLS、ブラウザロールの実効権限を確認し、想定外ならトランザクション全体を失敗させる。
  PostgreSQL 17以降のMAINTAINも確認する。
- cellsのデータ・他テーブル・仮押さえRPC・既定権限・シーケンスを変更しない。
  UUID生成なのでcells用シーケンスの追加GRANTは不要。
- 同じSQLを再実行できる。REVOKEにCASCADEは付けず、想定外の依存GRANTがあれば停止する。

適用後の読み取り確認：`supabase/inspect_cells_write_lockdown.sql`。
1行のJSONを返し、投稿内容、IP、所有者識別子、削除情報、関数本文を返さない。
rls_enabledとbrowser_checksの全boolean、public_write_grants_absent、service_roleの全booleanがtrue、
policyは`cells_public_read`（SELECT、using_true=true）だけ、が今回の確認済み構成からの期待値。
別のrestrictive policy等が表示された場合は閲覧への影響を追加確認する。
RPCやviewなどの別経路でsecurity definer関数がcellsを書ける可能性は、このテーブル権限SQLだけでは排除できない。

## 旧画面への影響と独立した画面修正案

HEADの`app/page.tsx`は`deleteExpiredCells()`を起動時と1秒ごとに実行する。
DELETE失敗時はconsole.errorしてreturnするだけなので、タイマーは停止せず、
開いたタブごとに約60回/分の拒否要求が続く（SDK等の通信挙動は実ブラウザ未確認）。
削除成功後に呼ばれていたfetchCells/fetchPvRankingも実行されなくなる。
初回SELECTやRealtime購読は残るが、getCellは期限切れを除外しないため、
期限切れ画像が残り、そのセルを新規入力ではなく既存投稿として開く不具合が生じる。

SQLだけでは旧JavaScriptのタイマーを止められない。書き込みを許可したままDELETEを無害化する回避策は採らない。
仮押さえSQLを待たずに出せる画面修正は以下。

1. ブラウザのdeleteExpiredCellsとdeleteTimerを削除する。1秒タイマーは画面の時計更新だけにする。
2. getCell・ランキング・通知から期限切れを表示時に除外する。
   expires_atのオフセットなし文字列はUTCとして解釈する。期限が過ぎたらDB DELETEなしで非表示にする。
3. 必要な再取得はSELECTだけの15秒ポーリング、focus/visibilitychange、既存Realtime通知で行う。
4. この画面修正にはboard_availabilityや仮押さえRPCを持ち込まない。
   現在の未公開page.tsx全体を先行公開すると未適用RPCに依存するため、そのまま独立修正として使わない。
5. 独立テスト環境で読み込み・期限経過・投稿・両削除API・ランキングを確認する。
   旧画面がキャッシュや開いたタブに残る場合の拒否通信も確認する。配信更新だけで既存タブのJSは置き換わらない。

この画面修正案は文書化のみ。現在の未公開UIと混ぜた追加変更、実ブラウザ検証は行っていない。
権限を閉じるSQLの独立性と、旧画面を無影響で使えることは別の条件である。

## UUID・日時の修正と検証

fixtureはcells.id/子cell_idをUUIDに、既存日時2列をtimestamp without time zoneに変更した。
FKのON DELETE CASCADEやその他のデフォルト値、注文IDのUUIDなどはfixture上の仮定であり、
実DBの完全なDDLを再現したとは扱わない。

旧JSはcells.expires_atへISO UTCを書き、画面もオフセットなし値をUTCとして読む。
これに合わせ、未公開`202610300002_cell_reservations.sql`を次のように修正した。

- 事前重複判定、台帳の初期化、座標トリガー、期限切れ削除で、旧expires_atを`AT TIME ZONE 'UTC'`で瞬間に変換する。
- cellsへの期限保存はUTCの壁時計値に明示変換する。
- rental_daysは暦日加算でなく`interval '24 hours' * rental_days`とし、DSTでも料金プランの経過時間を維持する。
- 無料履歴の24時間判定をUTCで行い、新履歴のcreated_atもUTC値を明示INSERTする。
  未確認のcreated_atデフォルト式や実行セッションTimeZoneに依存しない。
- 既存日時列の型が想定と異なるときは、黙って別解釈をせず事前チェックで停止する。
- 新規の台帳・注文の期限列はtimestamptzのまま。APIに返すJSONはオフセットを持つ。

セッション依存の暗黙キャストは、東京なら9時間、ニューヨークなら季節に応じて4/5時間の
誤解釈を生じ得る。修正は既存値を更新せず、UTCの意味を明示する。
既存履歴が過去の別設定でローカル時刻保存されていた可能性は型だけでは否定できない。
公開前にfree_cell_posts.created_atの実デフォルト式と過去のDB/PostgREST TimeZoneを確認する必要がある。

ローカル実行：`node --test tests/*.test.cjs`

結果：109件成功、失敗0、skip 0。既存のPGliteを使用し、追加インストールはしていない。
`.env`ロード、外部DB、Stripe、Storage、ネットワークを使用しないモック/メモリ内DBでの検証。

- 独立SQLだけを適用した状態で匿名・認証済みSELECTを確認し、INSERT/UPDATE/DELETE/TRUNCATE/列REFERENCESを拒否。
- SQL再実行、確認SQLのJSON、service_roleの実DMLを確認。
- 独立SQL→仮押さえSQLの順で無料投稿・有料確定・削除が動き、ブラウザ書き込みを再開しないことを確認。
- UTC/Asia/Tokyo/America/New_York各セッションで仮押さえSQLを適用し、16テストずつ実行。
  有効行の初期化、UUID子データ、期限保存・台帳一致、24時間制限、再利用、競合・返金経路などを確認。
- 呼び出し途中でPacific/Honoluluへ変更しても有効期限と確定結果が一致することを確認。
- DST境界の固定日時で24時間間隔を確認。

PGliteのPromise.allは単一接続であり、実Supabaseの複数接続競合を代替しない。
公開済みAPIそのものを実DBへ接続したE2E、Realtime配送、PC実画面、実Stripeは未検証。
アプリコードは今回変更していないためNext buildは実行していない（環境ファイルもロードしていない）。

## 公開前に残る確認

- 配信中バージョンとHEADの一致、独立した画面修正と旧タブへの影響。
- 既存の子テーブルFK・必須列・デフォルト値・CHECK・トリガー・別の書き込み可能なRPC。
- 旧pending 7件、paid 10件、返金扱い1件のStripe実状態との照合。DBのpending件数で未払いとは断定しない。
- テスト用Supabaseでの複数接続競合とservice_roleを使う各APIのE2E。
- 実日時の保存規約（特に無料履歴の過去のデフォルト値）と既存タイムゾーン設定。

本資料は適用・デプロイの指示ではない。上記を確認するまで本番実行は行わない。
