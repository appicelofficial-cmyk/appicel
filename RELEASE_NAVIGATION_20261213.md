# 2026-12-13 画面仕様の公開

公開依頼に基づき、公開済みのセキュリティ修正を保持した release/support-monitor に feature/multilingual の画面仕様を統合する。直前の GitHub main は e5b53e95dc09ff965a0e764bb96f358837bdce4b。

- 中央ロゴ、左メニュー、右の小さな言語選択。PC言語候補の暗い背景。
- 使い方、利用規約、プライバシーポリシー、特商法表示、お問い合わせの5ページ。事業者名や連絡先等はユーザー指定どおり空欄。法的文書は確認用の案と表示し noindex を設定。本文は日本語。
- スマホ片手モードの新着順／直近24時間のPV順。独立ランキング欄は削除。
- 13のセキュリティ・認証・決済・依存関係ファイルは直前の公開用HEADと同一（改行差を除く）。Next.jsのセキュリティヘッダーを保持。

検証：自動テスト255件成功、通常ビルド成功。320/390/430/1440pxの実Chromeで18言語の中央配置、メニューの開閉とフォーカス、5ページ、空欄表示、PV1000件超のページ取得と並び替え、設定保持を確認。390pxでピンチ・片指移動・誤選択防止も確認。ページ例外0件。すべてローカルの試験データを使用。本番の投稿・アップロード・決済・DB変更・環境変数変更は行わない。

証跡：review-artifacts/navigation/evidence.json、review-artifacts/mobile-board-navigation-release/、test-results-navigation-release.txt、build-results-navigation-release.txt。

公開前の照合：変更23ファイルに既存の非公開環境変数の秘密値混入なし。GitHubへ通常のfast-forward pushで配信予定。公開結果は検証後に追記する。

## 本番公開結果

2026-12-13 20:42 JSTに本番反映を確認。公開コミットは e19b73b3834a6debfb0b5f74edcec34ade797ea6。GitHub Production配信 8511902234 とVercelコミット状態はいずれも success。詳細：https://vercel.com/appicels-projects/appicel/ApN2u1sFrkMK6bKSdgMR1ajXket2 。

appicel.vercel.app と www.appicel.com の390px/1440pxで中央ロゴ、小さな暗い言語選択、メニュー5ページ、独立ランキング削除、スマホの新着順/PV順・4列を確認。両ドメインのJS/CSSアセットが一致。ページ例外0件、ブラウザの書き込み要求0件。

盤面APIは200/no-store、座標とUUIDは1024件で両ドメイン一致。有効投稿・仮押さえ・編集優先権は各0。投稿がないため本番実データでのPV順位は未検証で、ローカル試験データで確認済み。管理セッションは未ログイン、設定済み、MFA必須。管理画面の認証コード欄・noindex・no-referrerと一般向け管理リンク0件を確認。既存の安全対策ヘッダーを保持。決済状況GETは200/none。

追加の所有者初期化POSTによる受付確認は自動承認審査で本番データ変更の可能性を理由に拒否されたため未実行。迂回しての実行も行っていない。本番の投稿・画像・決済・返金・DB・環境変数・有料プラン変更は実施していない。

証跡：review-artifacts/navigation-production/evidence.json と4枚の画面。事業者名・連絡先等は依頼どおり空欄で、確認用の案として表示。復旧時はアプリを直前の e5b53e95 に戻す。追加SQLはない。
