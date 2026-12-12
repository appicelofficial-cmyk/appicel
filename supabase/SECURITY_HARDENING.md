# セキュリティ修正 — 2026-12-13

## 実装内容

- 投稿者削除API: 15分間にIP別5回・セル別10回。DBの共有カウンターとロックで複数インスタンスを制限する。試行は成功・失敗を問わず数え、429とRetry-Afterを返す。DB障害・不正な制限応答では削除を実行しない。
- 削除リクエスト: 同一Origin、UUID、文字列と長さを検証。本文はContent-Lengthに依存せず4KBまで。存在しない削除認証と誤ったパスワードの応答を統一し、内部エラー本文を公開しない。
- 新規の削除パスワード: 任意設定を維持し、設定する場合は12〜128文字。salt付きscrypt（N=32768, r=8, p=3、32バイト）とバージョン付き形式を使用。既存投稿・開始済み決済の旧SHA-256は削除時に引き続き検証できる。既存利用者にパスワード変更を要求しない。
- PV: 本番で欠けていた記録RPCを追加し、既存のPV履歴を保持。匿名・authenticatedの直接書き込みを剥奪。IPまたは閲覧者IDで1時間の重複を抑え、UTC/JSTで同じ判定となる。Vercelの上書きする接続元だけを信頼し、IPv4相当のIPv6も同一に扱う。
- 画像: 新規アップロードはサーバーでデコード・向き補正・再エンコードし、EXIF/XMPを除く。元画像とトリミング画像のどちらも共通APIを通る。複数ページ画像は静止画像として誤保存せず拒否する。既存保存画像の再処理は行っていない。
- 管理ログアウト: 署名CookieのSHA-256だけをDBの失効表に保存し、コピー済みCookieも拒否。全管理API、旧削除API、MFA設定API、状態確認が失効状態を参照する。別のログインは維持。失効できなければ503を返し、画面に失敗を表示する。現在のMFA秘密・復旧コードは変更しない。
- 保護ヘッダー: 全経路でframe-ancestors 'none'、X-Frame-Options DENY、nosniff、Referrer-Policy、Permissions-Policy。管理ページはno-referrer/noindex。CSPは埋め込み等を制限するもので、script-srcによる全面的なXSS対策を追加したとの意味ではない。
- DB権限: 公開に必要な5テーブルのSELECTだけを維持。削除認証・注文・内部ログ等の不要な匿名権限と、TRUNCATE/TRIGGER/REFERENCES等を剥奪する。サービス経由の投稿・決済・照合・削除を維持する。
- 開発依存関係: TypeScript ESLint系列とminimatch等を互換範囲で更新。npm auditは公開用・開発用を含め0件。

パスワード保存のパラメーターは [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) の省メモリ構成に合わせている。

## 検証結果

- `node --test tests/*.test.cjs`: 252件成功、失敗・skipなし。SQLはPGliteの端末内DBのみ。新旧削除認証、新規保存、同時試行、期間経過、PV履歴保持と直接書き込み拒否、画像の向きとEXIF除去、コピーCookieの失効を含む。
- 一括SQLを2回実行し、読み取り確認SQLが期待値を返すことも試験済み。MFAの既存状態は保持される。
- Windowsの補助ツール試験は、PowerShell 5.1が正しいACLモジュールを読み込むよう、試験プロセスのPSModulePathをWindowsPowerShell用に指定した。OSの永続設定は変えていない。
- `npm run build`: 成功、型検査成功。仮の公開接続先でビルドし、本番秘密値は使っていない。
- 新設のTSファイル・削除API・Next設定のESLint、確認スクリプトの構文検査: 成功。
- 実Chrome 390px/1440px: 二段階認証の登録・通常ログイン・復旧コード・再利用拒否・ログアウト・設定変更による失効を端末内DBとダミー認証情報で確認。ページ例外0。実ページ応答の保護ヘッダーも確認した。
- 監査・試験・ビルドの詳細はローカルの `review-artifacts/security-fixes-*` と `review-artifacts/support-mfa/evidence.json`。本番へパスワード総当たり、投稿、決済、セル削除は行っていない。

## DB適用順序

1. 固定検証プロジェクト **appicel-test / axvkqoehexqjfwapnfwt** のSQL Editorへ `SECURITY_HARDENING_APPLY.sql` の全文を貼り付けて実行する。4本の追加SQLを1トランザクションにまとめている。既存投稿・決済・PV履歴・MFA秘密は削除も書き換えもしない。
2. `SECURITY_HARDENING_VERIFY.sql` を実行し、保護項目がすべてtrueであることを確認する。`mfa_enabled` は導入前の状態を示すため、認証アプリ未登録の検証環境ではfalseでよい。`pv_rows` は既存PV件数。
3. 次のコマンドでテストDBのRPC存在・匿名実行拒否・公開SELECT維持・内部テーブル参照拒否を読み取りと不正入力だけで確認する。認証情報・顧客データは表示しない。

