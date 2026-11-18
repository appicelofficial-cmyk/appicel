# セル編集優先権の公開手順

基準は 2026-11-19 に GitHub で照合した `origin/main` の `390d07b302d6e72e6cdeef9e175a1b33ac50373e`。候補は `release/cell-editing`。

## 公開差分

- 空きセルのフォームを連続で15秒表示すると優先権を取得する。表示中は15秒ごとに延長し、最後の更新から45秒、取得から最長5分で失効する。フォームを閉じるかセル選びに戻ると解除を送信し、通信が途切れた場合はDBの期限で解除される。
- 無料保存と決済開始は座標とスロットUUIDを照合し、他のブラウザーに優先権があれば拒否する。競合後のセル選び直しで本文、リンク、選択画像、切り抜き情報を保持する。決済開始は同じトランザクションで優先権を決済仮押さえに切り替える。
- 通常枠は白58%。投稿から1時間は通常枠の緑を画像に0.7px重ね、プレミアムの虹枠を回転させる。残り1時間は通常・プレミアムともに画像と枠を含むセル全体が3秒周期で100%から60%まで明滅する。動きを減らすOS設定を尊重する。PCのドラッグ、ズーム、セル選択は基準の操作を引き継ぐ。
- 動画投稿、サムネイル、変換ワーカー、関連SQL・環境設定は公開差分から除外した。

## 適用前

1. リリース直前に `git ls-remote origin refs/heads/main` で基準を再照合する。先行リリースが入った場合は再統合し、検証をやり直す。
2. 適用先のプロジェクトを確認し、復元可能な直近バックアップと直前アプリのデプロイIDを控える。DBの `202610300002_cell_reservations.sql` が適用済みであることを [既存の点検SQL](supabase/inspect_cell_reservations_postflight.sql) で確認する。未適用の場合はその既存リリースを先に完了する。
3. SQL Editor で次の読み取り確認を行う。スロットは1,024件、編集テーブルと編集RPCは未作成、4引数の無料保存RPCは存在する状態が開始条件。

```sql
select count(*) as slots from private.board_slots;
select to_regclass('private.cell_editors') as editors,
       to_regprocedure('public.edit_cell(uuid,text,uuid,boolean)') as edit_rpc,
       to_regprocedure('public.save_free_cell(jsonb,text,text,text)') as old_free_rpc;
select status, count(*)
from public.pending_cell_orders
group by status order by status;
```

## 公開順序と適用後

1. 既存のメンテナンス運用で新規受付を止める。`orders` モードなら既存の決済の確認、Webhook、復旧処理は継続できる。既存注文、仮押さえ、未解決の決済を把握する。
2. SQL Editor で [202611160001_cell_editing.sql](supabase/migrations/202611160001_cell_editing.sql) をファイル全体で1回実行する。追加は `private.board_slots.slot_id`、`private.cell_editors`、編集RPC、無料保存・決済予約・空き状況RPCの更新。トランザクションのコミット後に PostgREST がスキーマを再読込する。
3. 下記の SQL と空き状況APIを確認して候補をデプロイする。旧アプリは4引数の無料保存RPC、候補は5引数のRPCを使う。SQLとアプリを切り替える間は新規受付を閉じる。
4. 既存注文の状態確認とWebhookが動作することを確認する。管理下で受付を再開し、画像付き無料投稿、別ブラウザーの編集競合、フォームを閉じた後の解除、決済への切り替えとキャンセルを確認する。決済完了の新規試験はテスト環境で行う。任意のエラー時は再度受付を閉じる。

