# 2026-12-13 画面仕様の公開

公開依頼に基づき、公開済みのセキュリティ修正を保持した release/support-monitor に feature/multilingual の画面仕様を統合する。直前の GitHub main は e5b53e95dc09ff965a0e764bb96f358837bdce4b。

- 中央ロゴ、左メニュー、右の小さな言語選択。PC言語候補の暗い背景。
- 使い方、利用規約、プライバシーポリシー、特商法表示、お問い合わせの5ページ。事業者名や連絡先等はユーザー指定どおり空欄。法的文書は確認用の案と表示し noindex を設定。本文は日本語。
- スマホ片手モードの新着順／直近24時間のPV順。独立ランキング欄は削除。
- 13のセキュリティ・認証・決済・依存関係ファイルは直前の公開用HEADと同一（改行差を除く）。Next.jsのセキュリティヘッダーを保持。

検証：自動テスト255件成功、通常ビルド成功。320/390/430/1440pxの実Chromeで18言語の中央配置、メニューの開閉とフォーカス、5ページ、空欄表示、PV1000件超のページ取得と並び替え、設定保持を確認。390pxでピンチ・片指移動・誤選択防止も確認。ページ例外0件。すべてローカルの試験データを使用。本番の投稿・アップロード・決済・DB変更・環境変数変更は行わない。

証跡：review-artifacts/navigation/evidence.json、review-artifacts/mobile-board-navigation-release/、test-results-navigation-release.txt、build-results-navigation-release.txt。

公開前の照合：変更23ファイルに既存の非公開環境変数の秘密値混入なし。GitHubへ通常のfast-forward pushで配信予定。公開結果は検証後に追記する。