```powershell
node scripts/verify-security-schema.cjs 'C:\Users\81709\OneDrive\Desktop\appicel\.local-stripe-sandbox\settings.json'
```

4. MFA登録後の状態を含む新しい本番バックアップを取得・照合する。従来の非表示入力方式を使い、パスワードをチャットやコマンド引数へ入れない。既存のバックアップ手順は `C:\Users\81709\OneDrive\Desktop\appicel\supabase\PRODUCTION_MANUAL_BACKUP.md`。復元試験とStorage実体のバックアップは別扱い。復元が必要ならバックアップ後の注文をStripeと照合する。
5. 本番 **vrtykwkzihmrqfgucewr** へ、検証済みと同じ一括SQLを適用して確認SQLを実行する。本番では現在有効なMFAがtrueのままであることを確認する。
6. 次の読み取りチェックを行った後に、セキュリティ修正版アプリを配信する。先にアプリを配信すると、新しいRPCがない場合に削除や管理認証が安全側で停止する。

```powershell
node scripts/verify-security-schema.cjs --production 'C:\Users\81709\OneDrive\Desktop\appicel\.env.local'
```

7. 公開2ドメインの保護ヘッダー、1024スロットと公開API、未認証の管理API拒否、本人によるMFAログインとログアウトを確認する。確認のための本番投稿・決済・セル削除はしない。旧デプロイ固有ホストの認証保護も維持する。

一括適用SQLのSHA-256（LF版）:
`dfe82617f1d8860df0220e05b37ea495a8bdd36c78a878ed97caba76332b0a8b`

## ロールバック時の注意

匿名の直接書き込み権限を戻さない。既存MFA状態・復旧コードを消さない。修正版公開後にscrypt方式の新規投稿が発生した場合、旧方式だけを扱う版へ戻すと、その投稿の自己削除ができなくなる。復旧するアプリも新旧パスワード検証とセッション失効を保持した版とする。

## 現在の適用状況

ローカル実装・端末内DB・実ブラウザ検証まで完了。ユーザーが検証用Supabaseへの一括SQL適用成功を報告し、API経由の反映確認に合格した。本番への追加SQL適用、GitHubへのpush、Vercel配信はまだ行っていない。

### 検証用Supabaseの適用後確認

2026-12-13、固定検証プロジェクト `axvkqoehexqjfwapnfwt` で追加4RPCの存在、4RPCすべての匿名実行拒否（42501）、公開5テーブルの参照、内部3テーブルの参照拒否（42501）、管理者権限でのセッション状態判定を確認した。実際の認証Cookie・投稿・注文・決済は使わず、変更していない。結果は `review-artifacts/security-hardening-test/schema-evidence.json`。

旧 `image_upload_logs` は検証環境のサービス用スキーマ定義に存在せず、匿名参照も404/PGRST205だった。このテーブルは追加SQLでも存在する場合だけ権限を剥奪する設計で、初回の確認スクリプトがこの環境差を想定していなかった。任意の旧テーブルがない場合にだけ許容するようスクリプトを修正し、必須テーブルの欠落や内部データ参照の許可は引き続き失敗させる2件の回帰試験に合格した。修正後、検証環境の全APIチェックに合格した。

SQL Editor画面で検証プロジェクトと適用成功表示を確認した。読み取り確認用に新しいクエリを開いたが、自動入力が反映されず、確認SQLは実行していない。テーブルのINSERT/UPDATE/DELETE/TRUNCATE等の実効権限とRLSの最終確認は、`SECURITY_HARDENING_VERIFY.sql` の結果待ち。画面上のクエリによるDB更新は行っていない。この確認後、新しい本番バックアップへ進む。

### 本人による確認SQLの結果

続けてユーザーが確認SQLの1行を共有した。`deletion_limit_present`、`pv_rpc_present`、`session_check_present`、`logout_revoke_present`、`rpc_browser_denied`、`rpc_service_allowed`、`public_table_writes_denied`、`public_reads_preserved`、`private_reads_denied`、`private_rls_enabled` はすべてtrue。`mfa_enabled` はfalse、`pv_rows` は15。MFA未登録の固定検証環境ではfalseが期待値。本番MFAが無効という意味ではない。実効権限とRLSの確認に合格し、次は新しい本番バックアップの取得・検証へ進む。本番SQL・push・配信は引き続き未実施。

