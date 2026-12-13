# 問い合わせ照合と表示監視

2026-12-10作成。導入後の注文履歴と外部からの表示確認を保存し、`/support` でStripeの決済・返金と照合する。返金・掲載変更を実行する画面ではない。

## 稼働状況（2026-12-11）

本番監視の接続情報3項目をユーザーがGitHub Secretsへ登録し、Repository Variable `APPICEL_DISPLAY_MONITOR_ENABLED` = `1` を設定したことをAPIで確認した。初回の手動実行 [48575059557](https://github.com/appicelofficial-cmyk/appicel/actions/runs/48575059557) は成功。対象コミットは `d728dc9add90d16ebde430ff813b21acc2f44bed`。監視工程・暗号化キャッシュ保存を含む全工程が成功している。

実行ログの集計は `samples:1, failed:0, unknown:0, manifestAvailable:true, pendingBatches:0, flushed:1`。初回はサイト全体1件が対象で、掲載期間内の有料投稿の個別配信確認はこの実行の対象にない。認証済みの設定確認APIでも、本番を対象に監視設定済み、観測時刻 **2026-12-11 00:02:23.183 JST**、DB受信時刻 **00:02:23.688 JST** と一致した。APIの読み取り専用表示で確認し、ログインパスワード・監視トークン・顧客情報は取得・表示していない。

GitHubの定期実行設定は有効。確認時点で実測した成功は初回手動実行であり、定期実行イベントの成功履歴はまだ確認していない。以降の5分間隔は目安で、監視の空白は「判断できない時間」として扱う。発行画面を閉じてもGitHubが独立して監視する。発行以前の表示状況は遡って記録しない。

## 顧客から受け取る情報と確認方法

管理画面にログインすると、上部の「問い合わせ・返金対応の手順」から受付・検索・決済/掲載確認・障害記録・返金履歴・判断・保存/Stripe対応の7手順と判断の目安をいつでも開ける。手順の開閉では検索入力や照合結果を保持する。印刷時には案内を除外する。

2026-12-11、コミット `4cff8eb8cc7539b5f77ef2facdc3da2dfb5e84b5` をmainへ反映し、Vercelのsuccessを確認した（詳細 https://vercel.com/appicels-projects/appicel/4rJBDtFaNz5gTAY3cKp1zssWAhVK ）。ビルド、メールなしID照合を含む3テスト、390px/1440pxの実ブラウザ確認が成功。認証済みの本番管理画面でも手順を展開し、7手順・判断表・Google Pay等の照合案内の表示を確認した。顧客検索・決済・返金・DB変更は実行していない。

Google Payなどでも、決済と注文の紐付けは `client_reference_id` と `metadata.orderId` によって行い、メールを照合キーの必須条件としていない。Stripeにメールがあればそのメールで検索し、メールがない/不明ならStripeのpi_決済ID・cs_セッションID・Appicel注文番号で検索する。すべて不明な場合、Stripeで日時・金額から候補を探して領収書や投稿タイトル等と照合する。ウォレットの取引番号をそのままStripe IDとして使えるとは限らず、日時・金額だけで本人と断定しない。Google Payの実決済は今回行っておらず、メールがnullのセッションで3種類のID検索と照合が成功することをローカルテストで確認した。Stripe公式資料： https://docs.stripe.com/google-pay?platform=web 、 https://docs.stripe.com/api/checkout/sessions/object 。

問い合わせメールには、決済に使用したメールアドレス、決済した日、金額、投稿タイトル、表示されなかったおおよその日時を記載してもらう。決済IDや領収書、画像があれば任意で添付してもらう。カード番号・CVC・パスワードは受け取らない。

管理者は `/support` にログインし、メールと決済日で検索する（日本時間の前後1日も検索）。金額で絞れる。決済ID・セッションID・Appicel注文番号でも検索可能。Stripeの注文メタデータとAppicelの注文番号を照合し、掲載開始・終了、現在の投稿、監視区間、返金成功・保留を一画面で確認する。検索結果が上限に達したときは決済IDで再確認する。

Stripeの「支払い済み」とAppicelの「掲載確定」は別に表示する。返金成功も保留もStripeから都度読み取り、カード明細への反映済みとは断定しない。印刷から照合結果をPDF保存できる。返金参考額は観測した障害時間を掲載期間で按分・1円未満切り上げ・決済額上限とするが、既返金分は控除前。監視記録・顧客申告・運営側の削除理由を確認して判断し、実際の返金はStripeで別途行う。

## 記録する範囲

- 新しいSQLは注文と掲載期間の履歴を非公開テーブルに保存する。投稿や元の注文が削除された後も履歴を保持する。既存注文は導入時点で残っている情報だけを取り込む。すでに削除された投稿の過去の掲載状況は復元しない。
- GitHub Actionsの独立したブラウザから、5分間隔を目安に本番トップページ、盤面API、実際の盤面の読み込み、対象投稿の座標・画像参照、画像配信、動画サムネイル・署名URL・MP4の配信経路を確認する。閲覧数を増やすPOSTは行わない。
- 動画・画像の通信は少量の先頭データと応答形式の検査。画像全体のデコードや動画全編の再生、全端末の見え方は保証しない。ブラウザ内の画像は転送量削減のため代替画像に置き換え、実データ配信は別に検査する。
- 障害開始・復旧の正確な秒数ではなく、隣接する観測が最大10分以内の場合に、その間も状態が続いたと仮定して推計する。重複障害時間は二重計上しない。10分を超える空白、監視失敗、最後の観測以降は「記録がなく判断できない時間」とする。
- サイト全体の観測は毎回記録し、投稿別は状態変化または空白後の再確認を記録する。1024投稿が健康なだけで毎回1024行を増やす構成ではない。
- サイトDBが停止した場合、GitHub側の待機記録を暗号化してキャッシュに残し、次回以降に再送する。同じ観測IDの再送は重複登録しない。GitHubの実行・キャッシュ自体が失敗、削除、上限超過した場合は記録を保証できない。
- 監視開始前やGitHubの停止中に遡って表示時間を証明することはできない。投稿の削除は履歴に残るが、違反削除・利用者による削除・障害を理由だけで自動分類しない。

## 導入手順

1. 先に **appicel-test** のSQL Editorで `migrations/202612100001_support_monitoring.sql` 全文を実行し、成功を確認する。既存の決済RPCを置き換えず、注文の更新と同じトランザクションで履歴を追加するSQLなので、実DBでの確認を省略しない。
2. 検証用アプリの `/support` でログイン・既存テスト決済の照合を確認する。本番用のパスワード・メールアドレスを検証データとして使わない。
3. 本番を適用する直前に既存のバックアップ手順で復旧点を確保し、本番プロジェクト `vrtykwkzihmrqfgucewr` に同SQLを適用する。新SQLは一度だけ適用する。失敗したトランザクションは全体がロールバックされる。既存7件の開発由来注文は削除しない。
4. 対応アプリをデプロイする。本番環境変数 `SUPPORT_ADMIN_KEY` を設定すれば照合専用のログイン鍵になる。未設定なら既存 `ADMIN_DELETE_KEY` を利用する（16文字以上）。`SUPPORT_SESSION_SECRET` は任意の独立したサーバー用署名鍵。未設定時は既存のサーバー用DBキーから署名する。秘密値をチャット・ソース・引数に書かない。Vercelの変数変更後は再デプロイが必要。
5. 本番 `/support/setup` にログインし、接続先が **本番** と表示されることを確認して「監視専用の接続情報を発行」。発行画面で表示する3項目をGitHubリポジトリの **Settings → Secrets and variables → Actions → Secrets** に同名で登録する。
   - `APPICEL_MONITOR_SUPABASE_URL`
   - `APPICEL_MONITOR_ANON_KEY`
   - `APPICEL_MONITOR_WRITE_TOKEN`
   DB管理用の `service_role` キーやStripeキーをGitHub監視へ登録しない。監視専用トークンで許可するのは、最小限の監視対象一覧の取得と観測記録の追加のみ。顧客メール・決済・注文詳細を取得する権限はない。DBにはトークンのハッシュだけ保存する。
6. 同じActions設定の **Variables** に `APPICEL_DISPLAY_MONITOR_ENABLED` = `1` を登録する。ワークフローはmainに置く必要がある。Actionsの **Display monitor → Run workflow** で一度起動し、成功、`pendingBatches: 0`、管理画面の最終観測更新を確認してから監視開始とする。
7. 以後、問い合わせ時には最終観測が新しいことも確認する。10分以上古い場合は画面に警告が出る。5分は目安であり、厳密な定刻実行保証ではない。

GitHubの公開リポジトリの標準ランナーを使うため、新しい有料サービスは契約しない。ただしキャッシュ容量には制限があり、監視に伴うDB・Storageの通信量は既存サービスの使用量に含まれる。GitHubの定期実行は混雑等で遅延・欠落し、公開リポジトリで60日間活動がない場合は停止される仕様がある。GitHubのActions通知と管理画面の最終観測で実行状態を確認する。

- [GitHubの定期実行仕様](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
- [GitHub Actionsの料金](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

## 安全性・保管・停止

管理者セッションは有効1時間の署名付きHttpOnly Cookie。ログイン試行はDB共有でIPごと15分に5回まで。メール・決済番号はURLやlocalStorageに保存しない。非公開の履歴には購入者のメール・氏名・カード・投稿パスワード・所有者キーを保存しない。ログには件数と状態だけを出す。注文タイトルとメディア参照は掲載・照合のため保持する。

外部監視のキャッシュは専用トークンを元に暗号化する。トークン変更前に待機件数0を確認し、再発行後はGitHubのSecretも更新する。旧キーで暗号化した未送信記録は新キーでは読めない。90日より古い待機観測はDBが拒否するため、長期停止後は運営者が保管方法を判断する。自動で証拠を削除する保存期限は現時点では設定していない。行数・DB使用量は運用中に管理する。

停止する場合はRepository Variableを `0` にし、実行中ジョブの完了を待つ。問題のある履歴フックだけを止める場合は `rollback_support_monitoring.sql` を使用する。この復旧SQLは追加した2トリガーだけを外し、既存データと保存済みの証拠を保持する。アプリを旧版へ戻しても履歴表を削除しない。監視の停止自体は既存の投稿・決済・Webhookを停止しない。

## ローカル検証

`node --test tests/support-monitor-db.test.cjs tests/support-auth.test.cjs tests/support-cases.test.cjs tests/display-evidence.test.cjs tests/display-monitor-core.test.cjs`

ダミー接続先 `https://build.invalid` でビルドした後、`node scripts/verify-support.cjs` で実Chromeを使った390px/1440pxの画面と外部監視の異常・復旧を検証できる。通信はローカルの固定データで差し替え、本番操作や実返金はしない。確認画像と結果は `review-artifacts/support/` に保存する。

2026-12-10の確認結果：ビルド成功、アプリ回帰211件成功（Windows端末の入力・クリップボード等の4補助テストは対象外）。実Chromeで390px/1440pxのログイン・検索・照合・ログアウト・設定画面を確認し、ページ例外と横方向のはみ出しは0件。画像503、投稿欠落、サイト503、DB停止時の暗号化待機と復旧後の再送を確認。画像決済と動画決済の既存SQL上で履歴フックを適用し、確定・重複イベント・返金待ち・削除後の履歴保持が成功。実Supabaseへの適用、実決済での照合、GitHub定期実行の有効化、本番配信はこの時点では未実施。

同日の追記：ユーザーがappicel-testへのSQL適用成功を報告。固定テストプロジェクトへの読み取りで7RPCの存在、匿名ユーザーの照合RPC拒否、監視トークン必須を確認した。既存Stripeテスト決済5件のセッション・注文番号・保存済み掲載期間が一致した。監視記録は0件で、期間全体が「判断できない時間」となり返金参考額は未算出だった。検証設定の管理者キーは未設定のため、今回だけのランダムなローカル用キーで実Chromeのログイン・既存決済検索・照合画面・検証環境表示・ログアウト後401を確認した。ページ例外0件。注文・決済・返金・監視設定・観測記録は変更せず、ログイン試行カウンターだけを使用した。検証プロセスは終了済みで一時キーを保存していない。本番SQL適用・配信・監視開始は引き続き未実施。

実DBの再点検は `node scripts/verify-support-live.cjs <appicel-test設定JSONのパス>`（読み取りのみ）。画面と認証の結合確認は `node scripts/verify-support-session-live.cjs <同パス>`（ログイン試行カウンターのみ更新）。後者は127.0.0.1:3243と専用の `.next-support` を使用し、確認後に終了する。設定ファイル内のキー値・顧客メール・決済番号・認証Cookieをログやレポートに出力しない。

## 本番適用前のバックアップ取得

公開状況の追記（2026-12-10）：本番SQLはユーザーが適用成功を報告し、本番のData APIで専用トークン必須（監視対象RPC 400/P0001）と匿名の注文照合拒否（401/42501）を確認した。監視・照合だけを本番基準 `b2041e16` から分けた `release/support-monitor` を作り、210件のテスト・ビルド・スマホ/PC画面と監視の異常/復旧確認後、コミット `d728dc9add90d16ebde430ff813b21acc2f44bed` を通常のfast-forward pushでmainへ反映した。公開用チェックアウトは `C:\Users\81709\.codex\worktrees\support-monitor\appicel`。元の作業場所には未公開のメニュー・規約の下書き・PV順切替・言語選択修正等を保持している。

GitHubのProduction配信記録は `8443808664`、Vercelの指定コミットの状態はsuccess、詳細URLは https://vercel.com/appicels-projects/appicel/AdKGWXrgNkr3Hiav3gk4MWSA7tHv 。両本番ドメインで盤面1024セル・監視バージョン属性1・ページ例外0・管理画面のnoindexとログイン欄を確認した。セッション確認APIは200/no-store privateで管理キー設定済み・未ログイン、匿名検索と初期設定取得は401。実顧客情報の検索・ログイン・投稿・決済・返金は行っていない。次は運営者が https://www.appicel.com/support に保存した専用パスワードでログインし、監視接続情報を発行してGitHubの3Secretと有効化Variableを設定する。自動監視はまだ開始していない。

取得結果：2026-12-10 23:17:06 JST（14:17:06 UTC）に新しい手動バックアップが完了。保存先の識別子は `2026-12-10T14-16-31-478Z-58c14313`。`COMPLETED.json` の本番ID・固定ホスト・DB名が一致し、`database.dump` と `roles.sql` の非空およびSHA-256一致を確認した。`pg_restore --list` の再生成結果は保存済み目録811行とバイト単位で一致した。ユーザーのPowerShell末尾に出たエラーはMarkdownの閉じフェンスをコマンドとして貼り付けたことによるもので、バックアップ完了後のエラーだった。取得の再実行は不要。復元実行は未試験、Storage実体は含まれない。この時点で本番SQL適用・配信・監視有効化は未実施。

2026-12-10、ユーザーがVercel Productionに `SUPPORT_ADMIN_KEY` を保存したと報告。値の取得・表示はしていない。GitHub mainは `b2041e16bef9d6d3987c441913fee37b4d11e9aa` と一致し、両公開ドメインの空き状況APIは200/no-store、スロット1024、有効な仮押さえと編集権は0だった。最新の完成済みバックアップは2026-12-02 02:53:28 JSTの本番固定ホスト分。既存クライアント4種の起動（17.11）とCAファイルの存在を確認した。今回の新しい取得・本番SQL・デプロイ・監視有効化はまだ行っていない。

今回は既存の保存・決済RPCを置き換えず履歴テーブルとフックを追加するため、通常受付のままPostgreSQLの一貫したスナップショットを取得する。取得とSQL適用の間に注文が更新される可能性があるため、全DB復元を必要とする場合は取得時点以降のStripe決済を照合する。機能単体の切り戻しには、証拠を保持する `rollback_support_monitoring.sql` を使う。

以下は以前成功した既存のバックアップスクリプトと非表示入力の手順。**PowerShellのブロック全体を貼り付ける**。`BACKUP ...` は実行後に求められる確認文字列であり、単独のコマンドではない。入力するパスワードはパスワードマネージャーに保存した **本番DB接続用** のもので、今回作成した管理画面用パスワードとは別。新しい `COMPLETED.json`・目録・ハッシュを照合してから本番SQLへ進む。Storage実体と復元実行試験は対象外。

```powershell
Set-Location -LiteralPath 'C:\Users\81709\OneDrive\Desktop\appicel'
$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = (Get-Command node -ErrorAction Stop).Source
$start.WorkingDirectory = (Get-Location).Path
$backupBin = Join-Path $env:USERPROFILE 'Downloads\postgresql-17.11-5-windows-x64-binaries\pgsql\bin'
$backupCa = Join-Path $env:USERPROFILE 'Downloads\prod-ca-2021.crt'
$start.Arguments = 'scripts/backup-production-db.cjs --create --bin "' + $backupBin + '" --ca "' + $backupCa + '"'
$start.UseShellExecute = $false
$start.RedirectStandardInput = $true
$confirmation = Read-Host '本番IDを照合し BACKUP vrtykwkzihmrqfgucewr と入力'
if ($confirmation -cne 'BACKUP vrtykwkzihmrqfgucewr') { throw '本番確認文字列が一致しません。' }
$secure = Read-Host '本番DBパスワード（非表示）' -AsSecureString
$child = $null; $ptr = [IntPtr]::Zero; $bytes = $null
try {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  $bytes = [Text.Encoding]::UTF8.GetBytes($confirmation + [char]10 + [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr))
  $child = [Diagnostics.Process]::Start($start)
  $child.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
  $child.StandardInput.Close()
  [Array]::Clear($bytes, 0, $bytes.Length)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  $ptr = [IntPtr]::Zero
  $child.WaitForExit()
  if($child.ExitCode -ne 0){throw 'Backup command failed.'}
} finally {
  if($bytes){[Array]::Clear($bytes,0,$bytes.Length)}
  if($ptr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)}
  $secure.Dispose()
  if($child){$child.Dispose()}
}
```

## 監視専用版の公開準備

2026-12-10、ユーザーが本番への同SQL適用成功を報告した。本番盤面が使用する公開匿名キーをメモリ内だけで使用し、監視対象取得が専用トークンなしで400/P0001、注文照合が匿名では401/42501となることを確認した。キーと応答本文は保存・表示していない。これはData APIでのアクセス制限の確認であり、DB内部の全権限を直接再取得したものではない。

公開用チェックアウト `release/support-monitor` は本番mainの `b2041e16bef9d6d3987c441913fee37b4d11e9aa` を基準に監視・照合のコミットだけを取り込んだ。未公開のメニュー・規約の下書き・PV並べ替え・LANプレビュー・言語選択の追加修正は元の `feature/multilingual` に保持している。本番盤面の変更は監視用の識別属性2か所のみ。

この公開用差分でアプリテスト210件、ビルド、390px/1440pxの実Chrome確認、画像異常・投稿欠落・サイト異常・DB停止中の暗号化待機と再送が成功した。テスト用ダミー接続でビルドしており、実決済・本番書き込みをテストとして行っていない。GitHub Actionsの監視は接続情報3項目と有効化Variableの設定後に開始する。
