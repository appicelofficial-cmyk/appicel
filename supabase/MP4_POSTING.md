# 一時的なMP4専用動画投稿

有料プランへの加入は運用開始直前にまとめる方針。今回はプレミアム投稿でMP4を1本添付できるところまで実装・検証する。Railway、FFmpeg、変換キュー、MOV・AVI・WMV受付はこのブランチに含めない。将来用の全形式対応コードは `feature/video-posting` の `468e018a` に保持している。

## 内容

- MP4（H.264、音声AACまたはなし）、20,000,000 bytes以下、60秒以内、プレミアムのみ1本。
- ブラウザで動画の先頭フレームをJPEG化し、動画と画像の準備後に決済へ進む。動画の変換はしない。MP4内のHEVC等は具体的な案内で拒否する。
- MP4は署名付きアップロードURLでprivate Storageへ直接送る。Vercelへ動画本体を送信しない。サーバー側でも内容を検査する。
- 詳細は動画を先頭に表示し、添付画像1枚目はその次。盤面は添付画像1枚目を維持。
- 再生操作まで動画の再生URL・本体を取得しない。中央ボタンから同じ枠で再生する。
- 失敗・競合でも入力と選択ファイルを保持し、同じアップロード・注文を再利用する。別ブラウザの動画ID流用を拒否する。
- 本番公開済みのスマホ移動修正 `9c27603d` を保持。

## 確認用の起動

リポジトリルートから `node scripts/start-mp4-preview.cjs <既存の検証用settings.jsonのパス>`。

既存のappicel-testとStripeテストキーだけを許可する。 `.env.local` を読み込まない。URLは http://localhost:3240 。検証投稿は座標(0,8)、タイトル `mp4-161124`。24時間のテスト投稿なので期限後は表示されない。

## SQL

新規の動画未適用DBでは、予約・編集SQLを前提に次を順に適用する。

1. `202611170001_cell_videos.sql`
2. `202611170002_video_thumbnails.sql`
3. `202612040001_mp4_thumbnail_readiness.sql`

3本目が変換サービスに依存しないサムネイル準備ゲート。`thumbnail_ready` とservice_role限定の `mark_video_thumbnail` を追加し、準備完了前の決済予約を拒否する。**`202611180001_video_conversion.sql` は適用しない。** 後日の全形式対応では、MP4用の準備列・RPCが存在する前提で変換SQLを調整する。

既存appicel-testは過去の動画・変換SQLが適用済みで、必要なMP4用RPCもあるため再実行していない。既存の動画・変換データを削除・初期化していない。本番にはこの3本をまだ適用していない。

## 検証結果

- 変換SQLなしのPGliteで、動画とサムネイルの準備ゲート、編集・予約、250円相当の決済確定、再生認可、ロール権限を確認。
- アプリ・DBテスト186件成功。既存Windows補助ツールのパス文字コード・PowerShellモジュール依存により、`stripe-sandbox-clipboard`、`stripe-sandbox-metadata`、`stripe-sandbox-update`、`checkout-session-stdin` の4テストファイルは除外。すべてのテストが通ったという意味ではない。
- 通常の `npm run build` 成功。ビルド専用ダミー設定を使用し、本番接続なし。
- 実appicel-testで生成MP4とJPEGの直接保存を確認し、Stripeサンドボックスの250円注文がpaidになった。
- 実際の `checkout.session.completed` イベントを取得し、ローカルのテスト署名を付けて同じ注文のWebhookハンドラーへ転送。HTTP 200 / `finalized_now`、DB paid、セル・画像保存、再送HTTP 200 / `already_processed` を確認。
- StripeからCLI/公開エンドポイントまでの配送経路を今回試したわけではない。ローカル署名を使った転送と、実際のイベント・実API状態による照合を区別する。
- 実Storageから再生し、再生操作前の再生URL取得0件、盤面にvideo要素0件・画像1件、仮押さえ解除を確認。
- 証跡はローカル `review-artifacts/mp4-live/evidence.json` と `mp4-playing.png`。カードはStripeの公開テスト番号のみ。

## 回収と残る運用準備

MP4とJPEGは既存の回収APIで同じ安全期間後に削除する。変換元ファイルの照会RPCは不要。今回、共有appicel-testの他の動画を回収しないため、全体回収APIは呼んでいない。通常回収の実時間試験は未実施。

無人運用前には回収APIの認証と定期実行を設定する。Railwayを契約することがMP4の検証条件ではない。今回の失敗試験の未決済注文はStripe失効・仮押さえ解除を行い、ファイルは安全期間と通常の回収対象として保持している。

新しい有料契約、プラン変更、本番SQL適用、動画版のmainへのpush・本番配信は行っていない。iOS/Safari実機は未確認。