### 短いバックアップ開始コマンド

`scripts/backup-before-security.ps1` に従来の非表示入力手順を保存した。固定本番の既存バックアップ処理のSHA-256と、必要ツール・CAの存在を確認してから入力を求める。パスワードは標準入力パイプで渡し、コマンド引数・保存ファイル・ログへは入れない。ACL用の子プロセスにはWindows PowerShell標準モジュールだけを指定し、OSの永続設定は変更しない。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'C:\Users\81709\OneDrive\ドキュメント\ChatGPT\Appicel\appicel-mobile-video\scripts\backup-before-security.ps1'
```

確認文字列の入力待ちになってから `BACKUP vrtykwkzihmrqfgucewr` を入力し、次の非表示入力で本番DBパスワードを入れる。実行後は新しい完了マーカー、目録、SHA-256を照合する。`-CheckInput` は固定のダミー値だけで入力経路を検査し、DBへ接続しない。

### 本番適用直前バックアップの照合

2026-12-13、ユーザーの成功報告後に新しい取得物を読み取り検証した。完了は **2026-12-13 02:15:54 JST**（2026-12-12T17:15:54.514Z）。保存先識別子は `2026-12-12T17-15-18-110Z-15ce4c03`。

- 完了マーカーの本番プロジェクトID・固定ホスト・DB名が一致。
- 非空の `database.dump` と `roles.sql` のSHA-256が保存値と一致。
- PostgreSQL 17.11の `pg_restore --list` を再生成し、保存済み946行の目録とバイト単位で一致。MFA状態テーブルのTABLE DATAも目録に存在。
- エラーログ0バイト。保存先ACLは継承を無効化し、現在のWindowsユーザーだけに1件の許可ルール。
- 適用用一括SQLのLF版SHA-256は検証時と同じ `dfe82617f1d8860df0220e05b37ea495a8bdd36c78a878ed97caba76332b0a8b`。

結果は `review-artifacts/security-hardening-production/backup-evidence.json`。復元実行は未試験で、Storage画像・動画の実体は対象外。全DB復元が必要ならバックアップ以降の注文・決済をStripeと照合する。この照合ではDB接続・復元・本番SQL適用・push・配信を行っていない。

次は固定本番プロジェクト `vrtykwkzihmrqfgucewr` のSQL Editorへ、検証済みと同じ `SECURITY_HARDENING_APPLY.sql` 全文を適用する。その後、API確認と `SECURITY_HARDENING_VERIFY.sql` による実効権限確認を通してから修正版アプリを配信する。

### 本番SQL適用後のAPI確認

2026-12-13、ユーザーの本番SQL成功報告後に固定本番プロジェクト `vrtykwkzihmrqfgucewr` を読み取り確認した。追加4RPCが存在し、4個すべてで匿名実行が42501で拒否された。公開5テーブルの参照と、内部4テーブルの参照拒否も確認できた。本番には旧 `image_upload_logs` も存在し、参照が拒否されている。セッション状態判定RPCはサービス権限で正常に応答した。

二段階認証は引き続き有効、復旧コード残り10個、保留中の登録なし。秘密や復旧コードを表示・復号・消費していない。公開2ドメインの盤面APIはそれぞれ200/no-store、1024件の一意なスロットを返した。結果は `review-artifacts/security-hardening-production/schema-evidence.json`、`mfa-preserved.json`、`post-sql-public-board.json`。

実効権限とRLSの最終確認は、本番での `SECURITY_HARDENING_VERIFY.sql` の結果待ち。上記の確認で本番データ更新・認証変更・push・配信はしていない。確認SQLが期待値になってから修正版アプリを配信する。

### 本番の実効権限確認

続けてユーザーが本番の確認SQL結果を共有した。追加4処理の存在、匿名・authenticatedのRPC拒否、サービス権限のRPC許可、公開テーブルの書き込み権限剥奪、公開SELECT維持、内部SELECT拒否、privateのRLSはすべてtrue。`mfa_enabled` もtrue、`pv_rows` は0だった。検証環境と本番の確認、直前バックアップの照合がそろい、修正版アプリの配信条件を満たした。

配信前のGitHub mainは `bcc879dcb36dc7a98d3bc8938399818c0ce2cefa` と一致し、公開用作業コピーはその子孫で追跡ファイルの未保存変更なし。未公開のメニュー等を含む通常開発ブランチではなく、セキュリティ修正と記録だけを含む `release/support-monitor` から通常のfast-forward pushで配信する。

### セキュリティ修正版の本番配信

2026-12-13、`e5b53e95dc09ff965a0e764bb96f358837bdce4b` を通常のfast-forward pushでGitHub mainへ反映。GitHubのVercelステータスとProduction配信 `8499123574` がともにsuccess、配信対象コミットも一致した。詳細は `https://vercel.com/appicels-projects/appicel/Ei2QjgvsbbaFuaRbQ65eJ1264Znv`。