```sql
select count(*) as slots, count(distinct slot_id) as unique_slot_ids
from private.board_slots;
select to_regprocedure('public.save_free_cell(jsonb,text,text,text)') is null as old_free_removed,
       to_regprocedure('public.save_free_cell(jsonb,text,text,text,text)') is not null as new_free_present;
select has_function_privilege('anon','public.edit_cell(uuid,text,uuid,boolean)','execute') as anon_can_edit,
       has_function_privilege('authenticated','public.edit_cell(uuid,text,uuid,boolean)','execute') as authenticated_can_edit,
       has_function_privilege('service_role','public.edit_cell(uuid,text,uuid,boolean)','execute') as service_can_edit;
select jsonb_array_length(snapshot->'slots') as slots,
       jsonb_array_length(snapshot->'cells') as cells,
       jsonb_array_length(snapshot->'holds') as holds,
       jsonb_array_length(snapshot->'editors') as editors
from (select public.board_availability() as snapshot) b;
```

期待値はスロットとユニークUUIDが1,024件。RPC権限は順に false、false、true。空き状況APIは座標と期限、スロットUUIDを返す。ブラウザーの開発者ツールで注文ID、所有者ハッシュ、トークン、投稿内容が含まれないことを確認する。

## 復旧

- SQL がコミット前に失敗した場合はトランザクションを終了し、適用前の確認クエリで残存差分を点検する。原因を特定するまで新規受付を停止する。
- コミット後に候補を戻す場合は、新規受付を停止し、[rollback_cell_editing.sql](supabase/rollback_cell_editing.sql) を実行してから直前アプリに戻す。復旧SQLは旧RPCを復元し、編集優先権と追加したスロットUUIDを取り除く。既存の投稿、画像、注文、決済仮押さえを維持する。
- 復旧後は4引数の無料保存RPCと空き状況APIを確認する。Stripe と DB の注文・仮押さえを照合し、既存の再開・キャンセル処理で対応する。手動で仮押さえや注文を削除しない。確認が済んだら新規受付を再開する。

## 検証環境

- 既存の検証用 Supabase は REST スキーマに動画関連の項目が存在したため、メタデータの読み取りに限った。書き込みの検証は、既存の予約スキーマと必要なSQLを組み立てたメモリ内PGliteで行った。
- テストは `node --test tests/*.test.cjs`。DBテストが参照するPGliteの配置は [既存の予約手順](supabase/CELL_RESERVATIONS.md) を参照。時刻を注入したレンダリングテストで投稿から1時間の直前と境界、残り1時間の通常・プレミアム両方のクラスを確認する。
- 候補の画像アップロードと無料投稿ハンドラーを実行し、合成PNGの受付と画像行の保存を確認した。Storage はローカルのメモリアダプターを使用した。編集競合の409、編集優先権から決済仮押さえへの切り替え、Stripeテストセッションの実キャンセルとDB仮押さえの解除を、候補のハンドラーと同じ隔離DBで確認した。決済確定SQLと二重確定は合成セッションで確認した。
- Chromium で時刻を進め、1時間前後の緑枠をスクリーンショットで目視した。虹枠の回転停止と3秒周期・不透明度は計算済みスタイルとキーフレームで確認した。PCのホイールズーム、ドラッグ、セル選択もブラウザーで確認した。
- 通常の `npm run build` はビルド専用ダミーを子プロセスに渡して成功。Next.js 16.4.3 はビルド時にセキュリティ更新の警告を出した。依存関係の更新はこの差分に含めていない。

## 公開前に残る確認

- Stripe のホスト型 Checkout でプレミアム購入を完了し、決済結果とWebhook配送、DBへの反映を確認する。今回、テストセッションの作成には成功したが、カード入力欄が表示されず、hCaptcha へのリクエスト中断が記録された。
- 動画 SQL 未適用の実 Supabase で、PostgREST のRPC認識、画像のStorageへの保存と読み出し、複数DB接続での同時競合を確認する。ローカルDBでは画像StorageとSupabaseクライアントの接続をアダプターで置き換え、SQLは単一DB接続で実行した。
- 虹枠回転停止と明滅について、動きそのものの目視確認は未実施。実際の通信断を伴うブラウザー間テストも未実施。DBの期限超過とクライアントの延長停止は自動テストで再現した。
