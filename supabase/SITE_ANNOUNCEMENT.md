# 管理画面からのお知らせ編集

状態：実装・ローカル検証済み。2026-12-15、ユーザーのSQL実行報告後にappicel-testの実接続確認も完了。本番へのSQL適用と配信は未実施。

管理アプリの「お知らせ」タブで本文を入力し、「サイトに表示する」を選んで「保存して反映」を押す。チェックを外して保存すると非表示になり、本文は残る。本文は全言語で原文を表示する。300文字（Unicodeの文字のまとまり）・UTF-8で4000bytes以内。

保存後の再デプロイは不要。公開中のページは約60秒間隔とフォーカス復帰時に取得し直す。取得中断/失敗時は最後に取得できた表示を保つ。初回取得できない場合は空のスペースを保つ。公開用APIは公開中の文章だけを返し、下書き・履歴は返さない。

最新10件の履歴から編集欄へ戻せる。履歴の選択だけでは公開されず、保存が必要。違う画面で先に更新されていた場合は409で停止し、入力を残す。「最新の内容を読み直す」は未保存入力を破棄する前に確認する。タブ移動では編集内容を保持し、画面を離れる際には未保存の案内を出す。ログアウト/セッション失効では管理内容を消す。

## テスト用DBへの追加

接続先は appicel-test（axvkqoehexqjfwapnfwt）。SQL Editorで INSTALL_SITE_ANNOUNCEMENT.sql の全文を一度実行する。適用と確認を一括で行うファイルで、内容は migrations/202612150001_site_announcement.sql と inspect_site_announcement.sql を合わせたもの。7つの確認項目がtrue、初期状態はcurrent_version=0、currently_enabled=falseが期待値。本文/資格情報は検査SQLの結果に含めない。

SQLはprivateの新規テーブル2つとservice_role専用RPC3つを追加する。RLSを明示的に有効にし、anon/authenticatedにはRPC実行を許可しない。service_roleもテーブルの直接アクセスを持たず、サーバーからRPCを使う。既存の投稿/決済/MFAのテーブルや関数は変更しない。

テスト用で表示/編集/非表示を確認した後、本番へのSQL適用は最新バックアップを取得・検証してから行う。本番プロジェクトIDはvrtykwkzihmrqfgucewr。SQL適用後の検査が通るまで本番アプリの配信は行わない。保存先がない状態でアプリだけ配信した場合、お知らせは取得できず空欄となり、管理側は接続/SQLの確認案内になる。

## セキュリティ

管理APIのGET/POSTは毎回、既存の管理者セッション・MFA・ログアウト失効を確認する。POSTは同一Originと16KBの入力上限を確認する。表示はReactの通常の文字列表示で、HTMLやスクリプトは実行しない。公開APIはno-store、管理APIはno-store/private。お知らせはメンテナンスの案内にも使うため、投稿の受付停止中でも読める。

DB接続・SQL適用に必要な認証情報は、この実装やログに保存しない。

## 検証記録（2026-12-15）

全274テストが成功（スキップ0）。本番用ビルドと追加コードのESLintが成功。PGlite上で実際の適用用SQL全文を実行し、7つの確認項目がtrue、初期version0/非表示を確認。RLSと直接アクセス禁止、service専用RPC、表示/非表示、下書き保持、同一内容の再保存、競合拒否、履歴上限、容量制限を確認した。追加SQLは適用時にPostgRESTのスキーマ再読み込みも通知する。

390px/1440pxの実Chromeで編集・保存・公開・非表示・履歴の編集欄への読込・競合/失敗時の入力保持・タブ移動・セッション失効・HTMLの文字列表示を確認。一般画面の更新、通信失敗中の最後の表示保持も試験データで確認した。管理アプリの既存の削除確認・別パスワード・ログアウト・キャッシュ非保存と、公開画面の320/390/430/1440pxのモーダル/サムネイル/18言語の凡例/お知らせスクロール/静止表示も回帰確認。画面例外0件。

新しい変更はローカルの開発版に保存。appicel-testへのSQL適用、本番SQL、push、デプロイは行っていない。テスト用DBへの追加後、実接続での確認を行う。証跡は分離チェックアウトの review-artifacts/admin-announcement/evidence.json、test-results-admin-announcement-all.txt、build-results-admin-announcement.txt、browser-announcement-admin-regression.txt、browser-announcement-public-regression.txt。

## テスト用SQL適用後の実接続確認（2026-12-15）

固定テスト用プロジェクト axvkqoehexqjfwapnfwt でRPC3件を確認。初期状態はversion=0、enabled=false、履歴0件。service_roleで公開用/管理用の取得に成功し、公開用は表示設定に一致するmessageだけを返す。匿名によるRPC3件の実行は401/42501で拒否。privateスキーマはData APIで非公開（406/PGRST106）。これはData APIでの公開範囲と実行権限の確認であり、DB内部のRLS/全権限を再取得した検査ではない。内部検査用SQLは適用ファイル末尾に含めている。

PC localhost:3240 とスマホ 192.168.0.253:3241 の公開APIが200/no-store、未ログインでの管理GETと保存POSTが各401であることを実接続で確認。検査前後でversion・本文・表示設定・履歴件数が変わっていないことを確認した。有効な保存要求0件、本番接続0件。本文・資格情報・RPC応答本文は表示/保存していない。

証跡：review-artifacts/site-announcement-live/schema-evidence.json。再確認用：scripts/verify-site-announcement-live.cjs に既存テスト設定ファイルのパスを渡す。次は所有者がローカル管理画面の「お知らせ」で保存・表示/非表示を確認する段階。