- 両公開ドメインの `/`、`/admin`、`/admin/security` で200。frame-ancestors、X-Frame-Options、nosniff、Referrer-Policy、Permissions-Policy、管理画面のnoindexを確認。
- 管理セッション応答は二段階認証必須。未認証の照合・問い合わせ・セル・監視・MFA・旧削除APIの7経路はすべて401。support APIの応答はno-store。
- 投稿者削除APIは異なるOriginで403、不足した入力で400/no-store。DB照会前に拒否されるリクエストだけを用い、本物のセルID・パスワードによる試行や削除はしていない。
- 空き状況APIは両ドメインとも200/no-store。1024件の全座標と一意なスロットUUID、10件のJS/CSSアセット参照が両ドメインで一致。所有者Cookieなしの決済状況GETは200/none。
- 実Chromeで両ドメインの390px/1440pxを確認。各1024セルを表示し、一般向けページに管理画面リンクなし。MFAログインフォームを表示、ページ例外0件。ブラウザによる更新リクエストは0件で、認証情報は入力していない。
- 新しいデプロイ固有ホストの管理セッションAPIは、未認証でVercel SSOへ302。配信保護が維持されている。

結果は `review-artifacts/security-hardening-production/deployment-status.json`、`deployment-evidence.json`、`browser-evidence.json`。続いて本人が管理画面のログイン・一覧表示・ログアウトまで正常と報告した。実際の本人セッションをエージェントが取得・コピーして確認したものではない。確認用の本番投稿・決済・セル削除は行っていない。

### 既存画像の追加確認

新規アップロードだけでなく以前の保存物も調査した。Storageの144オブジェクト（計136,118,726バイト）のうち143件はメタデータを読み取れた。残り1件は0バイトの `.emptyFolderPlaceholder` で、画像ではない。EXIFを持つ画像は30件、うち6件は向き補正が必要。XMP/IPTCは検出されなかった。EXIFの存在だけでGPS情報や位置情報の漏洩を確認したという意味ではなく、撮影情報の値も表示・記録していない。Storageオブジェクトは変更していない。

当初は原本を非公開に退避して再エンコードする保守ツールを用意したが、原本退避は自動承認審査によりプロセス起動前に拒否された。理由は、本番の実画像内容30件のローカル永続コピーについて、保存先・保持期間・保護方法を明示した承認が必要というもの。原本や変換候補は保存しておらず、本番画像の上書きもしていない。拒否を迂回する処理は行っていない。

その後、本人が「既存画像は今まで本人がテスト用に投稿した画像のみで、すぐに削除してよい」と明示した。この新しい指示に従い、原本退避と再エンコードを取りやめ、既存のテスト画像を削除した。不要になった再エンコード用の保守ツールとダミー試験は撤去した。

### 本人の許可による既存テスト画像の削除

2026-12-13 **02:50:09 JST**、固定本番プロジェクト `vrtykwkzihmrqfgucewr` の `cell-images` バケットから既存の画像143件（136,118,726バイト）を削除した。対象は前回調査時点から存在したファイルに固定し、件数・サイズ・オブジェクトID・更新日時を再照合した。新しいアップロードを誤って含めない条件を付け、削除前の公開中セルが0件であることも確認した。

- Storage APIの削除応答143件と再一覧で対象の消失を確認。残り画像0件、0バイトの空フォルダー用マーカー1件のみ。
- 古い公開画像URL143件もすべてオブジェクト未存在の応答となり、取得できる画像は0件だった。
- 原本のローカルコピーや変換候補は作成していない。投稿・画像参照・注文・決済のDB行は変更していない。
- 両公開ドメインは200、盤面1024スロット・公開中セル0件、二段階認証必須の状態を維持。

結果は `review-artifacts/security-hardening-production/test-image-deletion-plan.json`、`test-image-deletion-request.json`、`test-image-deletion-completed.json`、`test-image-deletion-public-verification.json`。既存画像の撮影情報に関する残作業は、本人が許可したテスト画像削除で解消した。新規アップロードの撮影情報除去は公開済みの修正版で継続する。画像整理に伴う追加push・再デプロイは行っていない。
