# 公開候補確定 — 2026-11-08 JST

判定: **ローカルの公開候補は確定。公開実行は未実施。** 最新取得 origin/main `8ea6b99ce2a7050c165cad4aef055c1448bbe5e5` を土台に、残りセル数・仮押さえ・PC盤面修正と既存メンテナンス制御を統合した。コミット・push・デプロイ・本番SQL・本番設定変更は行っていない。

候補は `review-artifacts/release-20261108/candidate/`。元作業ツリーは維持し、採用前ソースは同階層の `preserved-source/` に退避した。秘密設定は退避・表示・変更していない。確定ファイルは同階層の `manifest.json`、全ファイルとmainとの差分は `FILES.md`。候補はコミットではなく、mainを展開した独立したソースツリーである。

## 対象と除外

manifestに記載したファイルだけが公開レビュー対象。app/lib/publicと通常のpackage/lock/configが製品配信対象。tests/scripts/SQL/手順書はレビュー・運用ソースであり、ブラウザ資産として配信しない。全フォルダの一括addやreview-artifacts全体のアップロードは禁止。

`.env*`、ローカル専用設定、`.vscode`、秘密値・証明書、ログ・trace、実データ、実DBスキーマ取得記録、`supabase/test-only/`、`.local-*`、`.maintenance-*`、退避コピー、node_modules、.nextは対象外。候補のnode_modulesは既存依存への検証用junctionで、公開ファイルではない。build成果物にはダミーの公開Supabase値を使用したので、この検証成果物を本番配信しない。本番配信時は既存本番環境で通常ビルドする。

既存mainの全ファイルを起点にしたため、期限切れセルの扱い・cell-reuse回帰も保持した。maintenanceはAPI先頭のgateだけを統合し、元製品コードとの他の差分がないことを確認した。admin/comment回帰のVMには既存メンテナンス用モックを採用し、gate自体は別の実装テストとHTTP試験で検証した。

## 最終候補の検証

| 確認 | 結果 |
|---|---|
| `node --test tests/*.test.cjs`（候補内） | **170成功 / 失敗0 / skip0** |
| 通常 `npm.cmd run build`（候補内） | **終了コード0、Turbopack・TypeScript・16ページ生成成功** |
| 最終SQL直前→migration→直後（メモリ内fixtureのみ） | **成功、台帳1024行・service専用RPC 7本を確認** |
| `node scripts/smoke-maintenance.cjs` | **localhostでall/ordersともHTTP gate成功** |

通常ビルドは設定・フォント・エンジンの置換なし。初回の外部フォント通信制限は解消して同じ通常コマンドが成功した。親に別lockfileがあるという検証配置由来の警告は残るが、ビルド失敗ではない。候補内にenvファイルはなく、秘密値を読まず、公開クライアントに必要な `.invalid` URLとダミー値のみを子環境へ渡した。本番DB/Stripeには接続していない。

実DBスキーマ記録・test-only SQLに依存する3本（test-bootstrap-db、reservation-sql-editor-db、write-bypass-inspection-sql）は調査用資材とともに候補から除外した。これらをskipして170成功に数えてはいない。最初の梱包試験でその依存欠落とVMモック不足を検出し、上記の対象整理・既存モック統合後に最終候補全件を再実行した。既存の製品回帰は削除していない。

ユーザー確認済み: 盤面操作・中央配置、画像付きテスト決済・Webhook確定、テストDB複数接続競合、anonおよび実authenticatedによるREST/RPC/Storage書込み拒否。rls_auto_enableはevent_triggerであり通常RPCではない。過去7件はすべて開発者テスト注文でセル再利用可能。**これらは解決済みで、追加調査・返金・注文更新・権限再検証を公開条件にしない。**

## 公開先DBへ適用するSQL

今回の変更SQLは **`migrations/202610300002_cell_reservations.sql` の1本だけ**。確定内容のSHA-256はmanifest参照。自動migration一括適用は使用しない。

直前: `inspect_cell_reservations_preflight.sql`（読み取りのみ）。有効重複/範囲外0、台帳とreservation_version列が未作成、UTC timestamp-without-zone型、consume_posting_attemptが存在、新7 RPCが未作成であること。台帳・列・新RPCが既にあれば**再適用せず停止**し、適用履歴との一致を確認する。結果に実データを追記して公開しない。

適用: 管理セッションで `SET lock_timeout = '5s'; SET statement_timeout = '120s';` を指定し、上記migrationをBEGIN/COMMIT込みで一度だけ実行する。終了後は `RESET lock_timeout; RESET statement_timeout;`。SQL内の型・座標整合性ガードに失敗したら中止する。エラーはROLLBACKを確認、COMMIT結果不明はオブジェクトを確認してから判断し、盲目的に再実行しない。

直後: `inspect_cell_reservations_postflight.sql`、続いて `inspect_cells_write_lockdown.sql`（双方読み取りのみ）。台帳1024行、有効セル一致、RLS/trigger有効、anon/authenticatedの台帳・注文への表/列アクセス拒否、新RPCちょうど7行・service_role専用・definer・管理owner・空search_path。lockdownは公開SELECTとservice_role CRUDが維持され書込み拒否が崩れていないことを確認する。これは移行直後の差分確認で、解決済み権限調査のやり直しではない。

`close_browser_cell_writes.sql` と既存の `202610290001`〜`202610300001` は適用済み資材として保持するだけで、**再実行しない**。test-only SQL、旧注文調査SQLも実行対象外。注文の削除・更新・返金は手順に含まない。

## 公開実行時の順序（今回は実施しない）

1. 本番DBの復元可能なバックアップと現在の配信版を確保する。既存本番のWebhook endpointがenabled、正しいURL、snapshot形式でcompleted/async_payment_succeeded/expiredを購読していることを読み取り確認する。秘密値Revealや購読変更は不要。
2. 本候補を `APPICEL_MAINTENANCE_MODE=all` で配信し、全インスタンス切替と旧リクエストのdrainを確認する。新規投稿・決済・画像・削除・コメント・PV・Webhook・payment-result・checkout-statusのGET/POSTは503になる。公開board-availabilityは読取り経路。設定変更に再配信が必要な基盤では各段階で再配信し、全インスタンスの反映を待つ。
3. 全体停止が有効な状態で、上記直前SQL → migration1本 → 直後SQLを実行する。新しい実利用注文がこの準備後に発生している場合だけ、その新規分の未完了決済を確認する。解決済み旧7件は調べ直さない。
4. `orders` に切り替え、全インスタンス反映後、Webhook・payment-result・checkout-statusの自然な処理再開を監視する。この段階はGETの確定やstatus POSTの取消/再開によるDB/Stripe変更を許可する。一般の新規受付は停止を維持する。 現行コードの `orders` は既存動画・サムネイル・公開文章の翻訳・PV記録も継続する（`MAINTENANCE_VIEWING.md` 参照）。PV/翻訳キャッシュ等のDB更新が続くため、DB全書込み停止として扱わない。Stripe配送503からの自然再送を確認し、手動再送や追加テスト決済は自動実行しない。
5. 台帳・盤面・残数が整合し、配送/決済に異常がなければ `normal` へ切り替える。新規受付再開後、409/429/503、hold期限、残数、Webhook未反映paid・返金失敗を監視する。旧タブには更新を案内する。

`all` は受付時のgateであり、開始済み処理の強制中断ではない。旧workerが残った状態でDBを変更しない。既存Hosted Checkoutもgateだけでは停止しない。今回のローカルHTTP成功は、本番基盤での切替・drain完了の代替ではない。

失敗時: COMMIT前ならROLLBACKを確認し停止維持。COMMIT後はDBを残し、この候補互換のコードで修復する。旧mainを戻して新規受付を再開しない。新注文発生後に台帳DROP・権限開放・status手編集・一括削除で戻さない。DB復元が必要なら復元時点以後のStripe/Storage差分を扱う別の復旧判断が必要。

## 本当に残る未確認項目

- 実行前: 本番のバックアップ/復元手段、既存Webhook購読の読み取り確認、本番基盤でall反映・旧worker drainを確認できること。
- SQL直前/直後: 対象プロジェクトの同定と上記preflight/postflight。現在の実DB結果をローカル成功から推定しない。
- 再開前: 本番全インスタンス反映、orders段階の自然配送と台帳/表示の整合。

3DS等の追加ケース調査・実機試験の拡大は今回の公開候補確定条件に追加しない。

**次にユーザーが行う操作は1つ:** この手順書とFILES.mdを確認し、候補を公開実行の対象として承認する。今はSQLを実行しない。
